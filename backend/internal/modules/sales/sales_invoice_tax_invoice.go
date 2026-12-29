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
