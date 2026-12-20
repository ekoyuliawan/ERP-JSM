package sales

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// CustomerCredit is what a Customer has overpaid and not yet drawn on (GLOSSARY: Customer Credit,
// label Kredit Pelanggan, ADR 0016), as its sources say: no document of its own.
type CustomerCredit struct {
	// Currency is the Base Currency the amounts are in.
	Currency finance.Currency
	// Available is Σ Available of the sources.
	Available decimal.Decimal
	// Sources are the POSTED Customer Payments that overpaid, oldest first, the order credit is used in.
	Sources []CreditSource
}

// CreditSource is one POSTED Customer Payment's overpayment (Lebih bayar) and what was drawn of it.
type CreditSource struct {
	CustomerPaymentID uuid.UUID
	Number            string
	DocumentDate      time.Time
	// Amount is the overpayment: the cash received less the cash its allocations took.
	Amount decimal.Decimal
	// Used is Σ Amount of Uses.
	Used decimal.Decimal
	// Available is Amount less Used.
	Available decimal.Decimal
	Uses      []CreditUse
}

// CreditUse is a part of a source's credit that a POSTED Customer Payment (Kredit dipakai) drew.
type CreditUse struct {
	CustomerPaymentID uuid.UUID
	Number            string
	Amount            decimal.Decimal
}

// creditSources reads the sources of a Customer's credit with what was drawn of each, as q sees them.
func creditSources(ctx context.Context, q *store.Queries, customerID uuid.UUID) ([]CreditSource, error) {
	rows, err := q.ListCreditSources(ctx, customerID)
	if err != nil {
		return nil, fmt.Errorf("list credit sources: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	uses, err := q.ListCreditUses(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list credit uses: %w", err)
	}
	bySource := map[uuid.UUID][]CreditUse{}
	for _, u := range uses {
		bySource[u.SourcePaymentID] = append(bySource[u.SourcePaymentID], CreditUse{CustomerPaymentID: u.UserPaymentID, Number: u.UserNumber, Amount: u.Amount})
	}
	sources := make([]CreditSource, 0, len(rows))
	for _, r := range rows {
		sources = append(sources, CreditSource{
			CustomerPaymentID: r.ID, Number: r.Number, DocumentDate: r.DocumentDate, Amount: r.Amount, Used: r.Used,
			Available: r.Amount.Sub(r.Used), Uses: bySource[r.ID],
		})
	}
	return sources, nil
}

func (s *service) CustomerCredit(ctx context.Context, customerID uuid.UUID) (CustomerCredit, error) {
	var (
		sources  []CreditSource
		currency finance.Currency
	)
	// One snapshot, so the Customer, its sources and their uses are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.GetCustomer(ctx, customerID); errors.Is(err, pgx.ErrNoRows) {
			return ErrCustomerNotFound
		} else if err != nil {
			return fmt.Errorf("read customer: %w", err)
		}
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("customer credit currency: %w", err)
		}
		currency = documentCurrency.Currency
		sources, err = creditSources(ctx, q, customerID)
		return err
	})
	if err != nil {
		return CustomerCredit{}, err
	}
	credit := CustomerCredit{Currency: currency, Available: decimal.Zero, Sources: sources}
	for _, source := range sources {
		credit.Available = credit.Available.Add(source.Available)
	}
	return credit, nil
}

// creditDraw is the part of one source's credit a payment draws.
type creditDraw struct {
	sourceID uuid.UUID
	amount   decimal.Decimal
}

// drawCredit takes amount from sources oldest first, each as far as it has credit available, and
// says what was left undrawn when the sources ran out.
func drawCredit(sources []CreditSource, amount decimal.Decimal) (draws []creditDraw, short decimal.Decimal) {
	short = amount
	for _, source := range sources {
		if !short.IsPositive() {
			break
		}
		take := decimal.Min(source.Available, short)
		if !take.IsPositive() {
			continue
		}
		draws = append(draws, creditDraw{sourceID: source.CustomerPaymentID, amount: take})
		short = short.Sub(take)
	}
	return draws, short
}

// creditUsedViolation is why the Kredit dipakai of the allocations is more than the Customer has
// available, naming the first allocation the credit runs out on, or false when it suffices.
func creditUsedViolation(allocations []store.ListCustomerPaymentAllocationsRow, available decimal.Decimal) (finance.PostingViolation, bool) {
	used := decimal.Zero
	for i, a := range allocations {
		used = used.Add(a.CreditUsed)
		if used.GreaterThan(available) {
			return finance.PostingViolation{
				Code:  finance.PostingCustomerCreditInsufficient,
				Field: fmt.Sprintf("allocations.%d.credit_used", i),
				Message: fmt.Sprintf("Kredit dipakai sampai faktur %s berjumlah %s, melebihi Kredit Pelanggan tersedia %s",
					a.InvoiceNumber, used, available),
			}, true
		}
	}
	return finance.PostingViolation{}, false
}

// creditUsedBy is the sources a payment of the Customer draws on, locked until tx ends, and the
// credit the Customer has available in them. It locks nothing for a payment that draws no credit.
func creditUsedBy(ctx context.Context, q *store.Queries, customerID uuid.UUID, used decimal.Decimal) ([]CreditSource, decimal.Decimal, error) {
	if !used.IsPositive() {
		return nil, decimal.Zero, nil
	}
	if err := q.LockCreditSourcesOfCustomer(ctx, customerID); err != nil {
		return nil, decimal.Zero, fmt.Errorf("lock credit sources: %w", err)
	}
	sources, err := creditSources(ctx, q, customerID)
	if err != nil {
		return nil, decimal.Zero, err
	}
	available := decimal.Zero
	for _, source := range sources {
		available = available.Add(source.Available)
	}
	return sources, available, nil
}

// recordCreditUses writes what a payment drew of each source, once it is POSTED.
func recordCreditUses(ctx context.Context, q *store.Queries, paymentID uuid.UUID, draws []creditDraw) error {
	for _, d := range draws {
		if err := q.InsertCreditUse(ctx, store.InsertCreditUseParams{UserPaymentID: paymentID, SourcePaymentID: d.sourceID, Amount: d.amount}); err != nil {
			return fmt.Errorf("record credit use: %w", err)
		}
	}
	return nil
}

// creditUsedViolations is the refusal of a Void of a payment whose overpayment other POSTED payments
// drew, naming them, or none when numbers is empty.
func creditUsedViolations(numbers []string) []finance.PostingViolation {
	if len(numbers) == 0 {
		return nil
	}
	return []finance.PostingViolation{{
		Code: finance.PostingCustomerCreditUsed, Field: "customer_credit",
		Message: "Lebih bayar penerimaan ini sudah dipakai Penerimaan Pelanggan " + strings.Join(numbers, ", ") + "; void penerimaan itu lebih dulu",
	}}
}
