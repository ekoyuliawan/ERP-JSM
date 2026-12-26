package sales

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const customerCodeKey = "sls_customers_code_key"

var (
	npwpPattern  = regexp.MustCompile(`^[0-9]{16}$`)
	nitkuPattern = regexp.MustCompile(`^[0-9]{22}$`)
)

func (s *service) Customers(ctx context.Context, filter CustomerFilter, page core.Page) (CustomerPage, error) {
	items, total, err := s.customerListing().read(ctx, s, filter.IsActive, filter.Search, page)
	return CustomerPage{Items: items, Total: total}, err
}

func (s *service) customerListing() listing[store.ListCustomersRow, store.GetCustomerRow, Customer] {
	return listing[store.ListCustomersRow, store.GetCustomerRow, Customer]{
		what: "customers",
		list: func(ctx context.Context, q *store.Queries, p listParams) ([]store.ListCustomersRow, error) {
			return q.ListCustomers(ctx, store.ListCustomersParams(p))
		},
		count: func(ctx context.Context, q *store.Queries, f listFilter) (int64, error) {
			return q.CountCustomers(ctx, store.CountCustomersParams(f))
		},
		asRow:   func(row store.ListCustomersRow) store.GetCustomerRow { return store.GetCustomerRow(row) },
		toItems: s.toCustomers,
	}
}

func (s *service) CreateCustomer(ctx context.Context, by uuid.UUID, in NewCustomer) (Customer, error) {
	in.Code = strings.TrimSpace(in.Code)
	fields, violations := cleanCustomerFields(in.CustomerFields)
	if in.Code == "" {
		violations = append([]core.FieldError{{Field: "code", Message: "wajib diisi"}}, violations...)
	}
	if len(violations) > 0 {
		return Customer{}, &core.ValidationError{Fields: violations}
	}
	var row store.GetCustomerRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := s.requireActivePaymentTerm(ctx, tx, fields.PaymentTermID); err != nil {
			return err
		}
		now := s.now()
		id, err := q.InsertCustomer(ctx, store.InsertCustomerParams{
			Code:           in.Code,
			Name:           fields.Name,
			Npwp:           optional(fields.NPWP),
			Nitku:          optional(fields.NITKU),
			BillingAddress: fields.BillingAddress,
			PaymentTermID:  fields.PaymentTermID,
			WithholdsPph23: fields.WithholdsPPh23,
			Now:            now,
			By:             by,
		})
		if db.IsUniqueViolation(err, customerCodeKey) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "code", Message: "sudah dipakai Pelanggan lain"}}}
		}
		if err != nil {
			return fmt.Errorf("insert customer: %w", err)
		}
		row, err = q.GetCustomer(ctx, id)
		if err != nil {
			return fmt.Errorf("read customer: %w", err)
		}
		return nil
	})
	if err != nil {
		return Customer{}, fmt.Errorf("create customer: %w", err)
	}
	return s.toCustomer(ctx, row)
}

func (s *service) UpdateCustomer(ctx context.Context, by uuid.UUID, id uuid.UUID, change CustomerChange) (Customer, error) {
	fields, violations := cleanCustomerFields(change.CustomerFields)
	violations = append(violations, core.VersionViolations(change.Version)...)
	if len(violations) > 0 {
		return Customer{}, &core.ValidationError{Fields: violations}
	}
	var row store.GetCustomerRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockCustomer(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrCustomerNotFound
		}
		if err != nil {
			return fmt.Errorf("lock customer: %w", err)
		}
		if !core.IsCurrentVersion(change.Version, current.Version) {
			return ErrVersionConflict
		}
		// A Customer may keep a term that has since been deactivated; it may only move to an active one.
		if fields.PaymentTermID != current.PaymentTermID {
			if err := s.requireActivePaymentTerm(ctx, tx, fields.PaymentTermID); err != nil {
				return err
			}
		}
		rows, err := q.UpdateCustomer(ctx, store.UpdateCustomerParams{
			ID:             id,
			Name:           fields.Name,
			Npwp:           optional(fields.NPWP),
			Nitku:          optional(fields.NITKU),
			BillingAddress: fields.BillingAddress,
			PaymentTermID:  fields.PaymentTermID,
			WithholdsPph23: fields.WithholdsPPh23,
			IsActive:       change.IsActive,
			Now:            s.now(),
			By:             by,
			Version:        current.Version,
		})
		if err != nil {
			return fmt.Errorf("update customer: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		row, err = q.GetCustomer(ctx, id)
		if err != nil {
			return fmt.Errorf("read customer: %w", err)
		}
		return nil
	})
	if err != nil {
		return Customer{}, fmt.Errorf("save customer: %w", err)
	}
	return s.toCustomer(ctx, row)
}

