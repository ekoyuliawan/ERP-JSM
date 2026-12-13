package sales

import (
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

const (
	uniqueViolation    = "23505"
	customerCodeKey    = "sls_customers_code_key"
	maxPaymentTermDays = 365
)

var (
	npwpPattern  = regexp.MustCompile(`^[0-9]{16}$`)
	nitkuPattern = regexp.MustCompile(`^[0-9]{22}$`)
	// likeEscaper keeps what a User searches for literal: % and _ are not wildcards to them.
	likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
)

func (s *service) Customers(ctx context.Context, filter CustomerFilter, page core.Page) (CustomerPage, error) {
	var search *string
	if trimmed := strings.TrimSpace(filter.Search); trimmed != "" {
		escaped := likeEscaper.Replace(trimmed)
		search = &escaped
	}
	var rows []store.GetCustomerRow
	var total int64
	// One snapshot for both queries, so the total always describes the listed items.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		listed, err := q.ListCustomers(ctx, store.ListCustomersParams{
			IsActive:   filter.IsActive,
			Search:     search,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list customers: %w", err)
		}
		for _, row := range listed {
			rows = append(rows, store.GetCustomerRow(row))
		}
		total, err = q.CountCustomers(ctx, store.CountCustomersParams{IsActive: filter.IsActive, Search: search})
		if err != nil {
			return fmt.Errorf("count customers: %w", err)
		}
		return nil
	})
	if err != nil {
		return CustomerPage{}, fmt.Errorf("read customer page: %w", err)
	}
	items, err := s.toCustomers(ctx, rows)
	if err != nil {
		return CustomerPage{}, err
	}
	return CustomerPage{Items: items, Total: total}, nil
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
		now := s.now()
		id, err := q.InsertCustomer(ctx, store.InsertCustomerParams{
			Code:            in.Code,
			Name:            fields.Name,
			Npwp:            optional(fields.NPWP),
			Nitku:           optional(fields.NITKU),
			BillingAddress:  fields.BillingAddress,
			PaymentTermDays: int32(fields.PaymentTermDays), //nolint:gosec // cleanCustomerFields bounds it to 0..365.
			Now:             now,
			By:              by,
		})
		if isDuplicateCustomerCode(err) {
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
	// Versions start at 1, so 0 means the client did not send the version it edited.
	if change.Version < 1 {
		violations = append(violations, core.FieldError{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"})
	}
	if len(violations) > 0 {
		return Customer{}, &core.ValidationError{Fields: violations}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if change.Version > math.MaxInt32 {
		return Customer{}, ErrVersionConflict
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
		if current != int32(change.Version) {
			return ErrVersionConflict
		}
		rows, err := q.UpdateCustomer(ctx, store.UpdateCustomerParams{
			ID:              id,
			Name:            fields.Name,
			Npwp:            optional(fields.NPWP),
			Nitku:           optional(fields.NITKU),
			BillingAddress:  fields.BillingAddress,
			PaymentTermDays: int32(fields.PaymentTermDays), //nolint:gosec // cleanCustomerFields bounds it to 0..365.
			IsActive:        change.IsActive,
			Now:             s.now(),
			By:              by,
			Version:         current,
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
		Name:            strings.TrimSpace(in.Name),
		NPWP:            strings.TrimSpace(in.NPWP),
		NITKU:           strings.TrimSpace(in.NITKU),
		BillingAddress:  strings.TrimSpace(in.BillingAddress),
		PaymentTermDays: in.PaymentTermDays,
	}
	var fields []core.FieldError
	if out.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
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
	if out.PaymentTermDays < 0 || out.PaymentTermDays > maxPaymentTermDays {
		fields = append(fields, core.FieldError{Field: "payment_term_days", Message: "harus 0 sampai 365 hari"})
	}
	return out, fields
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func isDuplicateCustomerCode(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolation && pgErr.ConstraintName == customerCodeKey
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
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve customer editors: %w", err)
	}
	customers := make([]Customer, 0, len(rows))
	for _, row := range rows {
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("customer %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		customers = append(customers, Customer{
			ID:              row.ID,
			Code:            row.Code,
			Name:            row.Name,
			NPWP:            row.Npwp,
			NITKU:           row.Nitku,
			BillingAddress:  row.BillingAddress,
			PaymentTermDays: row.PaymentTermDays,
			IsActive:        row.IsActive,
			Version:         row.Version,
			UpdatedAt:       row.UpdatedAt,
			UpdatedBy:       by,
		})
	}
	return customers, nil
}
