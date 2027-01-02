package sales

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// Settlement is what is left of a POSTED Sales Invoice or old invoice (Faktur terbuka) and the
// POSTED Customer Payments that settled the rest, in the order they were posted.
type Settlement struct {
	// Outstanding is the invoice's value less Σ Settled of Payments and what its POSTED Credit Notes took
	// off it (Reduction); Sisa in the UI.
	Outstanding decimal.Decimal
	Status      finance.SettlementStatus
	Payments    []SettlementPayment
	// CreditNotes are the POSTED Credit Notes that cancelled part of the invoice, in the order they were
	// posted; none for an old invoice.
	CreditNotes []SettlementCreditNote
	// PendingPayments are the SUBMITTED payments already naming the invoice; they take nothing off it.
	PendingPayments []PendingPayment
}

// PendingPayment is a SUBMITTED Customer Payment's claim on an invoice: nothing is settled until it is
// posted, but receiving the invoice again meanwhile would settle it twice.
type PendingPayment struct {
	CustomerPaymentID uuid.UUID
	DraftCode         string
	Approved          bool
	// Settled is its Dilunasi of the invoice.
	Settled decimal.Decimal
}

// pendingPayments is what every SUBMITTED payment other than excludedID is about to settle of each
// of the invoices ids, in the order of their draft codes.
func pendingPayments(
	ctx context.Context, q *store.Queries, excludedID uuid.UUID, ids ...uuid.UUID,
) (map[uuid.UUID][]PendingPayment, error) {
	rows, err := q.PendingPaymentsOfInvoices(ctx, store.PendingPaymentsOfInvoicesParams{ExcludedDocumentID: excludedID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("read the payments waiting on the invoices: %w", err)
	}
	pending := map[uuid.UUID][]PendingPayment{}
	for _, r := range rows {
		pending[r.InvoiceID] = append(pending[r.InvoiceID], PendingPayment{
			CustomerPaymentID: r.CustomerPaymentID, DraftCode: r.DraftCode, Approved: r.Approved, Settled: r.Settled,
		})
	}
	return pending, nil
}

// SettlementCreditNote is one POSTED Credit Note's part in reducing an invoice.
type SettlementCreditNote struct {
	CreditNoteID uuid.UUID
	Number       string
	DocumentDate time.Time
	// Total is the value of the Credit Note, PPN included.
	Total decimal.Decimal
	// NetTotal is what of the Total reaches the receivable: without the PPN the Customer collects.
	NetTotal decimal.Decimal
	// Reduction is the part of NetTotal that took off what the invoice still owed when the Credit Note was
	// posted; the rest of it, less the Koreksi PPh 23, is Kredit Pelanggan.
	Reduction decimal.Decimal
}

// SettlementPayment is one POSTED Customer Payment's part in settling an invoice.
type SettlementPayment struct {
	CustomerPaymentID uuid.UUID
	Number            string
	DocumentDate      time.Time
	// Settled is the Dilunasi of the payment's allocation to the invoice.
	Settled decimal.Decimal
}

// invoiceReductions is what every document other than excludedID takes off each of the invoices ids,
// Sales Invoices or old invoices, POSTED or VOIDED, in the order they were posted.
func invoiceReductions(
	ctx context.Context, q *store.Queries, excludedID uuid.UUID, ids ...uuid.UUID,
) (map[uuid.UUID][]finance.Reduction, error) {
	rows, err := q.ReductionsOfInvoices(ctx, store.ReductionsOfInvoicesParams{Ids: ids, ExcludedDocumentID: excludedID})
	if err != nil {
		return nil, fmt.Errorf("read what reduces the invoices: %w", err)
	}
	reductions := map[uuid.UUID][]finance.Reduction{}
	for _, r := range rows {
		kind := customerPaymentsSettling.Kind
		if r.Kind == string(JournalSourceCreditNote) {
			kind = creditNoteKind
		}
		reductions[r.InvoiceID] = append(reductions[r.InvoiceID], finance.Reduction{
			DocumentID: r.DocumentID, Kind: kind, Number: r.Number, Date: r.DocumentDate, VoidDate: r.VoidDate, Amount: r.Amount,
		})
	}
	return reductions, nil
}

// settlementOf is what is left of an invoice worth value, given what reduces it.
func settlementOf(value decimal.Decimal, reductions []finance.Reduction) Settlement {
	out := Settlement{Outstanding: value.Sub(finance.PostedTotal(reductions)), Payments: []SettlementPayment{}}
	settled := false
	for _, r := range reductions {
		switch {
		case r.VoidDate != nil:
		case r.Kind == customerPaymentsSettling.Kind:
			settled = true
			out.Payments = append(out.Payments, SettlementPayment{
				CustomerPaymentID: r.DocumentID, Number: r.Number, DocumentDate: r.Date, Settled: r.Amount,
			})
		case r.Amount.IsPositive():
			// A Credit Note that took nothing off leaves the invoice as unpaid as it was.
			settled = true
		}
	}
	out.Status = finance.SettlementStatusOf(out.Outstanding, settled)
	return out
}

// creditNoteKind names a Credit Note as a refusal does.
const creditNoteKind = "Nota Kredit"

var customerPaymentsSettling = finance.SettlingPayments{
	Field: "customer_payment", Kind: "Penerimaan Pelanggan",
	Settled: "sudah dilunasi", UndoFirst: "void penerimaannya lebih dulu",
}

// checkSalesInvoiceVoid refuses to void a Faktur Penjualan or Uang Muka Pelanggan, named label, that a
// POSTED Customer Payment settled or a POSTED
// Credit Note cancelled part of, or on a date before the Void of a payment that settled it or of a
// Credit Note over it, one that took nothing off it included. The lifecycle holds the invoice FOR
// UPDATE, which a payment or Credit Note posting waits for.
func checkSalesInvoiceVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, label string, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	reductions, err := invoiceReductions(ctx, q.WithTx(tx), uuid.Nil, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("sales invoice %s: %w", id, err)
	}
	violations := customerPaymentsSettling.VoidViolations(label, reductions[id], voidDate)
	var creditNotes []string
	for _, r := range reductions[id] {
		if r.Kind == creditNoteKind && r.VoidDate == nil {
			creditNotes = append(creditNotes, r.Number)
		}
	}
	if len(creditNotes) > 0 {
		slices.Sort(creditNotes)
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingDocumentSettled, Field: "credit_note",
			Message: "Faktur Penjualan sudah dibatalkan sebagian oleh Nota Kredit " + strings.Join(creditNotes, ", ") + "; void Nota Kredit lebih dulu",
		})
	}
	return finance.VoidCheck{Violations: violations}, nil
}