// cleanCustomerFields trims in and lists every rule it breaks.
func cleanCustomerFields(in CustomerFields) (CustomerFields, []core.FieldError) {
	out := CustomerFields{
		Name:           strings.TrimSpace(in.Name),
		NPWP:           strings.TrimSpace(in.NPWP),
		NITKU:          strings.TrimSpace(in.NITKU),
		BillingAddress: strings.TrimSpace(in.BillingAddress),
		PaymentTermID:  in.PaymentTermID,
		WithholdsPPh23: in.WithholdsPPh23,
	}
	var fields []core.FieldError
	if out.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "name", out.Name, core.MaxShortText)
	if out.NPWP != "" && !npwpPattern.MatchString(out.NPWP) {
		fields = append(fields, core.FieldError{Field: "npwp", Message: "harus 16 digit angka"})
	}
	switch {
	case out.NITKU == "":
	case !nitkuPattern.MatchString(out.NITKU):
		fields = append(fields, core.FieldError{Field: "nitku", Message: "harus 22 digit angka"})
	case out.NPWP == "":
		fields = append(fields, core.FieldError{Field: "nitku", Message: "hanya dapat diisi bila NPWP diisi"})
	case !strings.HasPrefix(out.NITKU, out.NPWP):
		// A NITKU is the taxpayer's NPWP followed by six digits for the place of business.
		fields = append(fields, core.FieldError{Field: "nitku", Message: "harus diawali NPWP Pelanggan ini"})
	}
	if out.BillingAddress == "" {
		fields = append(fields, core.FieldError{Field: "billing_address", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "billing_address", out.BillingAddress, core.MaxLongText)
	if out.PaymentTermID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "payment_term_id", Message: "wajib diisi"})
	}
	return out, fields
}

// requireActivePaymentTerm fails with a validation error on payment_term_id unless the term exists
// and is active, and keeps it so until tx ends.
func (s *service) requireActivePaymentTerm(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	refs, err := s.finance.LockPaymentTermRefs(ctx, tx, []uuid.UUID{id})
	if err != nil {
		return fmt.Errorf("lock payment term: %w", err)
	}
	term, found := refs[id]
	switch {
	case !found:
		return &core.ValidationError{Fields: []core.FieldError{{Field: "payment_term_id", Message: "harus Termin pembayaran yang terdaftar"}}}
	case !term.IsActive:
		return &core.ValidationError{Fields: []core.FieldError{{Field: "payment_term_id", Message: "harus Termin pembayaran yang aktif"}}}
	}
	return nil
}

func (s *service) CustomerFormOptions(ctx context.Context) (CustomerFormOptions, error) {
	terms, err := s.finance.ActivePaymentTerms(ctx)
	if err != nil {
		return CustomerFormOptions{}, fmt.Errorf("list active payment terms: %w", err)
	}
	return CustomerFormOptions{PaymentTerms: terms}, nil
}

// paymentTermsOf resolves the Payment Term of each of ids through finance, in one call.
func (s *service) paymentTermsOf(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]finance.PaymentTermRef, error) {
	terms, err := s.finance.PaymentTermRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve payment terms: %w", err)
	}
	for _, id := range ids {
		if _, ok := terms[id]; !ok {
			return nil, fmt.Errorf("payment term %s of a customer is not one finance holds", id)
		}
	}
	return terms, nil
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (s *service) toCustomer(ctx context.Context, row store.GetCustomerRow) (Customer, error) {
	customers, err := s.toCustomers(ctx, []store.GetCustomerRow{row})
	if err != nil {
		return Customer{}, err
	}
	return customers[0], nil
}

// toCustomers resolves who last changed each Customer through core, in one call.
func (s *service) toCustomers(ctx context.Context, rows []store.GetCustomerRow) ([]Customer, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	termIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
		termIDs = append(termIDs, row.PaymentTermID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve customer editors: %w", err)
	}
	terms, err := s.paymentTermsOf(ctx, termIDs)
	if err != nil {
		return nil, err
	}
	customers := make([]Customer, 0, len(rows))
	for _, row := range rows {
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("customer %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		customers = append(customers, Customer{
			ID:             row.ID,
			Code:           row.Code,
			Name:           row.Name,
			NPWP:           row.Npwp,
			NITKU:          row.Nitku,
			BillingAddress: row.BillingAddress,
			PaymentTerm:    terms[row.PaymentTermID],
			WithholdsPPh23: row.WithholdsPph23,
			IsActive:       row.IsActive,
			Version:        row.Version,
			UpdatedAt:      row.UpdatedAt,
			UpdatedBy:      by,
		})
	}
	return customers, nil
}
