package procurement

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// taxInvoiceNumberKey is the unique index that gives a Faktur Pajak to one purchasing document
// that is not VOIDED.
const taxInvoiceNumberKey = "prc_ap_bills_tax_invoice_number_key"

const taxInvoiceTaken = "sudah dicatat pada dokumen Pembelian lain"

func (s billDocuments) RecordTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (APBill, error) {
	in = in.Trimmed()
	if fields := in.Violations(); len(fields) > 0 {
		return APBill{}, &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockAPBill(ctx, store.LockAPBillParams{ID: id, Kind: string(s.doc.source)})
		if errors.Is(err, pgx.ErrNoRows) {
			return s.doc.notFound
		}
		if err != nil {
			return fmt.Errorf("lock ap bill: %w", err)
		}
		if finance.DocumentStatus(locked.Status) != finance.DocumentPosted {
			return core.InvalidField("status", "hanya "+s.doc.label+" yang Diposting yang dapat dicatat Faktur Pajaknya")
		}
		in, fields := in.Against(locked.TaxInvoiceNumber, locked.TaxInvoiceFirstDate)
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		_, err = q.RecordAPBillTaxInvoice(ctx, store.RecordAPBillTaxInvoiceParams{
			Number: in.Number, Date: in.Date, FirstDate: in.FirstDate, Now: s.now(), By: by, ID: id, Kind: string(s.doc.source),
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return core.InvalidField("number", taxInvoiceTaken)
		}
		if err != nil {
			return fmt.Errorf("record tax invoice: %w", err)
		}
		return nil
	})
	if err != nil {
		return APBill{}, fmt.Errorf("record tax invoice of %s: %w", s.doc.source, err)
	}
	return s.Get(ctx, id)
}

// draftTaxInvoiceViolations trims the Faktur Pajak of draft, settles its first date against what the
// saved draft holds, nil for a new one, and names what keeps the draft from holding it. A draft may
// hold none.
func draftTaxInvoiceViolations(draft *APBillDraft, number *string, firstDate *time.Time) []core.FieldError {
	draft.TaxInvoice = draft.TaxInvoice.Trimmed()
	if draft.TaxInvoice == (finance.TaxInvoiceInput{}) {
		return nil
	}
	fields := draft.TaxInvoice.Violations()
	if len(fields) == 0 {
		draft.TaxInvoice, fields = draft.TaxInvoice.Against(number, firstDate)
	}
	for i := range fields {
		fields[i].Field = "tax_invoice_" + fields[i].Field
	}
	return fields
}

// optionalDate is the column of a date that may be left out.
func optionalDate(date time.Time) *time.Time {
	if date.IsZero() {
		return nil
	}
	return &date
}
