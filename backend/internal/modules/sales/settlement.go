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
}

// SettlementCreditNote is one POSTED Credit Note's part in reducing an invoice.
type SettlementCreditNote struct {
	CreditNoteID uuid.UUID
	Number       string
	DocumentDate time.Time
	// Total is the value of the Credit Note, PPN included.
	Total decimal.Decimal
	// Reduction is the part of Total that took off what the invoice still owed when the Credit Note was
	// posted; the rest of Total is Kredit Pelanggan.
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

// settlementOf is what is left of an invoice worth value after payments settled their parts and its
// POSTED Credit Notes took off creditNotes in all (the Reduction of each, not its Total).
func settlementOf(value decimal.Decimal, payments []SettlementPayment, creditNotes decimal.Decimal) Settlement {
	outstanding := value.Sub(creditNotes)
	for _, p := range payments {
		outstanding = outstanding.Sub(p.Settled)
	}
	status := finance.SettlementStatusOf(outstanding, len(payments) > 0 || creditNotes.IsPositive())
	return Settlement{Outstanding: outstanding, Status: status, Payments: payments}
}

var customerPaymentsSettling = finance.SettlingPayments{
	Field: "customer_payment", Kind: "Penerimaan Pelanggan",
	Settled: "sudah dilunasi", UndoFirst: "void penerimaannya lebih dulu",
}

// checkSalesInvoiceVoid refuses to void a Sales Invoice a POSTED Customer Payment settled or a POSTED
// Credit Note cancelled part of, or on a date before the Void of a payment that settled it or of a
// Credit Note over it, one that took nothing off it included. The lifecycle holds the invoice FOR
// UPDATE, which a payment or Credit Note posting waits for.
func checkSalesInvoiceVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	numbers, err := q.WithTx(tx).ListPostedPaymentNumbersOfSalesInvoice(ctx, &id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of sales invoice %s: %w", id, err)
	}
	later, err := q.WithTx(tx).ListPaymentVoidsAfterOfSalesInvoice(ctx, store.ListPaymentVoidsAfterOfSalesInvoiceParams{VoidDate: &voidDate, SalesInvoiceID: &id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided payments of sales invoice %s: %w", id, err)
	}
	voided := make([]finance.VoidedPayment, 0, len(later))
	for _, r := range later {
		voided = append(voided, finance.VoidedPayment(r))
	}
	creditNotes, err := q.WithTx(tx).ListPostedCreditNoteNumbersOfSalesInvoice(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the credit notes of sales invoice %s: %w", id, err)
	}
	voidedNotes, err := q.WithTx(tx).ListCreditNoteVoidsAfterOfSalesInvoice(ctx, store.ListCreditNoteVoidsAfterOfSalesInvoiceParams{VoidDate: &voidDate, SalesInvoiceID: id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided credit notes of sales invoice %s: %w", id, err)
	}
	var violations []finance.PostingViolation
	if len(voidedNotes) == 0 {
		violations = customerPaymentsSettling.VoidViolations("Faktur Penjualan", numbers, voided, voidDate)
	} else {
		violations = append(customerPaymentsSettling.VoidViolations("Faktur Penjualan", numbers, nil, voidDate),
			voidedReductionsViolation(voided, voidedNotes, voidDate))
	}
	if len(creditNotes) > 0 {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingDocumentSettled, Field: "credit_note",
			Message: "Faktur Penjualan sudah dibatalkan sebagian oleh Nota Kredit " + strings.Join(creditNotes, ", ") + "; void Nota Kredit lebih dulu",
		})
	}
	return finance.VoidCheck{Violations: violations}, nil
}

// voidedReductionsViolation refuses a Sales Invoice Void dated before the Void of a Credit Note, naming
// with it the payments that stand in the way too: a refusal keeps one violation per code and field.
func voidedReductionsViolation(payments []finance.VoidedPayment, notes []store.ListCreditNoteVoidsAfterOfSalesInvoiceRow, voidDate time.Time) finance.PostingViolation {
	type voided struct {
		name string
		date time.Time
	}
	documents := make([]voided, 0, len(payments)+len(notes))
	for _, p := range payments {
		documents = append(documents, voided{customerPaymentsSettling.Kind + " " + p.Number, p.VoidDate})
	}
	for _, n := range notes {
		documents = append(documents, voided{"Nota Kredit " + n.Number, n.VoidDate})
	}
	slices.SortStableFunc(documents, func(a, b voided) int { return a.date.Compare(b.date) })
	named := make([]string, 0, len(documents))
	for _, d := range documents {
		named = append(named, d.name+" dibatalkan "+d.date.Format(time.DateOnly))
	}
	return finance.PostingViolation{
		Code: finance.PostingDocumentSettled, Field: "void_date",
		Message: fmt.Sprintf("tanggal void Faktur Penjualan %s lebih awal daripada void dokumen yang menguranginya (%s); pakai tanggal %s atau sesudahnya",
			voidDate.Format(time.DateOnly), strings.Join(named, ", "), documents[len(documents)-1].date.Format(time.DateOnly)),
	}
}

// checkOpeningReceivableVoid refuses to void an Opening Receivable of which a POSTED Customer
// Payment settled any old invoice, or on a date before the Void of a payment that did.
func checkOpeningReceivableVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	numbers, err := q.WithTx(tx).ListPostedPaymentNumbersOfOpeningReceivable(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of opening receivable %s: %w", id, err)
	}
	later, err := q.WithTx(tx).ListPaymentVoidsAfterOfOpeningReceivable(ctx, store.ListPaymentVoidsAfterOfOpeningReceivableParams{VoidDate: &voidDate, OpeningReceivableID: id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided payments of opening receivable %s: %w", id, err)
	}
	voided := make([]finance.VoidedPayment, 0, len(later))
	for _, r := range later {
		voided = append(voided, finance.VoidedPayment(r))
	}
	violations := customerPaymentsSettling.VoidViolations("Saldo Awal Piutang", numbers, voided, voidDate)
	return finance.VoidCheck{Violations: violations}, nil
}

func paymentsOf(rows []store.ListSalesInvoiceSettlementsRow) []SettlementPayment {
	payments := make([]SettlementPayment, 0, len(rows))
	for _, r := range rows {
		payments = append(payments, SettlementPayment{CustomerPaymentID: r.CustomerPaymentID, Number: r.Number, DocumentDate: r.DocumentDate, Settled: r.Settled})
	}
	return payments
}

func creditNotesOf(rows []store.ListSalesInvoiceCreditNotesRow) []SettlementCreditNote {
	notes := make([]SettlementCreditNote, 0, len(rows))
	for _, r := range rows {
		notes = append(notes, SettlementCreditNote{CreditNoteID: r.CreditNoteID, Number: r.Number, DocumentDate: r.DocumentDate, Total: r.Total, Reduction: r.Reduction})
	}
	return notes
}

// oldInvoicePayments groups the payments of an Opening Receivable by the line they settled.
func oldInvoicePayments(rows []store.ListOpeningReceivableSettlementsRow) map[int32][]SettlementPayment {
	byLine := map[int32][]SettlementPayment{}
	for _, r := range rows {
		byLine[r.LineNo] = append(byLine[r.LineNo], SettlementPayment{CustomerPaymentID: r.CustomerPaymentID, Number: r.Number, DocumentDate: r.DocumentDate, Settled: r.Settled})
	}
	return byLine
}
