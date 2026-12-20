package app_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// A Cash Account's balance may not go below zero (GLOSSARY, Cash Account), and a Posting that
// checks it must be the only one on that Cash Account until it commits: two Kas Keluar that
// each find enough would otherwise together take more than the Account holds. The race holds
// the first Posting just before it writes its document, its balance checked and its lock taken,
// and starts the second alongside it.
func TestTwoKasKeluarPostedTogetherFromACashAccountThatHoldsOnlyEnoughForOneLeaveTheBalanceAboveZero(t *testing.T) {
	in := newInstance(t)
	c := in.cashAccount(t)
	in.allowOverdraft(t, c, false)
	// A Kas Masuk of 1000 on 10 March, and two Kas Keluar of 1000 submitted on 15 March.
	inStatusOn(t, in, cashReceipt, "POSTED", date(time.March, 10))
	first := inStatusOn(t, in, cashDisbursement, "SUBMITTED", date(time.March, 15))
	second := inStatusOn(t, in, cashDisbursement, "SUBMITTED", date(time.March, 15))

	r := race(t, in, cashDisbursement.table,
		func() error { return post(in)(ref(cashDisbursement, first.ID, first.Version)) },
		func() error { return post(in)(ref(cashDisbursement, second.ID, second.Version)) })

	posted := 0
	for _, state := range []documentState{cashDisbursement.read(t, in, first.ID), cashDisbursement.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Kas Keluar posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
}

// allowOverdraft saves c with its flag Boleh cerukan as given, keeping all else.
func (in instance) allowOverdraft(t *testing.T, c finance.CashAccount, allow bool) finance.CashAccount {
	t.Helper()
	changed, err := in.Finance.UpdateCashAccount(context.Background(), in.By(), c.ID, finance.CashAccountChange{
		Name: c.Name, Kind: c.Kind, BankDetails: c.BankDetails, AccountID: c.Account.ID, AllowOverdraft: allow, IsActive: c.IsActive, Version: int(c.Version),
	})
	if err != nil {
		t.Fatalf("set cash account %s allow overdraft %t: %v", c.Code, allow, err)
	}
	return changed
}
