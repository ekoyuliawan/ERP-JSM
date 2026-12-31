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

const customerCodeKey = "sls_customers_code_key"

func (s *service) Customers(ctx context.Context, filter CustomerFilter, page core.Page) (CustomerPage, error) {
	if err := core.CheckSort(filter.Sort, core.CodeAndName); err != nil {
		return CustomerPage{}, err
	}
	items, total, err := s.customerListing().Read(ctx, s.pool, filter.IsActive, filter.Search, filter.Sort, page)
	return CustomerPage{Items: items, Total: total}, err
}

func (s *service) customerListing() core.Listing[*store.Queries, store.ListCustomersRow, store.GetCustomerRow, Customer] {
	return core.Listing[*store.Queries, store.ListCustomersRow, store.GetCustomerRow, Customer]{
		What:    "customers",
		Queries: s.q.WithTx,
		List: func(ctx context.Context, q *store.Queries, p core.ListParams) ([]store.ListCustomersRow, error) {
			return q.ListCustomers(ctx, store.ListCustomersParams(p))
		},
		Count: func(ctx context.Context, q *store.Queries, f core.ListFilter) (int64, error) {
			return q.CountCustomers(ctx, store.CountCustomersParams(f))
		},
		AsRow:   func(row store.ListCustomersRow) store.GetCustomerRow { return store.GetCustomerRow(row) },
		ToItems: s.toCustomers,
	}
}

// Customer reads one Customer, ErrCustomerNotFound when there is none.
func (s *service) Customer(ctx context.Context, id uuid.UUID) (Customer, error) {
	row, err := s.q.GetCustomer(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Customer{}, ErrCustomerNotFound
	}
	if err != nil {
		return Customer{}, fmt.Errorf("read customer: %w", err)
	}
	return s.toCustomer(ctx, row)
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
		if err := finance.RequireActivePaymentTerm(ctx, s.finance, tx, fields.PaymentTermID); err != nil {
			return err
		}
		now := s.now()
		id, err := q.InsertCustomer(ctx, store.InsertCustomerParams{
			Code:           in.Code,
			Name:           fields.Name,
			Npwp:           core.OptionalText(fields.NPWP),
			Nitku:          core.OptionalText(fields.NITKU),
			BillingAddress: fields.BillingAddress,
			PaymentTermID:  fields.PaymentTermID,
			WithholdsPph23: fields.WithholdsPPh23,
			VatCollector:   string(fields.VATCollector),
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
			if err := finance.RequireActivePaymentTerm(ctx, s.finance, tx, fields.PaymentTermID); err != nil {
				return err
			}
		}
		rows, err := q.UpdateCustomer(ctx, store.UpdateCustomerParams{
			ID:             id,
			Name:           fields.Name,
			Npwp:           core.OptionalText(fields.NPWP),
			Nitku:          core.OptionalText(fields.NITKU),
			BillingAddress: fields.BillingAddress,
			PaymentTermID:  fields.PaymentTermID,
			WithholdsPph23: fields.WithholdsPPh23,
			VatCollector:   string(fields.VATCollector),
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
		VATCollector:   in.VATCollector,
	}
	if out.VATCollector == "" {
		out.VATCollector = VATCollectorNone
	}
	var fields []core.FieldError
	if out.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "name", out.Name, core.MaxShortText)
	fields = core.AppendTaxIdentity(fields, out.NPWP, out.NITKU, "Pelanggan")
	if out.BillingAddress == "" {
		fields = append(fields, core.FieldError{Field: "billing_address", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "billing_address", out.BillingAddress, core.MaxLongText)
	if out.PaymentTermID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "payment_term_id", Message: "wajib diisi"})
	}
	if !out.VATCollector.valid() {
		fields = append(fields, core.FieldError{Field: "vat_collector", Message: "harus Bukan pemungut, Instansi pemerintah, atau BUMN atau pemungut lain"})
	}
	return out, fields
}

func (s *service) CustomerFormOptions(ctx context.Context) (CustomerFormOptions, error) {
	terms, err := s.finance.ActivePaymentTerms(ctx)
	if err != nil {
		return CustomerFormOptions{}, fmt.Errorf("list active payment terms: %w", err)
	}
	return CustomerFormOptions{PaymentTerms: terms}, nil
}

func (s *service) toCustomer(ctx context.Context, row store.GetCustomerRow) (Customer, error) {
	customers, err := s.toCustomers(ctx, []store.GetCustomerRow{row})
	if err != nil {
		return Customer{}, err
	}
	return customers[0], nil
}

// toCustomers resolves who made and last changed each Customer through core, in one call.
func (s *service) toCustomers(ctx context.Context, rows []store.GetCustomerRow) ([]Customer, error) {
	ids := make([]uuid.UUID, 0, 2*len(rows))
	termIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.CreatedByUserID, row.UpdatedByUserID)
		termIDs = append(termIDs, row.PaymentTermID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve customer editors: %w", err)
	}
	terms, err := finance.HeldPaymentTerms(ctx, s.finance, termIDs)
	if err != nil {
		return nil, err
	}
	customers := make([]Customer, 0, len(rows))
	for _, row := range rows {
		maker, ok := refs[row.CreatedByUserID]
		if !ok {
			return nil, fmt.Errorf("customer %s: maker %s is not a User", row.ID, row.CreatedByUserID)
		}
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
			VATCollector:   VATCollector(row.VatCollector),
			IsActive:       row.IsActive,
			Version:        row.Version,
			CreatedAt:      row.CreatedAt,
			CreatedBy:      maker,
			UpdatedAt:      row.UpdatedAt,
			UpdatedBy:      by,
		})
	}
	return customers, nil
}
