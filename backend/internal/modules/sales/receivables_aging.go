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

// AgingBucket is how long an open invoice is past its due date on the report's date.
type AgingBucket string

const (
	AgingCurrent    AgingBucket = "CURRENT"
	AgingDays1To30  AgingBucket = "DAYS_1_30"
	AgingDays31To60 AgingBucket = "DAYS_31_60"
	AgingDays61To90 AgingBucket = "DAYS_61_90"
	AgingOver90     AgingBucket = "OVER_90"
)

// agingBucketOf is the group an invoice falls in when it is daysOverdue days past due; an invoice due
// that day or later is not yet overdue.
func agingBucketOf(daysOverdue int) AgingBucket {
	switch {
	case daysOverdue <= 0:
		return AgingCurrent
	case daysOverdue <= 30:
		return AgingDays1To30
	case daysOverdue <= 60:
		return AgingDays31To60
	case daysOverdue <= 90:
		return AgingDays61To90
	default:
		return AgingOver90
	}
}

// AgingAmounts is what is owed, by age group.
type AgingAmounts struct {
	Current, Days1To30, Days31To60, Days61To90, Over90, Total decimal.Decimal
}

func (a *AgingAmounts) add(bucket AgingBucket, amount decimal.Decimal) {
	switch bucket {
	case AgingCurrent:
		a.Current = a.Current.Add(amount)
	case AgingDays1To30:
		a.Days1To30 = a.Days1To30.Add(amount)
	case AgingDays31To60:
		a.Days31To60 = a.Days31To60.Add(amount)
	case AgingDays61To90:
		a.Days61To90 = a.Days61To90.Add(amount)
	case AgingOver90:
		a.Over90 = a.Over90.Add(amount)
	}
	a.Total = a.Total.Add(amount)
}

func (a *AgingAmounts) addAll(other AgingAmounts) {
	a.Current = a.Current.Add(other.Current)
	a.Days1To30 = a.Days1To30.Add(other.Days1To30)
	a.Days31To60 = a.Days31To60.Add(other.Days31To60)
	a.Days61To90 = a.Days61To90.Add(other.Days61To90)
	a.Over90 = a.Over90.Add(other.Over90)
	a.Total = a.Total.Add(other.Total)
}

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
	Bucket      AgingBucket
}

// AgingCustomer is what a Customer owed on the report's date: its open invoices, oldest due date first,
// the Kredit Pelanggan it held as a deduction, and what is left of both.
type AgingCustomer struct {
	Customer CustomerRef
	Invoices []AgingInvoice
	Buckets  AgingAmounts
	Credit   decimal.Decimal
	// Balance is Buckets.Total less Credit: the Customer's share of the balance of AR_TRADE.
	Balance decimal.Decimal
}

// AgingTotals is the figures of every Customer together.
type AgingTotals struct {
	Buckets AgingAmounts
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

const hoursPerDay = 24

// daysBetween counts the calendar days from from to to, both dates at midnight UTC.
func daysBetween(from, to time.Time) int {
	return int(to.Sub(from).Hours() / hoursPerDay)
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
		days := max(daysBetween(r.DueDate, asOf), 0)
		bucket := agingBucketOf(days)
		c.Invoices = append(c.Invoices, AgingInvoice{
			Kind: InvoiceKind(r.Kind), ID: r.ID, Number: r.Number, InvoiceDate: r.InvoiceDate, DueDate: r.DueDate,
			DaysOverdue: days, Outstanding: r.Outstanding, Bucket: bucket,
		})
		c.Buckets.add(bucket, r.Outstanding)
	}
	for _, r := range credits {
		report.Customers[index[r.CustomerID]].Credit = r.Credit
	}
	for i := range report.Customers {
		c := &report.Customers[i]
		c.Balance = c.Buckets.Total.Sub(c.Credit)
		report.Totals.Buckets.addAll(c.Buckets)
		report.Totals.Credit = report.Totals.Credit.Add(c.Credit)
		report.Totals.Balance = report.Totals.Balance.Add(c.Balance)
	}
	return report
}
