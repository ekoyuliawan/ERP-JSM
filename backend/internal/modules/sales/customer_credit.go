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
	Currency  finance.Currency
	Available decimal.Decimal
	// Sources are the POSTED Customer Payments that overpaid, oldest first, the order credit is used in.
	Sources []CreditSource
}

// CreditSource is one POSTED Customer Payment's overpayment (Lebih bayar) or the part of one POSTED Credit
// Note's value that exceeded what its invoice owed, and what was drawn of it.
type CreditSource struct {
	// Kind is JournalSourceCustomerPayment or JournalSourceCreditNote.
	Kind         finance.JournalSourceType
	DocumentID   uuid.UUID
	Number       string
	DocumentDate time.Time
	// Amount is the overpayment (the cash received less the cash its allocations took) or the excess of the
	// Credit Note.
	Amount    decimal.Decimal
	Used      decimal.Decimal
	Available decimal.Decimal
	Uses      []CreditUse
}

// isCreditNote reports whether the credit comes from a Credit Note rather than a Customer Payment.
func (s CreditSource) isCreditNote() bool { return s.Kind == JournalSourceCreditNote }

// CreditUse is a part of a source's credit that a POSTED document drew: a Customer Payment (Kredit
// dipakai) or a Customer Refund (Pengembalian Dana Pelanggan).
type CreditUse struct {
	// Kind is JournalSourceCustomerPayment or JournalSourceCustomerRefund.
	Kind       finance.JournalSourceType
	DocumentID uuid.UUID
	Number     string
	Amount     decimal.Decimal
}

// creditSources reads the sources of a Customer's credit with what was drawn of each, as q sees them;
// with asOf only those dated no later.
func creditSources(ctx context.Context, q *store.Queries, customerID uuid.UUID, asOf *time.Time) ([]CreditSource, error) {
	rows, err := q.ListCreditSources(ctx, store.ListCreditSourcesParams{CustomerID: customerID, AsOf: asOf})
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
		bySource[u.SourceID] = append(bySource[u.SourceID], CreditUse{Kind: finance.JournalSourceType(u.UserKind), DocumentID: u.UserID, Number: u.UserNumber, Amount: u.Amount})
	}
	sources := make([]CreditSource, 0, len(rows))
	for _, r := range rows {
		sources = append(sources, CreditSource{
			Kind: finance.JournalSourceType(r.Kind), DocumentID: r.ID, Number: r.Number, DocumentDate: r.DocumentDate, Amount: r.Amount, Used: r.Used,
			Available: r.Amount.Sub(r.Used), Uses: bySource[r.ID],
		})
	}
	return sources, nil
}

func (s *service) CustomerCredit(ctx context.Context, customerID uuid.UUID, asOf *time.Time) (CustomerCredit, error) {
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
		sources, err = creditSources(ctx, q, customerID, asOf)
		return err
	})
	if err != nil {
		return CustomerCredit{}, err
	}
	return CustomerCredit{Currency: currency, Available: totalAvailable(sources), Sources: sources}, nil
}

func totalAvailable(sources []CreditSource) decimal.Decimal {
	total := decimal.Zero
	for _, source := range sources {
		total = total.Add(source.Available)
	}
	return total
}

// creditDraw is the part of one source's credit a payment draws.
type creditDraw struct {
	source CreditSource
	amount decimal.Decimal
}

// drawCredit takes amount from sources oldest first, each as far as it has credit available. The
// sources are checked to hold enough before it is called.
func drawCredit(sources []CreditSource, amount decimal.Decimal) []creditDraw {
	var draws []creditDraw
	left := amount
	for _, source := range sources {
		if !left.IsPositive() {
			break
		}
		take := decimal.Min(source.Available, left)
		if !take.IsPositive() {
			continue
		}
		draws = append(draws, creditDraw{source: source, amount: take})
		left = left.Sub(take)
	}
	return draws
}

