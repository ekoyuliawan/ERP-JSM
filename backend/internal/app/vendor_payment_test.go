package app_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

// A Pembayaran Vendor settles APBills that are already Posted, so every draft of it here brings its
// own, posted on the day of the draft and worth 1090 to the Vendor (apBillDraft). Its Cash Account
// is the one cashAccount makes.
var vendorPayment = sourceDocument{
	name:         "Pembayaran Vendor",
	kind:         procurement.JournalSourceVendorPayment,
	numberPrefix: "PV/BCA",
	notFound:     procurement.ErrVendorPaymentNotFound,
	table:        "prc_vendor_payments",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		bill := inStatusOn(t, in, apBill, "POSTED", date)
		payment, err := in.Procurement.VendorPayments().Create(context.Background(), in.By(),
			in.vendorPaymentDraft(t, in.cashAccount(t).ID, date, bill.ID, decimal.NewFromInt(1000)))
		if err != nil {
			t.Fatalf("create vendor payment: %v", err)
		}
		return vendorPaymentState(payment)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		payment, err := in.Procurement.VendorPayments().Get(context.Background(), id)
		return vendorPaymentState(payment), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		payment, err := in.Procurement.VendorPayments().Get(context.Background(), id)
		return payment.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Procurement.VendorPayments().Get(context.Background(), id)
		if err != nil {
			return err
		}
		_, err = in.Procurement.VendorPayments().Update(context.Background(), in.By(), id, procurement.VendorPaymentDraft{
			VendorID: current.Vendor.ID, CashAccountID: current.CashAccount.ID, DocumentDate: date(time.March, 15), Notes: "Diubah",
			Allocations: []procurement.VendorAllocationInput{{BillKind: procurement.BillKindAPBill, BillID: current.Allocations[0].Bill.ID, Cash: decimal.NewFromInt(900)}},
		}, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Procurement.VendorPayments().Update(context.Background(), in.By(), id,
			procurement.VendorPaymentDraft{DocumentDate: date(time.March, 15)}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		in.setCashAccountActive(t, in.cashAccount(t), false)
		return []string{"cash_account_id "}, func(t *testing.T) { in.setCashAccountActive(t, in.cashAccount(t), true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setCashAccountActive(t, in.cashAccount(t), false)
		in.setVendorActive(t, false)
		in.setActive(t, in.Cash, false)
	},
}

func vendorPaymentState(p procurement.VendorPayment) documentState {
	return stateOf(p.ID, p.Status, p.Version, p.Number, p.Trail)
}

// setCashAccountActive saves the Bank Cash Account c as it is but for its status.
func (in instance) setCashAccountActive(t *testing.T, c finance.CashAccount, active bool) {
	t.Helper()
	if _, err := in.Finance.UpdateCashAccount(context.Background(), in.By(), c.ID, finance.CashAccountChange{
		Name: c.Name, Kind: c.Kind, AccountID: c.Account.ID, BankDetails: c.BankDetails, AllowOverdraft: c.AllowOverdraft,
		IsActive: active, Version: int(c.Version),
	}); err != nil {
		t.Fatalf("set cash account %s active %t: %v", c.Code, active, err)
	}
}

// vendorPaymentDraft is a Pembayaran Vendor dated date to the Vendor from the Cash Account that
// settles amount of the APBill billID.
func (in instance) vendorPaymentDraft(t *testing.T, cashAccountID uuid.UUID, date time.Time, billID uuid.UUID, amount decimal.Decimal) procurement.VendorPaymentDraft {
	t.Helper()
	return procurement.VendorPaymentDraft{
		VendorID: in.vendor(t).ID, CashAccountID: cashAccountID, DocumentDate: date,
		Allocations: []procurement.VendorAllocationInput{{BillKind: procurement.BillKindAPBill, BillID: billID, Cash: amount}},
	}
}

// An APBill that two Pembayaran Vendor together would pay beyond what it owes may be settled by
// only one of them: each checks what is left at Posting, and the second must find what the first
// took. The two pay from different Cash Accounts, so only the lock of the bill serialises them. The
// race holds the first Posting just before it writes its document and starts the second alongside.
func TestTwoVendorPaymentsPostedTogetherThatExceedAnAPBillSettleItOnlyOnce(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	bill := inStatusOn(t, in, apBill, "POSTED", date(time.March, 10))
	submitted := func(cash finance.CashAccount) documentState {
		draft, err := in.Procurement.VendorPayments().Create(ctx, in.By(),
			in.vendorPaymentDraft(t, cash.ID, date(time.March, 15), bill.ID, decimal.NewFromInt(600)))
		if err != nil {
			t.Fatalf("create vendor payment: %v", err)
		}
		state := vendorPaymentState(draft)
		if err := submit(in)(ref(vendorPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit vendor payment: %v", err)
		}
		return vendorPayment.read(t, in, state.ID)
	}
	first := submitted(in.cashAccount(t))
	second := submitted(in.allowOverdraft(t, in.transferTarget(t), true))

	r := race(t, in, vendorPayment.table,
		func() error { return post(in)(ref(vendorPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(vendorPayment, second.ID, second.Version)) })

	posted := 0
	for _, state := range []documentState{vendorPayment.read(t, in, first.ID), vendorPayment.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Pembayaran Vendor posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"allocations.0.cash "}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
	read, err := in.Procurement.APBills().Get(ctx, bill.ID)
	if err != nil {
		t.Fatalf("read the APBill: %v", err)
	}
	// 1100 with PPN less PPh 23 of 20 is owed, of which 600 is settled.
	if got := read.Settlement; got == nil || !got.Outstanding.Equal(decimal.NewFromInt(490)) || got.Status != finance.SettlementPartial {
		t.Errorf("the settlement of the APBill is %+v, want 490 left, partly settled", got)
	}
}

// A Pembayaran Vendor dated before the Void of another that settled the same APBill never posts,
// however the two run. The Void locks no bill, so the Posting may read the other as still Posted or,
// once the Void commits, as voided; both refuse it (#460). The race holds the Void just before it
// writes its document and starts the Posting alongside it.
func TestAPostingThatRacesTheVoidOfTheVendorPaymentBeforeItDoesNotTakeAnAPBillBelowZero(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	bill := inStatusOn(t, in, apBill, "POSTED", date(time.March, 10))
	submitted := func(day int) documentState {
		// 1100 with PPN less PPh 23 of 20 is owed.
		draft, err := in.Procurement.VendorPayments().Create(ctx, in.By(),
			in.vendorPaymentDraft(t, in.cashAccount(t).ID, date(time.March, day), bill.ID, decimal.NewFromInt(1090)))
		if err != nil {
			t.Fatalf("create vendor payment: %v", err)
		}
		state := vendorPaymentState(draft)
		if err := submit(in)(ref(vendorPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit vendor payment: %v", err)
		}
		return vendorPayment.read(t, in, state.ID)
	}
	in.allowOverdraft(t, in.cashAccount(t), true)
	backdated, first := submitted(12), submitted(15)
	if err := post(in)(ref(vendorPayment, first.ID, first.Version)); err != nil {
		t.Fatalf("post vendor payment: %v", err)
	}
	first = vendorPayment.read(t, in, first.ID)

	r := race(t, in, vendorPayment.table,
		func() error { return voidOn(in, date(time.April, 20))(ref(vendorPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(vendorPayment, backdated.ID, backdated.Version)) })

	if r.action != nil {
		t.Fatalf("void: %v", r.action)
	}
	// Refused as more than what is left, or as dated before the Void, by which of the two it read.
	if got := rejectedFields(t, r.contender); !slices.Equal(got, []string{"document_date "}) && !slices.Equal(got, []string{"allocations.0.cash "}) {
		t.Errorf("the Posting named %v, want it refused over the other payment", got)
	}
	if got := vendorPayment.read(t, in, backdated.ID).Status; got != "SUBMITTED" {
		t.Errorf("the backdated Pembayaran Vendor is %s, want SUBMITTED", got)
	}
}
