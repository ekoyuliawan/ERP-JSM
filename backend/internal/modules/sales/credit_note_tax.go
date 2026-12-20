package sales

import (
	"fmt"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// taxNoteGaps names what a Credit Note over an invoice still lacks before it may post, so that its PPN
// reduction matches the buyer's cancellation note in Coretax (GLOSSARY: Credit Note): the invoice's Faktur
// Pajak, the number and date of that note, and a Credit Note dated as the note. An invoice without PPN
// needs none of them. Submit does not ask for these, as the buyer's note may come after it.
//
// The violations are listed in the order the form shows them, and each is on the field that mends it.
func taxNoteGaps(invoicePPN decimal.Decimal, taxInvoiceNumber, buyerNoteNumber *string, buyerNoteDate *time.Time, documentDate time.Time) []finance.PostingViolation {
	if !invoicePPN.IsPositive() {
		return nil
	}
	gap := func(field, message string) finance.PostingViolation {
		return finance.PostingViolation{Code: finance.PostingCreditNoteTaxIncomplete, Field: field, Message: message}
	}
	var gaps []finance.PostingViolation
	if taxInvoiceNumber == nil {
		gaps = append(gaps, gap("sales_invoice_id", "Faktur Pajak faktur ini belum dicatat; catat dulu di halaman Faktur Penjualan"))
	}
	switch {
	case buyerNoteNumber == nil || buyerNoteDate == nil:
		gaps = append(gaps, gap("buyer_note_number", "nomor dan tanggal nota pembatalan dari pembeli belum diisi"))
	case !buyerNoteDate.Equal(documentDate):
		gaps = append(gaps, gap("document_date", fmt.Sprintf("tanggal Nota Kredit harus sama dengan tanggal nota pembatalan pembeli, yaitu %s", buyerNoteDate.Format(time.DateOnly))))
	}
	return gaps
}
