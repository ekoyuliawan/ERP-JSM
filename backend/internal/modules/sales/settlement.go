package sales

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// SettlementStatus is how far the payments of a Customer have settled an open invoice. It is
// worked out from what is left of the invoice, never stored as a Document Status.
type SettlementStatus string

const (
	SettlementUnpaid  SettlementStatus = "UNPAID"
	SettlementPartial SettlementStatus = "PARTIAL"
	SettlementPaid    SettlementStatus = "PAID"
)

// Settlement is what is left of a POSTED Sales Invoice or old invoice (Faktur terbuka) and the
// POSTED Customer Payments that settled the rest, in the order they were posted.
type Settlement struct {
	// Outstanding is the invoice's value less Σ Settled of Payments and what its POSTED Credit Notes took
	// off it (Reduction); Sisa in the UI.
	Outstanding decimal.Decimal
	Status      SettlementStatus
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
	status := SettlementPartial
	switch {
	case len(payments) == 0 && !creditNotes.IsPositive():
		status = SettlementUnpaid
	case !outstanding.IsPositive():
		status = SettlementPaid
	}
	return Settlement{Outstanding: outstanding, Status: status, Payments: payments}
}

// settledInvoiceViolation is the refusal of a Void of an invoice that POSTED Customer Payments
// settled, naming them, or none when numbers is empty.
func settledInvoiceViolation(what string, numbers []string) []finance.PostingViolation {
	if len(numbers) == 0 {
		return nil
	}
	return []finance.PostingViolation{{
		Code: finance.PostingDocumentSettled, Field: "customer_payment",
		Message: what + " sudah dilunasi Penerimaan Pelanggan " + strings.Join(numbers, ", ") + "; void penerimaannya lebih dulu",
	}}
}

// voidedBeforePaymentVoidViolation is the refusal of a Void of an invoice dated before the Void of a
// Customer Payment that settled it, naming those payments, or none when payments is empty. The
// invoice's reversal would reach the ledger first and leave, on the days between, the payment's credit
// with no invoice for it to settle, so AR_TRADE would differ from what the Customers owe on those days.
func voidedBeforePaymentVoidViolation(what string, payments []string, voidDate time.Time) []finance.PostingViolation {
	if len(payments) == 0 {
		return nil
	}
	return []finance.PostingViolation{{
		Code: finance.PostingDocumentSettled, Field: "void_date",
		Message: fmt.Sprintf("tanggal void %s %s lebih awal daripada void Penerimaan Pelanggan yang melunasinya (%s); pakai tanggal yang sama atau sesudahnya",
			what, voidDate.Format(time.DateOnly), strings.Join(payments, ", ")),
	}}
}

// checkSalesInvoiceVoid refuses to void a Sales Invoice a POSTED Customer Payment settled or a POSTED
// Credit Note cancelled part of, or on a date before the Void of a payment that settled it. The
// lifecycle holds the invoice FOR UPDATE, which a payment or Credit Note posting waits for.
func checkSalesInvoiceVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, voidDate time.Time) (finance.VoidCheck, error) {
	numbers, err := q.WithTx(tx).ListPostedPaymentNumbersOfSalesInvoice(ctx, &id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of sales invoice %s: %w", id, err)
	}
	later, err := q.WithTx(tx).ListPaymentVoidsAfterOfSalesInvoice(ctx, store.ListPaymentVoidsAfterOfSalesInvoiceParams{VoidDate: &voidDate, SalesInvoiceID: &id})
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the voided payments of sales invoice %s: %w", id, err)
	}
	voided := make([]string, 0, len(later))
	for _, r := range later {
		voided = append(voided, voidedPayment(r.Number, r.VoidDate))
	}
	creditNotes, err := q.WithTx(tx).ListPostedCreditNoteNumbersOfSalesInvoice(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the credit notes of sales invoice %s: %w", id, err)
	}
	violations := settledInvoiceViolation("Faktur Penjualan", numbers)
	violations = append(violations, voidedBeforePaymentVoidViolation("Faktur Penjualan", voided, voidDate)...)
	if len(creditNotes) > 0 {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingDocumentSettled, Field: "credit_note",
			Message: "Faktur Penjualan sudah dibatalkan sebagian oleh Nota Kredit " + strings.Join(creditNotes, ", ") + "; void Nota Kredit lebih dulu",
		})
	}
	return finance.VoidCheck{Violations: violations}, nil
}

// voidedPayment is a payment number with the date it was voided, as the refusal names it.
func voidedPayment(number string, voidDate time.Time) string {
	return number + " dibatalkan " + voidDate.Format(time.DateOnly)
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
	voided := make([]string, 0, len(later))
	for _, r := range later {
		voided = append(voided, voidedPayment(r.Number, r.VoidDate))
	}
	violations := settledInvoiceViolation("Saldo Awal Piutang", numbers)
	violations = append(violations, voidedBeforePaymentVoidViolation("Saldo Awal Piutang", voided, voidDate)...)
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
