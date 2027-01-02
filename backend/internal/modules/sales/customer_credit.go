package sales

import (
	"context"
	"errors"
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

// CustomerCredit is what a Customer has overpaid and not yet drawn on (GLOSSARY: Customer Credit,
// label Kredit Pelanggan, ADR 0016), as its sources say: no document of its own.
type CustomerCredit struct {
	Currency  finance.Currency
	Available decimal.Decimal
	// Sources are the POSTED Customer Payments that overpaid, oldest first, the order credit is used in.
	Sources []CreditSource
	// PendingRefunds are the SUBMITTED refunds about to draw the credit.
	PendingRefunds []PendingRefund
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
		pending  []PendingRefund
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
		if sources, err = creditSources(ctx, q, customerID, asOf); err != nil {
			return err
		}
		pending, err = pendingRefunds(ctx, q, uuid.Nil, customerID)
		return err
	})
	if err != nil {
		return CustomerCredit{}, err
	}
	return CustomerCredit{Currency: currency, Available: totalAvailable(sources), Sources: sources, PendingRefunds: pending}, nil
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
func insufficientCreditViolation(allocations []store.ListCustomerPaymentAllocationsRow, available decimal.Decimal, date time.Time, currency finance.Currency) (finance.PostingViolation, bool) {
	used := decimal.Zero
	for i, a := range allocations {
		used = used.Add(a.CreditUsed)
		if used.GreaterThan(available) {
			return finance.PostingViolation{
				Code:  finance.PostingCustomerCreditInsufficient,
				Field: fmt.Sprintf("allocations.%d.credit_used", i),
				Message: fmt.Sprintf("Kredit dipakai sampai faktur %s berjumlah %s, melebihi Kredit Pelanggan tersedia %s pada tanggal penerimaan %s",
					a.InvoiceNumber, currency.Format(used), currency.Format(available), core.FormatDate(date)),
			}, true
		}
	}
	return finance.PostingViolation{}, false
}

// lockedCreditSources is the sources of a Customer's credit a payment or refund dated date may draw,
// each locked until tx ends, so no other document draws it and none is voided meanwhile. It locks
// nothing for a payment that draws no credit. The sources are read before the lock to pick what to
// lock and again after it, since the first read may be stale. A source that only shows credit left on
// the second read, because a Void of its user committed in between, is not locked and so not drawable:
// the document is refused and may be tried again.
func lockedCreditSources(ctx context.Context, q *store.Queries, customerID uuid.UUID, date time.Time, used decimal.Decimal) ([]CreditSource, error) {
	if !used.IsPositive() {
		return nil, nil
	}
	candidates, err := creditSources(ctx, q, customerID, &date)
	if err != nil {
		return nil, err
	}
	var paymentIDs, creditNoteIDs []uuid.UUID
	locked := map[uuid.UUID]bool{}
	for _, source := range candidates {
		if !source.Available.IsPositive() {
			continue
		}
		locked[source.DocumentID] = true
		if source.isCreditNote() {
			creditNoteIDs = append(creditNoteIDs, source.DocumentID)
		} else {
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
	sources, err := creditSources(ctx, q, customerID, &date)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(sources, func(s CreditSource) bool { return !locked[s.DocumentID] }), nil
}

// lockCreditCustomer locks the Customer of a document that draws or pays back credit until tx ends and
// says whether it is active. taking is set at Posting, so that no other document takes the Customer's
// credit meanwhile: the date rule (creditTake) is of the Customer's credit as a whole, and two
// documents drawing on different sources would otherwise not see each other.
func lockCreditCustomer(ctx context.Context, q *store.Queries, customerID uuid.UUID, taking bool) (bool, error) {
	ids := []uuid.UUID{customerID}
	if taking {
		customers, err := q.LockOpeningCustomersExclusive(ctx, ids)
		if err != nil {
			return false, fmt.Errorf("lock customer: %w", err)
		}
		return len(customers) > 0 && customers[0].IsActive, nil
	}
	customers, err := q.LockOpeningCustomersShared(ctx, ids)
	if err != nil {
		return false, fmt.Errorf("lock customer: %w", err)
	}
	return len(customers) > 0 && customers[0].IsActive, nil
}

// creditTake is amount taken of the credit of the Customer code by a document, against what every
// document POSTED or VOIDED takes or adds, for finance.BackdatedViolation: a voided one still stands in
// the ledger until its void date, so the Customer's credit may not go below zero on any date from the
// document's on (#462). Read it after the Customer is locked and after the credit sources are read for
// the last time, or a user being voided could still read as POSTED and go unnamed.
func creditTake(ctx context.Context, q *store.Queries, customerID uuid.UUID, code string, amount decimal.Decimal) (finance.PendingReduction, error) {
	rows, err := q.ListCustomerCreditTakes(ctx, customerID)
	if err != nil {
		return finance.PendingReduction{}, fmt.Errorf("read what took the customer's credit: %w", err)
	}
	take := finance.PendingReduction{Owing: "Kredit Pelanggan " + code, Amount: amount}
	for _, r := range rows {
		reduction := finance.Reduction{
			Kind: customerPaymentsSettling.Kind, Number: r.Number, Date: r.DocumentDate, VoidDate: r.VoidDate, Amount: r.Amount,
		}
		switch finance.JournalSourceType(r.Kind) {
		case JournalSourceCustomerRefund:
			reduction.Kind = "Pengembalian Dana Pelanggan"
		case JournalSourceCreditNote:
			reduction.Kind = creditNoteKind
		}
		take.Reductions = append(take.Reductions, reduction)
	}
	return take, nil
}

// voidedSource is a source of credit being voided: its Customer, its date, and added, what it put into
// the Customer's credit, net.
type voidedSource struct {
	customerID uuid.UUID
	code       string
	date       time.Time
	added      decimal.Decimal
}

// creditVoidViolations refuses the Void of source dated voidDate. While users, the POSTED payments and
// refunds that drew its credit (what label names), is not empty it names them. Otherwise it refuses when
// taking what source added away from that date on would leave the Customer's credit below zero on some
// day, because a document that drew it was only voided later; it then locks the Customer, so no other
// document takes the credit meanwhile. Nothing is checked for a source that adds nothing, nor before its
// own date, which the reversal refuses.
func creditVoidViolations(ctx context.Context, q *store.Queries, label string, users []string, source voidedSource, voidDate time.Time) ([]finance.PostingViolation, error) {
	if len(users) > 0 {
		return creditUsedByOthersViolation(label, users), nil
	}
	if !source.added.IsPositive() || voidDate.Before(source.date) {
		return nil, nil
	}
	if _, err := lockCreditCustomer(ctx, q, source.customerID, true); err != nil {
		return nil, err
	}
	// The source stays among the reductions as what it added, so taking it again takes it away.
	take, err := creditTake(ctx, q, source.customerID, source.code, source.added)
	if err != nil {
		return nil, err
	}
	violation, found := finance.BackdatedViolation("tanggal void", voidDate, []finance.PendingReduction{take})
	if !found {
		return nil, nil
	}
	violation.Code, violation.Field = finance.PostingCustomerCreditUsed, "void_date"
	return []finance.PostingViolation{violation}, nil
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
// "Lebih bayar penerimaan ini") the POSTED payments or refunds numbers drew, naming them.
func creditUsedByOthersViolation(source string, numbers []string) []finance.PostingViolation {
	return []finance.PostingViolation{{
		Code: finance.PostingCustomerCreditUsed, Field: "customer_credit",
		Message: source + " sudah dipakai " + strings.Join(numbers, ", ") + "; void dokumen itu lebih dulu",
	}}
}
