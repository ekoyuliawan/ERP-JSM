package sales

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// taxInvoiceNumberKey is the unique constraint that gives a Faktur Pajak to one invoice only.
const taxInvoiceNumberKey = "sls_sales_invoices_tax_invoice_number_key"

// taxInvoiceNumberFormat is the Kode dan Nomor Seri Faktur Pajak of Coretax: 2 digits transaction
// code, 2 digits status code and the 13 digits serial number DJP gives, with no separator
// (PER-11/PJ/2025 Pasal 37 ayat (1), pajak.go.id).
var taxInvoiceNumberFormat = regexp.MustCompile(`^[0-9]{17}$`)

// TaxInvoice is the Faktur Pajak (GLOSSARY: Faktur Pajak) Coretax issued for a Sales Invoice, as
// recorded on it. It is a tax note: it never changes the invoice's Document Status, version or
// journal.
type TaxInvoice struct {
	Number     string
	Date       time.Time
	RecordedAt time.Time
	RecordedBy core.UserRef
}

// TaxInvoiceInput is the number and date a User copies from Coretax.
type TaxInvoiceInput struct {
	Number string
	Date   time.Time
}

func (s *service) RecordTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in TaxInvoiceInput) (SalesInvoice, error) {
	in.Number = strings.TrimSpace(in.Number)
	if fields := taxInvoiceViolations(in); len(fields) > 0 {
		return SalesInvoice{}, &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockSalesInvoice(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSalesInvoiceNotFound
		}
		if err != nil {
			return fmt.Errorf("lock sales invoice: %w", err)
		}
		if finance.DocumentStatus(locked.Status) != finance.DocumentPosted {
			return invalidField("status", "hanya Faktur Penjualan yang Diposting yang dapat dicatat Faktur Pajaknya")
		}
		pinned, err := taxInvoicePinned(ctx, q, id)
		if err != nil {
			return err
		}
		if pinned {
			return invalidField("number", "tidak dapat diganti karena Nota Kredit Diposting merujuk faktur ini")
		}
		_, err = q.RecordTaxInvoice(ctx, store.RecordTaxInvoiceParams{
			Number: in.Number, Date: in.Date, Now: s.now(), By: by, ID: id,
		})
		if db.IsUniqueViolation(err, taxInvoiceNumberKey) {
			return invalidField("number", "sudah dicatat pada faktur penjualan lain")
		}
		if err != nil {
			return fmt.Errorf("record tax invoice: %w", err)
		}
		return nil
	})
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("record tax invoice: %w", err)
	}
	return s.SalesInvoice(ctx, id)
}

// taxInvoicePinned says whether a POSTED Credit Note refers to the invoice's Faktur Pajak, which
// then may no longer be replaced (spec #154). Credit Notes do not exist yet, so none does; the
// query that finds them goes here when they do (#160).
func taxInvoicePinned(_ context.Context, _ *store.Queries, _ uuid.UUID) (bool, error) {
	return false, nil
}

func taxInvoiceViolations(in TaxInvoiceInput) []core.FieldError {
	var fields []core.FieldError
	switch {
	case in.Number == "":
		fields = append(fields, core.FieldError{Field: "number", Message: "wajib diisi"})
	case !taxInvoiceNumberFormat.MatchString(in.Number):
		fields = append(fields, core.FieldError{Field: "number", Message: "harus 17 digit angka"})
	}
	if in.Date.IsZero() {
		fields = append(fields, core.FieldError{Field: "date", Message: "wajib diisi"})
	}
	return fields
}

func invalidField(field, message string) error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: field, Message: message}}}
}

// taxInvoiceOf is the Faktur Pajak recorded on the invoice, or nil when none is.
func (s *service) taxInvoiceOf(ctx context.Context, row store.GetSalesInvoiceRow) (*TaxInvoice, error) {
	if row.TaxInvoiceNumber == nil {
		return nil, nil
	}
	users, err := s.core.UserRefs(ctx, []uuid.UUID{*row.TaxInvoiceRecordedByUserID})
	if err != nil {
		return nil, fmt.Errorf("resolve tax invoice recorder: %w", err)
	}
	return &TaxInvoice{
		Number: *row.TaxInvoiceNumber, Date: *row.TaxInvoiceDate,
		RecordedAt: *row.TaxInvoiceRecordedAt, RecordedBy: users[*row.TaxInvoiceRecordedByUserID],
	}, nil
}
