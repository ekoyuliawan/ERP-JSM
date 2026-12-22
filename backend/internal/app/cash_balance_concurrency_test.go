package app_test

import (
	"context"
	"fmt"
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

// A Void of a Kas Masuk takes its money out again, so it is held to the same balance as a Posting of a
// Kas Keluar and must be the only action on the Cash Account until it commits. The race runs both ways
// round: whichever goes first is held just before it writes its document, and the other must see what
// it did and be refused.
func TestPostingAKasKeluarAndVoidingAKasMasukTogetherFromACashAccountThatHoldsOnlyEnoughForOneLeaveTheBalanceAboveZero(t *testing.T) {
	for _, voidFirst := range []bool{false, true} {
		t.Run(fmt.Sprintf("void first %t", voidFirst), func(t *testing.T) {
			in := newInstance(t)
			c := in.cashAccount(t)
			in.allowOverdraft(t, c, false)
			// The Kas Masuk of 1000 on 10 March is all the money: the Kas Keluar of 1000 on 15 March spends
			// it, and so does voiding the Kas Masuk on 20 March.
			received := inStatusOn(t, in, cashReceipt, "POSTED", date(time.March, 10))
			submitted := inStatusOn(t, in, cashDisbursement, "SUBMITTED", date(time.March, 15))
			spend := func() error { return post(in)(ref(cashDisbursement, submitted.ID, submitted.Version)) }
			takeBack := func() error { return voidOn(in, date(time.March, 20))(ref(cashReceipt, received.ID, received.Version)) }
			first, second := spend, takeBack
			if voidFirst {
				first, second = takeBack, spend
			}

			// Both documents are rows of the one table of the cash movements.
			r := race(t, in, cashDisbursement.table, first, second)

			if r.action != nil || r.contender == nil {
				t.Fatalf("the first answered %v and the second %v, want the first done and the second refused", r.action, r.contender)
			}
			if got, want := rejectedFields(t, r.contender), []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(got, want) {
				t.Errorf("the refused action named %v, want %v", got, want)
			}
			if got := in.cashAccount(t).Balance; !got.IsZero() {
				t.Errorf("the balance of the Cash Account is %s, want 0: its 1000 was taken once", got)
			}
		})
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
