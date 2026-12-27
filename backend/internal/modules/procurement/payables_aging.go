package procurement

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// AgingBill is one open bill (Tagihan Vendor, Uang Muka Vendor or old bill of a Saldo Awal Utang) with
// what it still owed on the report's date.
type AgingBill struct {
	Kind BillKind
	ID   uuid.UUID
	// Number is the official number of the Tagihan Vendor or Uang Muka Vendor, or of the Saldo Awal
	// Utang of the old bill.
	Number           string
	VendorBillNumber string
	BillDate         time.Time
	DueDate          time.Time
	// DaysOverdue is the days from the due date to the report's date, 0 while it is not yet overdue.
	DaysOverdue int
	Outstanding decimal.Decimal
	Bucket      finance.AgingBucket
}

// AgingVendor is what a Vendor was owed on the report's date: its open bills, oldest due date first.
type AgingVendor struct {
	Vendor  VendorRef
	Bills   []AgingBill
	Buckets finance.AgingAmounts
}

// PayablesAging is Umur Utang: what was owed to Vendors on a date, by how far past due.
type PayablesAging struct {
	Currency finance.Currency
	AsOf     time.Time
	Vendors  []AgingVendor
	// Totals.Total equals the balance of the AP_TRADE Account in the General Ledger on AsOf.
	Totals finance.AgingAmounts
}

func (s *service) PayablesAging(ctx context.Context, asOf time.Time) (PayablesAging, error) {
	if asOf.IsZero() {
		return PayablesAging{}, &core.ValidationError{Fields: []core.FieldError{{Field: "as_of", Message: "wajib diisi"}}}
	}
	var (
		rows     []store.ListAgingBillsRow
		currency finance.Currency
	)
	// One snapshot, so the bills and the payments that settled them are of one moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		if rows, err = s.q.WithTx(tx).ListAgingBills(ctx, asOf); err != nil {
			return fmt.Errorf("list the bills owed: %w", err)
		}
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("payables aging currency: %w", err)
		}
		currency = documentCurrency.Currency
		return nil
	})
	if err != nil {
		return PayablesAging{}, err
	}
	return payablesAgingOf(currency, asOf, rows), nil
}

// payablesAgingOf groups the rows of one snapshot, which come ordered by Vendor.
func payablesAgingOf(currency finance.Currency, asOf time.Time, rows []store.ListAgingBillsRow) PayablesAging {
	report := PayablesAging{Currency: currency, AsOf: asOf, Vendors: []AgingVendor{}}
	for _, r := range rows {
		if n := len(report.Vendors); n == 0 || report.Vendors[n-1].Vendor.ID != r.VendorID {
			report.Vendors = append(report.Vendors, AgingVendor{Vendor: VendorRef{ID: r.VendorID, Code: r.VendorCode, Name: r.VendorName}})
		}
		v := &report.Vendors[len(report.Vendors)-1]
		days, bucket := finance.Age(r.DueDate, asOf)
		v.Bills = append(v.Bills, AgingBill{
			Kind: BillKind(r.Kind), ID: r.ID, Number: r.Number, VendorBillNumber: r.VendorBillNumber, BillDate: r.BillDate,
			DueDate: r.DueDate, DaysOverdue: days, Outstanding: r.Outstanding, Bucket: bucket,
		})
		v.Buckets.Add(bucket, r.Outstanding)
		report.Totals.Add(bucket, r.Outstanding)
	}
	return report
}
