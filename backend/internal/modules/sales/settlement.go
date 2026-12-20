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
	// Outstanding is the invoice's value less Σ Settled of Payments; Sisa in the UI.
	Outstanding decimal.Decimal
	Status      SettlementStatus
	Payments    []SettlementPayment
}

// SettlementPayment is one POSTED Customer Payment's part in settling an invoice.
type SettlementPayment struct {
	CustomerPaymentID uuid.UUID
	Number            string
	DocumentDate      time.Time
	// Settled is the Dilunasi of the payment's allocation to the invoice.
	Settled decimal.Decimal
}

// settlementOf is what is left of an invoice worth value after payments settled their parts.
func settlementOf(value decimal.Decimal, payments []SettlementPayment) Settlement {
	outstanding := value
	for _, p := range payments {
		outstanding = outstanding.Sub(p.Settled)
	}
	status := SettlementPartial
	switch {
	case len(payments) == 0:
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

// checkSalesInvoiceVoid refuses to void a Sales Invoice a POSTED Customer Payment settled. The
// lifecycle holds the invoice FOR UPDATE, which a payment posting waits for.
func checkSalesInvoiceVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID) (finance.VoidCheck, error) {
	numbers, err := q.WithTx(tx).ListPostedPaymentNumbersOfSalesInvoice(ctx, &id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of sales invoice %s: %w", id, err)
	}
	return finance.VoidCheck{Violations: settledInvoiceViolation("Faktur Penjualan", numbers)}, nil
}

// checkOpeningReceivableVoid refuses to void an Opening Receivable of which a POSTED Customer
// Payment settled any old invoice.
func checkOpeningReceivableVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID) (finance.VoidCheck, error) {
	numbers, err := q.WithTx(tx).ListPostedPaymentNumbersOfOpeningReceivable(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments of opening receivable %s: %w", id, err)
	}
	return finance.VoidCheck{Violations: settledInvoiceViolation("Saldo Awal Piutang", numbers)}, nil
}

func paymentsOf(rows []store.ListSalesInvoiceSettlementsRow) []SettlementPayment {
	payments := make([]SettlementPayment, 0, len(rows))
	for _, r := range rows {
		payments = append(payments, SettlementPayment{CustomerPaymentID: r.CustomerPaymentID, Number: r.Number, DocumentDate: r.DocumentDate, Settled: r.Settled})
	}
	return payments
}

// oldInvoicePayments groups the payments of an Opening Receivable by the line they settled.
func oldInvoicePayments(rows []store.ListOpeningReceivableSettlementsRow) map[int32][]SettlementPayment {
	byLine := map[int32][]SettlementPayment{}
	for _, r := range rows {
		byLine[r.LineNo] = append(byLine[r.LineNo], SettlementPayment{CustomerPaymentID: r.CustomerPaymentID, Number: r.Number, DocumentDate: r.DocumentDate, Settled: r.Settled})
	}
	return byLine
}
