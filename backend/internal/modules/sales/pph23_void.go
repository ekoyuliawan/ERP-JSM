package sales

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// voidedDocument names the POSTED payment or Credit Note whose Void is being checked, leaving the other ID zero.
type voidedDocument struct {
	payment, creditNote uuid.UUID
}

// creditNotesBlockingVoid is the numbers of the POSTED Credit Notes that must be voided before voided may be, none when
// its Void leaves enough PPh 23 withheld on the invoice. A Koreksi PPh 23 is fixed at Posting from what was withheld and
// what stayed of the invoice then, and voiding a payment or an older Credit Note moves both under it: what is withheld
// and not corrected may then not fall below the smaller of all that is withheld and the Estimated PPh 23 of what stays,
// both without voided. A shortfall of up to one minor unit a line of the invoice is only the rounding of
// parts cancelled apart. The caller holds the invoice locked.
func creditNotesBlockingVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, fin finance.Service, invoiceID uuid.UUID, currencyCode string, voided voidedDocument) ([]string, error) {
	figures, err := q.PPh23WithheldLeftOfSalesInvoice(ctx, store.PPh23WithheldLeftOfSalesInvoiceParams{
		SalesInvoiceID: invoiceID, ExcludedPaymentID: voided.payment, ExcludedCreditNoteID: voided.creditNote,
	})
	if err != nil {
		return nil, fmt.Errorf("read the PPh 23 withheld on sales invoice %s: %w", invoiceID, err)
	}
	invoiceLines, err := q.ListInvoiceLinesToCancel(ctx, store.ListInvoiceLinesToCancelParams{SalesInvoiceID: invoiceID, ExcludedCreditNoteID: voided.creditNote})
	if err != nil {
		return nil, fmt.Errorf("read sales invoice lines: %w", err)
	}
	currency, err := finance.CurrencyOf(currencyCode)
	if err != nil {
		return nil, err
	}
	estimate, err := estimatedPPh23Left(ctx, tx, fin, invoiceLines, currency, nil)
	if err != nil {
		return nil, err
	}
	rounding := decimal.New(int64(len(invoiceLines)), -int32(currency.MinorUnit)) //nolint:gosec // ISO 4217 minor units are 0-4.
	if decimal.Min(figures.Withheld, estimate).Sub(figures.WithheldLeft).LessThanOrEqual(rounding) {
		return nil, nil
	}
	numbers, err := q.ListCorrectingCreditNoteNumbersOfSalesInvoice(ctx, store.ListCorrectingCreditNoteNumbersOfSalesInvoiceParams{
		SalesInvoiceID: invoiceID, ExcludedCreditNoteID: voided.creditNote,
	})
	if err != nil {
		return nil, fmt.Errorf("list the credit notes that corrected PPh 23 on sales invoice %s: %w", invoiceID, err)
	}
	return numbers, nil
}

// blockingCorrectionViolation refuses a Void on account of the Credit Notes numbers, saying why their Koreksi PPh 23
// stands in its way.
func blockingCorrectionViolation(numbers []string, why string) finance.PostingViolation {
	return finance.PostingViolation{
		Code: finance.PostingWithholdingCertificateCorrected, Field: "withholding_certificates",
		Message: "Koreksi PPh 23 Nota Kredit " + strings.Join(numbers, ", ") + " " + why + "; void Nota Kredit itu lebih dulu",
	}
}

// estimatedPPh23Left is the Estimated PPh 23 of what stays of invoiceLines once cancelledNow, by invoice line, is
// cancelled too, under the Tax Codes as tx holds them.
func estimatedPPh23Left(ctx context.Context, tx pgx.Tx, fin finance.Service, invoiceLines []store.ListInvoiceLinesToCancelRow, currency finance.Currency, cancelledNow map[uuid.UUID]decimal.Decimal) (decimal.Decimal, error) {
	var taxCodeIDs []uuid.UUID
	for _, l := range invoiceLines {
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
	}
	taxCodes, err := fin.LockTaxCodeRefs(ctx, tx, taxCodeIDs)
	if err != nil {
		return decimal.Zero, fmt.Errorf("resolve tax codes: %w", err)
	}
	remaining := make([]pph23Line, 0, len(invoiceLines))
	for _, il := range invoiceLines {
		// A line cancelled beyond its value is refused apart (CREDIT_NOTE_LINE_EXCEEDED); here it just leaves nothing.
		line := pph23Line{Amount: il.Amount, Cancelled: decimal.Min(il.Cancelled.Add(cancelledNow[il.ID]), il.Amount)}
		if il.TaxCodeID != nil {
			if taxCode, ok := taxCodes[*il.TaxCodeID]; ok {
				line.Rule = &taxCode.TaxRule
			}
		}
		remaining = append(remaining, line)
	}
	return estimatedPPh23Of(remaining, currency), nil
}
