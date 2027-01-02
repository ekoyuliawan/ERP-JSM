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
// its Void leaves enough PPh 23 withheld on the invoice and on the Uang Muka Pelanggan it deducts. A Koreksi PPh 23 is fixed at Posting from what was withheld and
// what stayed of the invoice then, and voiding a payment or an older Credit Note moves both under it: what is withheld
// and not corrected may then not fall below the smaller of all that is withheld and the Estimated PPh 23 of what stays,
// both without voided. A shortfall of up to one rupiah (one minor unit in another currency) a line of the invoice is only
// the rounding of parts cancelled apart. One Void is let through though it leaves too little: that of a payment that drew the Kredit
// Pelanggan of the only Credit Note that corrected PPh 23 on the invoice (voidedBeforeItsCreditNote). The caller holds the invoice
// locked.
func creditNotesBlockingVoid(ctx context.Context, tx pgx.Tx, q *store.Queries, fin finance.Service, invoiceID uuid.UUID, currencyCode string, voided voidedDocument) ([]string, error) {
	figures, err := q.PPh23WithheldLeftOfSalesInvoice(ctx, store.PPh23WithheldLeftOfSalesInvoiceParams{
		SalesInvoiceID: invoiceID, ExcludedPaymentID: voided.payment, ExcludedCreditNoteID: voided.creditNote,
	})
	if err != nil {
		return nil, fmt.Errorf("read the PPh 23 withheld on sales invoice %s: %w", invoiceID, err)
	}
	deposits, err := depositPPh23Of(ctx, tx, q, fin, []uuid.UUID{invoiceID}, voided.creditNote)
	if err != nil {
		return nil, err
	}
	deposit := deposits[invoiceID]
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
	withheld, withheldLeft := figures.Withheld.Add(deposit.withheld), figures.WithheldLeft.Add(deposit.withheld.Sub(deposit.corrected))
	rounding := decimal.New(int64(len(invoiceLines)), -currency.TaxDecimals())
	if decimal.Min(withheld, estimate).Sub(withheldLeft).LessThanOrEqual(rounding) {
		return nil, nil
	}
	notes, err := q.ListCorrectingCreditNotesOfSalesInvoice(ctx, store.ListCorrectingCreditNotesOfSalesInvoiceParams{
		SalesInvoiceID: invoiceID, ExcludedCreditNoteID: voided.creditNote, DrawingPaymentID: voided.payment,
	})
	if err != nil {
		return nil, fmt.Errorf("list the credit notes that corrected PPh 23 on sales invoice %s: %w", invoiceID, err)
	}
	voidedFirst, err := voidedBeforeItsCreditNote(ctx, tx, fin, notes)
	if err != nil || voidedFirst {
		return nil, err
	}
	numbers := make([]string, len(notes))
	for i, n := range notes {
		numbers[i] = n.Number
	}
	return numbers, nil
}

// depositPPh23 is the PPh 23 withheld on the Uang Muka Pelanggan a Sales Invoice deducts: what of it belongs to the
// invoice (withheld) and what its Credit Notes corrected already, which a Void check reads; and what a new Credit Note
// may still take off the Bukti Potong, in all and by deposit (left, leftBy).
type depositPPh23 struct {
	withheld, corrected, left decimal.Decimal
	leftBy                    map[uuid.UUID]decimal.Decimal
}

