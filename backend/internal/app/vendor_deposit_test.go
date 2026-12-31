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

// vendorDepositDraft asks 1.000 plus PPN12 in advance, dated d.
func (in instance) vendorDepositDraft(t *testing.T, d time.Time, number string) procurement.APBillDraft {
	t.Helper()
	return procurement.APBillDraft{
		VendorID: in.vendor(t).ID, VendorBillNumber: number, BillDate: d, PostingDate: d, DueDate: d.AddDate(0, 0, 30),
		Lines: []procurement.APBillLineInput{{Description: "Uang muka jasa", UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(1000)), TaxCodeID: &in.PPN.ID}},
	}
}

var vendorDeposit = sourceDocument{
	name:         "Uang Muka Vendor",
	kind:         procurement.JournalSourceVendorDeposit,
	numberPrefix: "UMV",
	notFound:     procurement.ErrVendorDepositNotFound,
	table:        "prc_ap_bills",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		deposit, err := in.Procurement.VendorDeposits().Create(context.Background(), in.By(), in.vendorDepositDraft(t, date, freshVendorBillNumber()))
		if err != nil {
			t.Fatalf("create vendor deposit: %v", err)
		}
		return apBillState(deposit)
	},
	dateField: "posting_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		deposit, err := in.Procurement.VendorDeposits().Get(context.Background(), id)
		return apBillState(deposit), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		deposit, err := in.Procurement.VendorDeposits().Get(context.Background(), id)
		return deposit.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		deposit, err := in.Procurement.VendorDeposits().Get(context.Background(), id)
		if err != nil {
			return err
		}
		draft := procurement.APBillDraft{
			VendorID: deposit.Vendor.ID, VendorBillNumber: deposit.VendorBillNumber,
			BillDate: date(time.March, 15), PostingDate: date(time.March, 15), DueDate: date(time.April, 14),
			Lines: []procurement.APBillLineInput{{Description: "Uang muka diubah", UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(2000))}},
		}
		_, err = in.Procurement.VendorDeposits().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		draft := procurement.APBillDraft{BillDate: date(time.March, 15), Lines: []procurement.APBillLineInput{{}}}
		_, err := in.Procurement.VendorDeposits().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		in.setVendorActive(t, false)
		return []string{"vendor_id "}, func(t *testing.T) { in.setVendorActive(t, true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setVendorActive(t, false)
	},
}

// paidVendorDeposit is a posted Uang Muka Vendor of 1.000 plus PPN and the Pembayaran Vendor that
// paid the 1.090 it owes, both on 10 March.
func paidVendorDeposit(t *testing.T, in instance) (deposit, payment documentState) {
	t.Helper()
	ctx := context.Background()
	deposit = inStatusOn(t, in, vendorDeposit, "POSTED", date(time.March, 10))
	cash := in.allowOverdraft(t, in.cashAccount(t), true)
	draft := in.vendorPaymentDraft(t, cash.ID, date(time.March, 10), deposit.ID, decimal.NewFromInt(1090))
	draft.Allocations[0].BillKind = procurement.BillKindVendorDeposit
	created, err := in.Procurement.VendorPayments().Create(ctx, in.By(), draft)
	if err != nil {
		t.Fatalf("create vendor payment: %v", err)
	}
	payment = vendorPaymentState(created)
	if err := submit(in)(ref(vendorPayment, payment.ID, payment.Version)); err != nil {
		t.Fatalf("submit vendor payment: %v", err)
	}
	payment = vendorPayment.read(t, in, payment.ID)
	if err := post(in)(ref(vendorPayment, payment.ID, payment.Version)); err != nil {
		t.Fatalf("post vendor payment: %v", err)
	}
	return deposit, vendorPayment.read(t, in, payment.ID)
}

