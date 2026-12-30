package app_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

var apBill = sourceDocument{
	name:         "Tagihan Vendor",
	kind:         procurement.JournalSourceAPBill,
	numberPrefix: "TV",
	notFound:     procurement.ErrAPBillNotFound,
	table:        "prc_ap_bills",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		bill, err := in.Procurement.APBills().Create(context.Background(), in.By(), in.apBillDraft(t, date, freshVendorBillNumber()))
		if err != nil {
			t.Fatalf("create ap bill: %v", err)
		}
		return apBillState(bill)
	},
	dateField: "posting_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		bill, err := in.Procurement.APBills().Get(context.Background(), id)
		return apBillState(bill), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		bill, err := in.Procurement.APBills().Get(context.Background(), id)
		return bill.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		bill, err := in.Procurement.APBills().Get(context.Background(), id)
		if err != nil {
			return err
		}
		draft := procurement.APBillDraft{
			VendorID: bill.Vendor.ID, VendorBillNumber: bill.VendorBillNumber,
			BillDate: date(time.March, 15), PostingDate: date(time.March, 15), DueDate: date(time.April, 14),
			Lines: []procurement.APBillLineInput{{AccountID: in.Salaries.ID, Description: "Jasa diubah", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(2)), UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(1000))}},
		}
		_, err = in.Procurement.APBills().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Procurement.APBills().Update(context.Background(), in.By(), id, procurement.APBillDraft{BillDate: date(time.March, 15)}, version)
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
		in.setActive(t, in.Salaries, false)
		in.retireCostCenter(t)
	},
}

var vendorBills atomic.Int64

// freshVendorBillNumber is a number no other bill of the suite holds, since one Vendor's number may
// be on one bill that is submitted or posted only.
func freshVendorBillNumber() string {
	return fmt.Sprintf("INV-V-%d", vendorBills.Add(1))
}

// vendor is the Vendor PEMASOK of the instance, on Net 30, created on first use.
func (in instance) vendor(t *testing.T) procurement.Vendor {
	t.Helper()
	ctx := context.Background()
	page, err := in.Procurement.Vendors(ctx, procurement.VendorFilter{Search: "PEMASOK"}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list vendors: %v", err)
	}
	if len(page.Items) > 0 {
		return page.Items[0]
	}
	created, err := in.Procurement.CreateVendor(ctx, in.By(), procurement.NewVendor{Code: "PEMASOK", VendorFields: procurement.VendorFields{
		Name: "PT Pemasok", Type: procurement.VendorCompany, NPWP: "0098765432101000", IsPKP: true, PaymentTermID: in.Net30.ID,
	}})
	if err != nil {
		t.Fatalf("create vendor: %v", err)
	}
	return created
}

func (in instance) setVendorActive(t *testing.T, active bool) {
	t.Helper()
	v := in.vendor(t)
	if _, err := in.Procurement.UpdateVendor(context.Background(), in.By(), v.ID, procurement.VendorChange{
		VendorFields: procurement.VendorFields{
			Name: v.Name, Type: v.Type, NPWP: textOf(v.NPWP), IsPKP: v.IsPKP, PaymentTermID: v.PaymentTerm.ID,
		},
		IsActive: active, Version: int(v.Version),
	}); err != nil {
		t.Fatalf("set vendor active %t: %v", active, err)
	}
}

// apBillDraft bills 1 × 1.000 of Beban Gaji, with PPN12, dated d.
func (in instance) apBillDraft(t *testing.T, d time.Time, number string) procurement.APBillDraft {
	t.Helper()
	return procurement.APBillDraft{
		VendorID: in.vendor(t).ID, VendorBillNumber: number, BillDate: d, PostingDate: d, DueDate: d.AddDate(0, 0, 30),
		Lines: []procurement.APBillLineInput{{
			AccountID: in.Salaries.ID, Description: "Jasa konsultan", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(1000)),
			TaxCodeID: &in.PPN.ID, CostCenterID: &in.CostCenter.ID,
		}},
	}
}

func apBillState(b procurement.APBill) documentState {
	return stateOf(b.ID, b.Status, b.Version, b.Number, b.Trail)
}

func TestTwoAPBillsOfOneVendorBillNumberSubmittedAtOnceLetOneIn(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	var drafts []documentState
	for _, number := range []string{"FK-001", "fk-001"} {
		bill, err := in.Procurement.APBills().Create(ctx, in.By(), in.apBillDraft(t, date(time.March, 15), number))
		if err != nil {
			t.Fatalf("create ap bill: %v", err)
		}
		drafts = append(drafts, apBillState(bill))
	}

	// The hold stops the first submit after its checks and before it writes, so the second checks
	// while the first is not yet visible and only the index can refuse it.
	r := race(t, in, "prc_ap_bills", func() error {
		return submit(in)(ref(apBill, drafts[0].ID, drafts[0].Version))
	}, func() error {
		return submit(in)(ref(apBill, drafts[1].ID, drafts[1].Version))
	})

	refused := []error{}
	for _, err := range []error{r.action, r.contender} {
		if err != nil {
			refused = append(refused, err)
		}
	}
	if len(refused) != 1 {
		t.Fatalf("action %v, contender %v: want exactly one refused", r.action, r.contender)
	}
	var rejected *finance.PostingRejectedError
	if !errors.As(refused[0], &rejected) || !slices.ContainsFunc(rejectedFields(t, refused[0]), func(f string) bool { return strings.HasPrefix(f, "vendor_bill_number ") }) {
		t.Errorf("refused with %v, want the vendor bill number named", refused[0])
	}
	states := []string{apBill.read(t, in, drafts[0].ID).Status, apBill.read(t, in, drafts[1].ID).Status}
	slices.Sort(states)
	if !slices.Equal(states, []string{"DRAFT", "SUBMITTED"}) {
		t.Errorf("statuses = %v, want one DRAFT and one SUBMITTED", states)
	}
}