// depositPPh23Of reads depositPPh23 of each of the invoiceIDs that deducts a deposit carrying PPh 23. Of one deposit no
// more belongs to an invoice than the Estimated PPh 23 it took of it, nor than was withheld on it: a deposit is deducted
// by several invoices, and what was not withheld is not corrected. A new Credit Note may take no more than its Bukti
// Potong still hold, which the Credit Notes of the other invoices may have taken from; a Void check leaves those out,
// so that they never refuse a Void over this invoice. excludedCreditNoteID, the one whose Void is checked, corrected
// nothing.
func depositPPh23Of(
	ctx context.Context, tx pgx.Tx, q *store.Queries, fin finance.Service, invoiceIDs []uuid.UUID, excludedCreditNoteID uuid.UUID,
) (map[uuid.UUID]depositPPh23, error) {
	lines, err := q.ListDepositPPh23OfSalesInvoices(ctx, invoiceIDs)
	if err != nil {
		return nil, fmt.Errorf("read the PPh 23 the invoices took of their deposits: %w", err)
	}
	if len(lines) == 0 {
		return nil, nil
	}
	notes, err := q.ListPostedCreditNoteIDsOfSalesInvoices(ctx, invoiceIDs)
	if err != nil {
		return nil, fmt.Errorf("list the credit notes of the invoices: %w", err)
	}
	depositIDs := make([]uuid.UUID, len(lines))
	for i, l := range lines {
		depositIDs[i] = l.CustomerDepositID
	}
	withholdings, err := fin.DepositWithholdings(ctx, tx, depositIDs)
	if err != nil {
		return nil, fmt.Errorf("read the PPh 23 withheld on the deposits: %w", err)
	}
	out := map[uuid.UUID]depositPPh23{}
	for _, l := range lines {
		held := withholdings[l.CustomerDepositID]
		withheld, corrected := held.Left, decimal.Zero
		for _, taken := range held.Taken {
			withheld = withheld.Add(taken)
		}
		for _, n := range notes {
			if n.SalesInvoiceID == l.SalesInvoiceID && n.ID != excludedCreditNoteID {
				corrected = corrected.Add(held.Taken[n.ID])
			}
		}
		left := decimal.Max(decimal.Min(l.Pph23Amount.Sub(corrected), held.Left), decimal.Zero)
		sale := out[l.SalesInvoiceID]
		if sale.leftBy == nil {
			sale.leftBy = map[uuid.UUID]decimal.Decimal{}
		}
		sale.withheld = sale.withheld.Add(decimal.Min(l.Pph23Amount, withheld))
		sale.corrected, sale.left = sale.corrected.Add(corrected), sale.left.Add(left)
		sale.leftBy[l.CustomerDepositID] = left
		out[l.SalesInvoiceID] = sale
	}
	return out, nil
}

// lockWithholdingOfSale locks the Bukti Potong of the Sales Invoice invoiceID and of the Uang Muka Pelanggan it
// deducts, all at once: one deposit is deducted by several invoices, whose Credit Notes their own invoice lock does not
// keep apart.
func lockWithholdingOfSale(ctx context.Context, tx pgx.Tx, q *store.Queries, fin finance.Service, invoiceID uuid.UUID) error {
	lines, err := q.ListDepositPPh23OfSalesInvoices(ctx, []uuid.UUID{invoiceID})
	if err != nil {
		return fmt.Errorf("read the deposits of sales invoice %s: %w", invoiceID, err)
	}
	depositIDs := make([]uuid.UUID, len(lines))
	for i, l := range lines {
		depositIDs[i] = l.CustomerDepositID
	}
	return fin.LockWithholdingCertificatesOfSale(ctx, tx, invoiceID, depositIDs)
}

// voidedBeforeItsCreditNote says whether the payment being voided goes first, as any consumer of a Customer Credit
// does, so the Credit Note it drew from can be voided next: notes are the ones that corrected PPh 23 on the invoice. It
// must be the only one, or with the payment gone two could each refuse its Void on account of the other; and its
// corrected Bukti Potong must not be recorded yet, or it could not be voided while that stands.
func voidedBeforeItsCreditNote(ctx context.Context, tx pgx.Tx, fin finance.Service, notes []store.ListCorrectingCreditNotesOfSalesInvoiceRow) (bool, error) {
	if len(notes) != 1 || !notes[0].CreditDrawn {
		return false, nil
	}
	recorded, err := fin.CorrectedWithholdingNumbers(ctx, tx, notes[0].ID)
	if err != nil {
		return false, err
	}
	return len(recorded) == 0, nil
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
