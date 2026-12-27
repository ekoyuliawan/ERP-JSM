package sales

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// AgingInvoice is one open invoice (Faktur Penjualan or old invoice of a Saldo Awal Piutang) with what
// it still owed on the report's date.
type AgingInvoice struct {
	Kind        InvoiceKind
	ID          uuid.UUID
	Number      string
	InvoiceDate time.Time
	DueDate     time.Time
	// DaysOverdue is the days from the due date to the report's date, 0 while it is not yet overdue.
	DaysOverdue int
	Outstanding decimal.Decimal
	Bucket      finance.AgingBucket
}

// AgingCustomer is what a Customer owed on the report's date: its open invoices, oldest due date first,
// the Kredit Pelanggan it held as a deduction, and what is left of both.
type AgingCustomer struct {
	Customer CustomerRef
	Invoices []AgingInvoice
	Buckets  finance.AgingAmounts
	Credit   decimal.Decimal
	// Balance is Buckets.Total less Credit: the Customer's share of the balance of AR_TRADE.
	Balance decimal.Decimal
}

// AgingTotals is the figures of every Customer together.
type AgingTotals struct {
	Buckets finance.AgingAmounts
	Credit  decimal.Decimal
	// Balance equals the balance of the AR_TRADE Account in the General Ledger on the report's date.
	Balance decimal.Decimal
}

// ReceivablesAging is Umur Piutang: what Customers owed on a date, by how far past due.
type ReceivablesAging struct {
	Currency  finance.Currency
	AsOf      time.Time
	Customers []AgingCustomer
	Totals    AgingTotals
}

func (s *service) ReceivablesAging(ctx context.Context, asOf time.Time) (ReceivablesAging, error) {
	if asOf.IsZero() {
		return ReceivablesAging{}, &core.ValidationError{Fields: []core.FieldError{{Field: "as_of", Message: "wajib diisi"}}}
	}
	var (
		invoices []store.ListAgingInvoicesRow
		credits  []store.ListAgingCreditsRow
		currency finance.Currency
	)
	// One snapshot, so the invoices, the payments that settled them and the credit are of one moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		if invoices, err = q.ListAgingInvoices(ctx, asOf); err != nil {
			return fmt.Errorf("list the invoices owed: %w", err)
		}
		if credits, err = q.ListAgingCredits(ctx, asOf); err != nil {
			return fmt.Errorf("list the customer credit: %w", err)
		}
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("receivables aging currency: %w", err)
		}
		currency = documentCurrency.Currency
		return nil
	})
	if err != nil {
		return ReceivablesAging{}, err
	}
	return agingOf(currency, asOf, invoices, credits), nil
}

// agingOf groups the rows of one snapshot per Customer, by code: those owing something and those that
// hold only credit.
func agingOf(currency finance.Currency, asOf time.Time, invoices []store.ListAgingInvoicesRow, credits []store.ListAgingCreditsRow) ReceivablesAging {
	report := ReceivablesAging{Currency: currency, AsOf: asOf}
	known := map[uuid.UUID]CustomerRef{}
	var ids []uuid.UUID
	note := func(id uuid.UUID, code, name string) {
		if _, found := known[id]; !found {
			ids = append(ids, id)
			known[id] = CustomerRef{ID: id, Code: code, Name: name}
		}
	}
	for _, r := range invoices {
		note(r.CustomerID, r.CustomerCode, r.CustomerName)
	}
	for _, r := range credits {
		note(r.CustomerID, r.CustomerCode, r.CustomerName)
	}
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return strings.Compare(known[a].Code, known[b].Code) })
	report.Customers = make([]AgingCustomer, 0, len(ids))
	index := map[uuid.UUID]int{}
	for _, id := range ids {
		index[id] = len(report.Customers)
		report.Customers = append(report.Customers, AgingCustomer{Customer: known[id]})
	}
	for _, r := range invoices {
		c := &report.Customers[index[r.CustomerID]]
		days, bucket := finance.Age(r.DueDate, asOf)
		c.Invoices = append(c.Invoices, AgingInvoice{
			Kind: InvoiceKind(r.Kind), ID: r.ID, Number: r.Number, InvoiceDate: r.InvoiceDate, DueDate: r.DueDate,
			DaysOverdue: days, Outstanding: r.Outstanding, Bucket: bucket,
		})
		c.Buckets.Add(bucket, r.Outstanding)
	}
	for _, r := range credits {
		report.Customers[index[r.CustomerID]].Credit = r.Credit
	}
	for i := range report.Customers {
		c := &report.Customers[i]
		c.Balance = c.Buckets.Total.Sub(c.Credit)
		report.Totals.Buckets.AddAll(c.Buckets)
		report.Totals.Credit = report.Totals.Credit.Add(c.Credit)
		report.Totals.Balance = report.Totals.Balance.Add(c.Balance)
	}
	return report
}