// openingLineIDs are the ids by which the old invoices of an Opening Receivable are reduced.
func openingLineIDs(lines []store.ListOpeningReceivableLinesRow) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(lines))
	for _, l := range lines {
		ids = append(ids, l.ID)
	}
	return ids
}

// checkOpeningReceivableVoid refuses to void an Opening Receivable of which a POSTED Customer
// Payment settled any old invoice, or on a date before the Void of a payment that did.
func checkOpeningReceivableVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	lines, err := q.WithTx(tx).ListOpeningReceivableLines(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the lines of opening receivable %s: %w", id, err)
	}
	reductions, err := invoiceReductions(ctx, q.WithTx(tx), uuid.Nil, openingLineIDs(lines)...)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("opening receivable %s: %w", id, err)
	}
	all := slices.Concat(slices.Collect(maps.Values(reductions))...)
	return finance.VoidCheck{Violations: customerPaymentsSettling.VoidViolations("Saldo Awal Piutang", all, voidDate)}, nil
}

func creditNotesOf(rows []store.ListSalesInvoiceCreditNotesRow) []SettlementCreditNote {
	notes := make([]SettlementCreditNote, 0, len(rows))
	for _, r := range rows {
		notes = append(notes, SettlementCreditNote{CreditNoteID: r.CreditNoteID, Number: r.Number, DocumentDate: r.DocumentDate, Total: r.Total, NetTotal: r.NetTotal, Reduction: r.Reduction})
	}
	return notes
}
