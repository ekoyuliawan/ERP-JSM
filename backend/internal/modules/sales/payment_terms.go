package sales

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const (
	paymentTermNameKey = "sls_payment_terms_name_key"
	maxPaymentTermDays = 365
)

var ErrPaymentTermNotFound = core.NotFound("termin pembayaran tidak ditemukan")

var hundred = decimal.NewFromInt(100)

// EarlyPaymentDiscount is the discount of a Payment Term: Percent off when paid within Days of the
// invoice date (GLOSSARY: Payment Term, e.g. 2/10 n/30).
type EarlyPaymentDiscount struct {
	Percent decimal.Decimal
	Days    int32
}

// PaymentTermRef is a Payment Term where another record names it, with the rule it stands for.
type PaymentTermRef struct {
	ID      uuid.UUID
	Name    string
	NetDays int32
	// Discount is nil for a plain Net N.
	Discount *EarlyPaymentDiscount
}

// PaymentTerm is a Payment Term master (GLOSSARY: Payment Term). It is never deleted, only
// deactivated, and its numbers do not change once a Customer refers to it.
type PaymentTerm struct {
	PaymentTermRef
	IsActive  bool
	Version   int32
	UpdatedAt time.Time
	UpdatedBy core.UserRef
}

type PaymentTermFilter struct {
	// IsActive, when set, keeps only terms with that status.
	IsActive *bool
	// Search, when not blank, keeps terms whose name contains it.
	Search string
}

// PaymentTermPage is one page of Payment Terms; Total counts every match of the filter, not just
// this page.
type PaymentTermPage struct {
	Items []PaymentTerm
	Total int64
}

// PaymentTermFields is what a User fills in for a Payment Term, on create and on every change.
// DiscountPercent and DiscountDays are both set or both nil.
type PaymentTermFields struct {
	Name            string
	NetDays         int
	DiscountPercent *decimal.Decimal
	DiscountDays    *int
}

type NewPaymentTerm struct {
	PaymentTermFields
}

// PaymentTermChange replaces what may change on a Payment Term. Its numbers only while no
// Customer refers to it.
type PaymentTermChange struct {
	PaymentTermFields
	IsActive bool
	Version  int
}

func (s *service) PaymentTerms(ctx context.Context, filter PaymentTermFilter, page core.Page) (PaymentTermPage, error) {
	items, total, err := s.paymentTermListing().read(ctx, s, filter.IsActive, filter.Search, page)
	return PaymentTermPage{Items: items, Total: total}, err
}

func (s *service) paymentTermListing() listing[store.ListPaymentTermsRow, store.GetPaymentTermRow, PaymentTerm] {
	return listing[store.ListPaymentTermsRow, store.GetPaymentTermRow, PaymentTerm]{
		what: "payment terms",
		list: func(ctx context.Context, q *store.Queries, p listParams) ([]store.ListPaymentTermsRow, error) {
			return q.ListPaymentTerms(ctx, store.ListPaymentTermsParams(p))
		},
		count: func(ctx context.Context, q *store.Queries, f listFilter) (int64, error) {
			return q.CountPaymentTerms(ctx, store.CountPaymentTermsParams(f))
		},
		asRow:   func(row store.ListPaymentTermsRow) store.GetPaymentTermRow { return store.GetPaymentTermRow(row) },
		toItems: s.toPaymentTerms,
	}
}

func (s *service) CreatePaymentTerm(ctx context.Context, by uuid.UUID, in NewPaymentTerm) (PaymentTerm, error) {
	fields, violations := cleanPaymentTermFields(in.PaymentTermFields)
	if len(violations) > 0 {
		return PaymentTerm{}, &core.ValidationError{Fields: violations}
	}
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		id, err = s.q.WithTx(tx).InsertPaymentTerm(ctx, store.InsertPaymentTermParams{
			Name:            fields.Name,
			NetDays:         int32(fields.NetDays), //nolint:gosec // cleanPaymentTermFields bounds it to 0..365.
			DiscountPercent: discountPercentOf(fields),
			DiscountDays:    discountDaysOf(fields),
			Now:             s.now(),
			By:              by,
		})
		if db.IsUniqueViolation(err, paymentTermNameKey) {
			return nameTaken()
		}
		if err != nil {
			return fmt.Errorf("insert payment term: %w", err)
		}
		return nil
	})
	if err != nil {
		return PaymentTerm{}, fmt.Errorf("create payment term: %w", err)
	}
	return s.readPaymentTerm(ctx, id)
}

func (s *service) UpdatePaymentTerm(ctx context.Context, by uuid.UUID, id uuid.UUID, change PaymentTermChange) (PaymentTerm, error) {
	fields, violations := cleanPaymentTermFields(change.PaymentTermFields)
	violations = append(violations, core.VersionViolations(change.Version)...)
	if len(violations) > 0 {
		return PaymentTerm{}, &core.ValidationError{Fields: violations}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockPaymentTerm(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPaymentTermNotFound
		}
		if err != nil {
			return fmt.Errorf("lock payment term: %w", err)
		}
		if !core.IsCurrentVersion(change.Version, current.Version) {
			return ErrVersionConflict
		}
		if rulesDiffer(current, fields) {
			used, err := q.PaymentTermInUse(ctx, id)
			if err != nil {
				return fmt.Errorf("check payment term use: %w", err)
			}
			if used {
				return &core.ValidationError{Fields: changedRuleFields(current, fields)}
			}
		}
		rows, err := q.UpdatePaymentTerm(ctx, store.UpdatePaymentTermParams{
			ID:              id,
			Name:            fields.Name,
			NetDays:         int32(fields.NetDays), //nolint:gosec // cleanPaymentTermFields bounds it to 0..365.
			DiscountPercent: discountPercentOf(fields),
			DiscountDays:    discountDaysOf(fields),
			IsActive:        change.IsActive,
			Now:             s.now(),
			By:              by,
			Version:         current.Version,
		})
		if db.IsUniqueViolation(err, paymentTermNameKey) {
			return nameTaken()
		}
		if err != nil {
			return fmt.Errorf("update payment term: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return nil
	})
	if err != nil {
		return PaymentTerm{}, fmt.Errorf("save payment term: %w", err)
	}
	return s.readPaymentTerm(ctx, id)
}

func nameTaken() error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: "name", Message: "sudah dipakai Termin pembayaran lain"}}}
}

