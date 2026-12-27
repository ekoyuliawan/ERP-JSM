package app_test

import (
	"context"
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
		Lines: []procurement.APBillLineInput{{Description: "Uang muka jasa", UnitPrice: decimal.NewFromInt(1000), TaxCodeID: &in.PPN.ID}},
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
			Lines: []procurement.APBillLineInput{{Description: "Uang muka diubah", UnitPrice: decimal.NewFromInt(2000)}},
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
