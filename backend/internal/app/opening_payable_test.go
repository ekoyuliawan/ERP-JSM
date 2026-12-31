package app_test

import (
	"context"
	"fmt"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

var openingPayable = sourceDocument{
	name:         "Saldo Awal Utang",
	kind:         procurement.JournalSourceOpeningPayable,
	numberPrefix: "SAU",
	yearly:       true,
	notFound:     procurement.ErrOpeningPayableNotFound,
	table:        "prc_opening_payables",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		document, err := in.Procurement.OpeningPayables().Create(context.Background(), in.By(), in.openingPayableDraft(t, date, freshOldBillNumber()))
		if err != nil {
			t.Fatalf("create opening payable: %v", err)
		}
		return openingPayableState(document)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		document, err := in.Procurement.OpeningPayables().Get(context.Background(), id)
		return openingPayableState(document), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		document, err := in.Procurement.OpeningPayables().Get(context.Background(), id)
		return document.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Procurement.OpeningPayables().Get(context.Background(), id)
		if err != nil {
			return err
		}
		_, err = in.Procurement.OpeningPayables().Update(context.Background(), in.By(), id, openingPayableDraftOf(
			current.Lines[0].Vendor.ID, date(time.March, 15), freshOldBillNumber(), decimal.NewFromInt(2000)), version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Procurement.OpeningPayables().Get(context.Background(), id)
		if err != nil {
			return err
		}
		_, err = in.Procurement.OpeningPayables().Update(context.Background(), in.By(), id, openingPayableDraftOf(
			current.Lines[0].Vendor.ID, date(time.March, 15), freshOldBillNumber(), decimal.NewFromInt(-1)), version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		in.setVendorActive(t, false)
		return []string{"lines.0.vendor_id "}, func(t *testing.T) { in.setVendorActive(t, true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setVendorActive(t, false)
	},
}

var oldBills atomic.Int64

// freshOldBillNumber is a bill number no other document of the suite holds.
func freshOldBillNumber() string {
	return fmt.Sprintf("LAMA-%d", oldBills.Add(1))
}

func openingPayableDraftOf(vendorID uuid.UUID, date time.Time, number string, outstanding decimal.Decimal) procurement.OpeningPayableDraft {
	return procurement.OpeningPayableDraft{
		DocumentDate: date,
		Lines: []procurement.OpeningPayableLineInput{{
			VendorID: vendorID, VendorBillNumber: number, BillDate: date.AddDate(0, -1, 0), DueDate: date,
			OutstandingAmount: outstanding,
		}},
	}
}

// openingPayableDraft is a Saldo Awal Utang dated date with one old bill of the Vendor, billed a
// month before, outstanding 1.000.
func (in instance) openingPayableDraft(t *testing.T, date time.Time, number string) procurement.OpeningPayableDraft {
	t.Helper()
	return openingPayableDraftOf(in.vendor(t).ID, date, number, decimal.NewFromInt(1000))
}

func openingPayableState(d procurement.OpeningPayable) documentState {
	return stateOf(d.ID, d.Status, d.Version, d.Number, d.Trail)
}

// One bill number of a Vendor claimed by a Saldo Awal Utang and a Tagihan Vendor at once is taken by
// exactly one of them: both wait for the lock of the Vendor, so the second finds what the first wrote
// (spec #436). The race holds the first just before it writes its document and starts the other
// alongside.
func TestAnAPBillAndAnOpeningPayableClaimingOneBillNumberAtOnceTakeItOnlyOnce(t *testing.T) {
	for _, c := range []struct {
		name                 string
		billFirst, submitted bool
	}{
		{name: "the Saldo Awal Utang is submitted first"},
		{name: "the Tagihan Vendor is submitted first", billFirst: true},
		{name: "the Saldo Awal Utang is posted as the Tagihan Vendor is submitted", submitted: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			in := newInstance(t)
			draft, err := in.Procurement.OpeningPayables().Create(ctx, in.By(), in.openingPayableDraft(t, date(time.March, 10), "INV-SAMA"))
			if err != nil {
				t.Fatalf("create opening payable: %v", err)
			}
			opening := openingPayableState(draft)
			bill, err := in.Procurement.APBills().Create(ctx, in.By(), in.apBillDraft(t, date(time.March, 10), "inv-sama"))
			if err != nil {
				t.Fatalf("create ap bill: %v", err)
			}
			claimOpening := func() error { return submit(in)(ref(openingPayable, opening.ID, opening.Version)) }
			if c.submitted {
				if err := claimOpening(); err != nil {
					t.Fatalf("submit opening payable: %v", err)
				}
				opening = openingPayable.read(t, in, opening.ID)
				claimOpening = func() error { return post(in)(ref(openingPayable, opening.ID, opening.Version)) }
			}
			claimBill := func() error { return submit(in)(ref(apBill, bill.ID, int(bill.Version))) }

			first, second, table, want := claimOpening, claimBill, openingPayable.table, []string{"vendor_bill_number "}
			if c.billFirst {
				first, second, table, want = claimBill, claimOpening, apBill.table, []string{"lines.0.vendor_bill_number "}
			}
			r := race(t, in, table, first, second)

			r.heldBack(t, "the first claim", "the second")
			if r.action != nil {
				t.Errorf("the first claim was refused: %v", r.action)
			}
			if got := rejectedFields(t, r.contender); !slices.Equal(got, want) {
				t.Errorf("the second claim was refused for %v, want %v", got, want)
			}
		})
	}
}
