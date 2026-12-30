package sales

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// taxInvoiceNumberKey is the unique constraint that gives a Faktur Pajak to one Faktur Penjualan or
// Uang Muka Pelanggan only.
const taxInvoiceNumberKey = "sls_sales_invoices_tax_invoice_number_key"

// The transaction codes of a Faktur Pajak whose PPN a VAT Collector pays to the state.
const (
	governmentCode     = "02"
	otherCollectorCode = "03"
)

func (s invoiceDocuments) RecordTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (SalesInvoice, error) {
	in = in.Trimmed()
	if fields := in.Violations(); len(fields) > 0 {
		return SalesInvoice{}, &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockSalesInvoice(ctx, store.LockSalesInvoiceParams{ID: id, Kind: s.doc.kind()})
		if errors.Is(err, pgx.ErrNoRows) {
			return s.doc.notFound
		}
		if err != nil {
			return fmt.Errorf("lock sales invoice: %w", err)
		}
		if finance.DocumentStatus(locked.Status) != finance.DocumentPosted {
			return core.InvalidField("status", "hanya "+s.doc.label+" yang Diposting yang dapat dicatat Faktur Pajaknya")
		}
		if err := checkTaxInvoiceReplaceable(ctx, q, id, locked.TaxInvoiceNumber, in.Number); err != nil {
			return err
		}
		if locked.TaxInvoiceNumber == nil || *locked.TaxInvoiceNumber != in.Number {
			if message := transactionCodeViolation(s.doc.label, in.Number, VATCollector(locked.VatCollector), locked.PpnCollectedByCustomer); message != "" {
				return core.InvalidField("number", message)
			}
		}
		in, fields := in.Against(locked.TaxInvoiceNumber, locked.TaxInvoiceFirstDate)
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		_, err = q.RecordTaxInvoice(ctx, store.RecordTaxInvoiceParams{
			Number: in.Number, Date: in.Date, FirstDate: in.FirstDate, Now: s.now(), By: by, ID: id, Kind: s.doc.kind(),
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return core.InvalidField("number", "sudah dicatat pada Faktur Penjualan atau Uang Muka Pelanggan lain")
		}
		if err != nil {
			return fmt.Errorf("record tax invoice: %w", err)
		}
		return nil
	})
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("record tax invoice: %w", err)
	}
	return s.Get(ctx, id)
}

// checkTaxInvoiceReplaceable refuses a number other than the one recorded while a POSTED Credit Note
// refers to the invoice's Faktur Pajak (spec #154), naming the Credit Notes; the same number may be
// recorded again to correct its date. The invoice is locked, which a Credit Note posting waits for.
func checkTaxInvoiceReplaceable(ctx context.Context, q *store.Queries, id uuid.UUID, recorded *string, number string) error {
	if recorded == nil || *recorded == number {
		return nil
	}
	creditNotes, err := q.ListPostedCreditNoteNumbersOfSalesInvoice(ctx, id)
	if err != nil {
		return fmt.Errorf("read the credit notes of sales invoice %s: %w", id, err)
	}
	if len(creditNotes) == 0 {
		return nil
	}
	return core.InvalidField("number", "tidak dapat diganti karena Nota Kredit "+strings.Join(creditNotes, ", ")+" merujuk Faktur Pajak faktur ini")
}

// transactionCodeViolation says what is wrong with the transaction code of number, its first two
// digits, empty when nothing is: 02 and 03 say the PPN is collected by a government institution or by
// a BUMN or other collector, and override every other code (PER-11/PJ/2025). The invoice's PPN journal
// already follows collected, so a document that has it wrong is voided, not given another code.
func transactionCodeViolation(label, number string, collector VATCollector, collected bool) string {
	code := number[:2]
	remedy := ". Bila PPN-nya dipungut pihak lain, Void " + label + " ini lalu buat ulang"
	switch {
	case !collected:
		if code == governmentCode || code == otherCollectorCode {
			return "tidak boleh diawali 02 atau 03 karena PPN " + label + " ini dipungut JSM" + remedy
		}
	case collector == VATCollectorGovernment:
		if code != governmentCode {
			return "harus diawali " + governmentCode + " karena PPN " + label + " ini dipungut instansi pemerintah" + remedy
		}
	case code != otherCollectorCode:
		return "harus diawali " + otherCollectorCode + " karena PPN " + label + " ini dipungut BUMN atau pemungut lain" + remedy
	}
	return ""
}