// cleanPaymentTermFields trims in and lists every rule it breaks.
func cleanPaymentTermFields(in PaymentTermFields) (PaymentTermFields, []core.FieldError) {
	out := in
	out.Name = strings.TrimSpace(in.Name)
	var fields []core.FieldError
	if out.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	} else {
		fields = core.AppendTooLong(fields, "name", out.Name, core.MaxShortText)
	}
	if out.NetDays < 0 || out.NetDays > maxPaymentTermDays {
		fields = append(fields, core.FieldError{Field: "net_days", Message: "harus 0 sampai 365 hari"})
	}
	if out.DiscountPercent == nil && out.DiscountDays == nil {
		return out, fields
	}
	if out.DiscountPercent == nil {
		return out, append(fields, core.FieldError{Field: "discount_percent", Message: "wajib diisi bersama batas hari diskon"})
	}
	if out.DiscountDays == nil {
		return out, append(fields, core.FieldError{Field: "discount_days", Message: "wajib diisi bersama persen diskon"})
	}
	if !out.DiscountPercent.IsPositive() || out.DiscountPercent.GreaterThanOrEqual(hundred) {
		fields = append(fields, core.FieldError{Field: "discount_percent", Message: "harus lebih dari 0 dan kurang dari 100"})
	}
	if *out.DiscountDays < 0 || *out.DiscountDays > out.NetDays {
		fields = append(fields, core.FieldError{Field: "discount_days", Message: "harus 0 sampai Net hari"})
	}
	return out, fields
}

func discountPercentOf(f PaymentTermFields) decimal.NullDecimal {
	if f.DiscountPercent == nil {
		return decimal.NullDecimal{}
	}
	return decimal.NullDecimal{Decimal: *f.DiscountPercent, Valid: true}
}

func discountDaysOf(f PaymentTermFields) pgtype.Int4 {
	if f.DiscountDays == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: int32(*f.DiscountDays), Valid: true} //nolint:gosec // cleanPaymentTermFields bounds it to 0..365.
}

// rulesDiffer says whether fields change the Net N or the discount that current has.
func rulesDiffer(current store.LockPaymentTermRow, fields PaymentTermFields) bool {
	return len(changedRuleFields(current, fields)) > 0
}

// changedRuleFields names each number of the rule that fields would change, as an error for a term
// that a Customer refers to.
func changedRuleFields(current store.LockPaymentTermRow, fields PaymentTermFields) []core.FieldError {
	const message = "tidak dapat diubah: sudah dipakai Pelanggan, buat Termin pembayaran baru"
	var changed []core.FieldError
	if int32(fields.NetDays) != current.NetDays { //nolint:gosec // cleanPaymentTermFields bounds it to 0..365.
		changed = append(changed, core.FieldError{Field: "net_days", Message: message})
	}
	if !sameDiscountPercent(current.DiscountPercent, fields.DiscountPercent) {
		changed = append(changed, core.FieldError{Field: "discount_percent", Message: message})
	}
	if discountDaysOf(fields) != current.DiscountDays {
		changed = append(changed, core.FieldError{Field: "discount_days", Message: message})
	}
	return changed
}

func sameDiscountPercent(current decimal.NullDecimal, percent *decimal.Decimal) bool {
	if !current.Valid || percent == nil {
		return !current.Valid && percent == nil
	}
	return current.Decimal.Equal(*percent)
}

func (s *service) readPaymentTerm(ctx context.Context, id uuid.UUID) (PaymentTerm, error) {
	row, err := s.q.GetPaymentTerm(ctx, id)
	if err != nil {
		return PaymentTerm{}, fmt.Errorf("read payment term: %w", err)
	}
	terms, err := s.toPaymentTerms(ctx, []store.GetPaymentTermRow{row})
	if err != nil {
		return PaymentTerm{}, err
	}
	return terms[0], nil
}

// toPaymentTerms resolves who last changed each term through core, in one call.
func (s *service) toPaymentTerms(ctx context.Context, rows []store.GetPaymentTermRow) ([]PaymentTerm, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve payment term editors: %w", err)
	}
	terms := make([]PaymentTerm, 0, len(rows))
	for _, row := range rows {
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("payment term %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		terms = append(terms, PaymentTerm{
			PaymentTermRef: newPaymentTermRef(row.ID, row.Name, row.NetDays, row.DiscountPercent, row.DiscountDays),
			IsActive:       row.IsActive,
			Version:        row.Version,
			UpdatedAt:      row.UpdatedAt,
			UpdatedBy:      by,
		})
	}
	return terms, nil
}

func newPaymentTermRef(id uuid.UUID, name string, netDays int32, percent decimal.NullDecimal, days pgtype.Int4) PaymentTermRef {
	return PaymentTermRef{ID: id, Name: name, NetDays: netDays, Discount: discountOf(percent, days)}
}

// discountOf is the discount stored as a percent and days, nil when there is none.
func discountOf(percent decimal.NullDecimal, days pgtype.Int4) *EarlyPaymentDiscount {
	if !percent.Valid || !days.Valid {
		return nil
	}
	return &EarlyPaymentDiscount{Percent: percent.Decimal, Days: days.Int32}
}