// insufficientCreditViolation is why the Kredit dipakai of the allocations is more than the Customer has
// available on the receipt's date, naming the first allocation the credit runs out on, or false when
// it suffices.
func insufficientCreditViolation(allocations []store.ListCustomerPaymentAllocationsRow, available decimal.Decimal, date time.Time) (finance.PostingViolation, bool) {
	used := decimal.Zero
	for i, a := range allocations {
		used = used.Add(a.CreditUsed)
		if used.GreaterThan(available) {
			return finance.PostingViolation{
				Code:  finance.PostingCustomerCreditInsufficient,
				Field: fmt.Sprintf("allocations.%d.credit_used", i),
				Message: fmt.Sprintf("Kredit dipakai sampai faktur %s berjumlah %s, melebihi Kredit Pelanggan tersedia %s pada tanggal penerimaan %s",
					a.InvoiceNumber, used, available, date.Format(time.DateOnly)),
			}, true
		}
	}
	return finance.PostingViolation{}, false
}

// lockedCreditSources is the sources of a Customer's credit as they stand once those with credit left
// are locked until tx ends, so no other payment draws them and none is voided meanwhile. It locks
// nothing for a payment that draws no credit. Only the sources dated no later than date are drawable.
// The sources are read before the lock to pick what to lock and again after it, since the first read
// may be stale.
func lockedCreditSources(ctx context.Context, q *store.Queries, customerID uuid.UUID, date time.Time, used decimal.Decimal) ([]CreditSource, error) {
	if !used.IsPositive() {
		return nil, nil
	}
	candidates, err := creditSources(ctx, q, customerID, &date)
	if err != nil {
		return nil, err
	}
	var paymentIDs, creditNoteIDs []uuid.UUID
	for _, source := range candidates {
		switch {
		case !source.Available.IsPositive():
		case source.isCreditNote():
			creditNoteIDs = append(creditNoteIDs, source.DocumentID)
		default:
			paymentIDs = append(paymentIDs, source.DocumentID)
		}
	}
	// Payments before Credit Notes, each in id order, the one order every drawing document locks in.
	if err := q.LockPostedPayments(ctx, paymentIDs); err != nil {
		return nil, fmt.Errorf("lock credit sources: %w", err)
	}
	if err := q.LockPostedCreditNotes(ctx, creditNoteIDs); err != nil {
		return nil, fmt.Errorf("lock credit sources: %w", err)
	}
	return creditSources(ctx, q, customerID, &date)
}

// creditUser is the document that draws Customer Credit: a payment or a refund, never both.
type creditUser struct {
	payment *uuid.UUID
	refund  *uuid.UUID
}

// recordCreditUses writes what a payment or refund drew of each source, once it is POSTED.
func recordCreditUses(ctx context.Context, q *store.Queries, user creditUser, draws []creditDraw) error {
	for _, d := range draws {
		params := store.InsertCreditUseParams{UserPaymentID: user.payment, UserRefundID: user.refund, Amount: d.amount}
		if d.source.isCreditNote() {
			params.SourceCreditNoteID = &d.source.DocumentID
		} else {
			params.SourcePaymentID = &d.source.DocumentID
		}
		if err := q.InsertCreditUse(ctx, params); err != nil {
			return fmt.Errorf("record credit use: %w", err)
		}
	}
	return nil
}

// creditUsedByOthersViolation is the refusal of a Void of a document whose credit (what source names, e.g.
// "Lebih bayar penerimaan ini") other POSTED payments or refunds drew, naming them, or none when numbers is empty.
func creditUsedByOthersViolation(source string, numbers []string) []finance.PostingViolation {
	if len(numbers) == 0 {
		return nil
	}
	return []finance.PostingViolation{{
		Code: finance.PostingCustomerCreditUsed, Field: "customer_credit",
		Message: source + " sudah dipakai " + strings.Join(numbers, ", ") + "; void dokumen itu lebih dulu",
	}}
}
