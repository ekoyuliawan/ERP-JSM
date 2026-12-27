package procurement

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// taxInvoiceNumberKey is the unique index that gives a Faktur Pajak to one purchasing document
// that is not VOIDED.
const taxInvoiceNumberKey = "prc_ap_bills_tax_invoice_number_key"

const (
	taxInvoiceTaken      = "sudah dicatat pada dokumen Pembelian lain"
	taxInvoiceWithoutPPN = "tagihan tanpa PPN tidak punya Faktur Pajak"
)

func (s *service) RecordAPBillTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (APBill, error) {
	in = in.Trimmed()
	if fields := in.Violations(); len(fields) > 0 {
		return APBill{}, &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockAPBill(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrAPBillNotFound
		}
		if err != nil {
			return fmt.Errorf("lock ap bill: %w", err)
		}
		if finance.DocumentStatus(locked.Status) != finance.DocumentPosted {
			return invalidField("status", "hanya Tagihan Vendor yang Diposting yang dapat dicatat Faktur Pajaknya")
		}
		if !locked.TotalPpn.IsPositive() {
			return invalidField("number", taxInvoiceWithoutPPN)
		}
		_, err = q.RecordAPBillTaxInvoice(ctx, store.RecordAPBillTaxInvoiceParams{
			Number: in.Number, Date: in.Date, Now: s.now(), By: by, ID: id,
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return invalidField("number", taxInvoiceTaken)
		}
		if err != nil {
			return fmt.Errorf("record tax invoice: %w", err)
		}
		return nil
	})
	if err != nil {
		return APBill{}, fmt.Errorf("record tax invoice of ap bill: %w", err)
	}
	return s.APBill(ctx, id)
}

// draftTaxInvoiceViolations trims the Faktur Pajak of draft and names what keeps the draft from
// holding it. Whether the bill bears PPN is judged only when the rest of it is sound, as the PPN of
// a draft with a mistake in its lines says nothing.
func draftTaxInvoiceViolations(draft *APBillDraft, totalPPN decimal.Decimal, sound bool) []core.FieldError {
	draft.TaxInvoice = draft.TaxInvoice.Trimmed()
	if draft.TaxInvoice == (finance.TaxInvoiceInput{}) {
		return nil
	}
	fields := draft.TaxInvoice.Violations()
	for i := range fields {
		fields[i].Field = "tax_invoice_" + fields[i].Field
	}
	if sound && !totalPPN.IsPositive() {
		fields = append(fields, core.FieldError{Field: "tax_invoice_number", Message: taxInvoiceWithoutPPN})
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

func invalidField(field, message string) error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: field, Message: message}}}
}