// submittedDeducting is a submitted Tagihan Vendor of 15 March that deducts all of the deposit.
func submittedDeducting(t *testing.T, in instance, deposit documentState) documentState {
	t.Helper()
	draft := in.apBillDraft(t, date(time.March, 15), freshVendorBillNumber())
	draft.Deposits = []procurement.APBillDepositInput{{VendorDepositID: deposit.ID, Amount: decimal.NewFromInt(1000)}}
	created, err := in.Procurement.APBills().Create(context.Background(), in.By(), draft)
	if err != nil {
		t.Fatalf("create ap bill: %v", err)
	}
	state := apBillState(created)
	if err := submit(in)(ref(apBill, state.ID, state.Version)); err != nil {
		t.Fatalf("submit ap bill: %v", err)
	}
	return apBill.read(t, in, state.ID)
}

// Two Tagihan Vendor posted together may not both deduct one Uang Muka Vendor beyond what is left
// of it: the second must find what the first took.
func TestTwoAPBillsPostedTogetherDeductAVendorDepositOnlyOnce(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	deposit, _ := paidVendorDeposit(t, in)
	first, second := submittedDeducting(t, in, deposit), submittedDeducting(t, in, deposit)

	r := race(t, in, apBill.table,
		func() error { return post(in)(ref(apBill, first.ID, first.Version)) },
		func() error { return post(in)(ref(apBill, second.ID, second.Version)) })

	if r.action != nil {
		t.Fatalf("the first Posting: %v", r.action)
	}
	if got, want := rejectedFields(t, r.contender), []string{"deposits.0.amount "}; !slices.Equal(got, want) {
		t.Errorf("the second Posting named %v, want %v", got, want)
	}
	read, err := in.Procurement.VendorDeposits().Get(context.Background(), deposit.ID)
	if err != nil {
		t.Fatalf("read the deposit: %v", err)
	}
	if read.Balance == nil || !read.Balance.Remaining.IsZero() || len(read.Balance.Uses) != 1 {
		t.Errorf("balance = %+v, want nothing left of one use", read.Balance)
	}
}

// A Posting that deducts a deposit and the Void of what paid it run one after the other, whichever
// comes first: a deposit is never deducted while it is not paid.
func TestAPostingThatDeductsAVendorDepositAndTheVoidOfItsPaymentDoNotBothHappen(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		first string
		want  []string
	}{
		{"the Posting first", "post", []string{"vendor_deposit VENDOR_DEPOSIT_USED"}},
		{"the Void first", "void", []string{"deposits.0.vendor_deposit_id "}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			in := newInstance(t)
			deposit, payment := paidVendorDeposit(t, in)
			bill := submittedDeducting(t, in, deposit)
			posting := func() error { return post(in)(ref(apBill, bill.ID, bill.Version)) }
			voiding := func() error { return voidOn(in, date(time.March, 31))(ref(vendorPayment, payment.ID, payment.Version)) }

			table, action, contender := apBill.table, posting, voiding
			if tc.first == "void" {
				table, action, contender = vendorPayment.table, voiding, posting
			}
			r := race(t, in, table, action, contender)

			if r.action != nil {
				t.Fatalf("the %s: %v", tc.first, r.action)
			}
			if got := rejectedFields(t, r.contender); !slices.Equal(got, tc.want) {
				t.Errorf("the other named %v, want %v", got, tc.want)
			}
		})
	}
}

func TestAVendorDepositAndAnAPBillClaimingOneBillNumberAtOnceTakeItOnlyOnce(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	deposit, err := in.Procurement.VendorDeposits().Create(ctx, in.By(), in.vendorDepositDraft(t, date(time.March, 15), "FK-001"))
	if err != nil {
		t.Fatalf("create vendor deposit: %v", err)
	}
	bill, err := in.Procurement.APBills().Create(ctx, in.By(), in.apBillDraft(t, date(time.March, 15), "fk-001"))
	if err != nil {
		t.Fatalf("create ap bill: %v", err)
	}

	// The two kinds are two Source Documents in one table, so only the Vendor's row lock or the
	// index between them can refuse the second one.
	r := race(t, in, "prc_ap_bills", func() error {
		return submit(in)(ref(vendorDeposit, deposit.ID, int(deposit.Version)))
	}, func() error {
		return submit(in)(ref(apBill, bill.ID, int(bill.Version)))
	})

	if (r.action == nil) == (r.contender == nil) {
		t.Fatalf("deposit %v, bill %v: want exactly one refused", r.action, r.contender)
	}
}
