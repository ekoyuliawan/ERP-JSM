package finance

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

const (
	taxCodeCodeKey = "fin_tax_codes_code_key"
	// taxRatePlaces is the scale rates are stored at, NUMERIC(20,6).
	taxRatePlaces = 6
)

// ErrTaxCodeNotFound is returned when no Tax Code has the given id.
var ErrTaxCodeNotFound = errors.New("kode pajak tidak ditemukan")

// TaxRule is the arithmetic of a Tax Code: the DPP Nilai Lain fraction and the PPN rate.
type TaxRule struct {
	DPPNumerator   int32
	DPPDenominator int32
	PPNRate        decimal.Decimal
}

// LineTax is the DPP and PPN of one transaction line, each rounded once to the currency's
// minor unit.
type LineTax struct {
	DPP decimal.Decimal
	PPN decimal.Decimal
}

// Apply works out the DPP Nilai Lain and PPN of a line worth amount, in a currency with
// minorUnit decimal places. The fraction multiplies before it divides, and each result is
// rounded half-up once, so DPP 11/12 is exact before rounding (ADR 0011), as in Coretax.
func (r TaxRule) Apply(amount decimal.Decimal, minorUnit int32) LineTax {
	dpp := amount.Mul(decimal.NewFromInt32(r.DPPNumerator)).DivRound(decimal.NewFromInt32(r.DPPDenominator), minorUnit)
	return LineTax{DPP: dpp, PPN: dpp.Mul(r.PPNRate).Round(minorUnit)}
}

// TaxCode is a rule for the tax of a transaction line (GLOSSARY: Tax Code). Its ratio and
// rates never change once created; only its name and status do.
type TaxCode struct {
	ID   uuid.UUID
	Code string
	Name string
	TaxRule
	// PPh23Rate is kept for the PPh 23 a Customer withholds when paying (ADR 0004).
	PPh23Rate decimal.Decimal
	IsActive  bool
	Version   int32
	UpdatedAt time.Time
	UpdatedBy core.UserRef
}

// TaxCodeRef identifies a Tax Code where another record names it, with the rule to apply.
type TaxCodeRef struct {
	ID   uuid.UUID
	Code string
	Name string
	TaxRule
	PPh23Rate decimal.Decimal
	// IsActive is whether a new line may still choose this Tax Code.
	IsActive bool
}

type TaxCodeFilter struct {
	// IsActive, when set, keeps only Tax Codes with that status.
	IsActive *bool
}

// Total counts every match of the filter, not just this page.
type TaxCodePage struct {
	Items []TaxCode
	Total int64
}

type NewTaxCode struct {
	Code           string
	Name           string
	DPPNumerator   int
	DPPDenominator int
	PPNRate        decimal.Decimal
	PPh23Rate      decimal.Decimal
}

// TaxCodeChange replaces what may change on a Tax Code: its name and status.
type TaxCodeChange struct {
	Name     string
	IsActive bool
	Version  int
}

func (s *service) TaxCodes(ctx context.Context, filter TaxCodeFilter, page core.Page) (TaxCodePage, error) {
	var rows []store.GetTaxCodeRow
	var total int64
	// One snapshot for both queries, so the total always describes the listed items.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		listed, err := q.ListTaxCodes(ctx, store.ListTaxCodesParams{
			IsActive:   filter.IsActive,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list tax codes: %w", err)
		}
		for _, row := range listed {
			rows = append(rows, store.GetTaxCodeRow(row))
		}
		total, err = q.CountTaxCodes(ctx, filter.IsActive)
		if err != nil {
			return fmt.Errorf("count tax codes: %w", err)
		}
		return nil
	})
	if err != nil {
		return TaxCodePage{}, fmt.Errorf("read tax code page: %w", err)
	}
	items, err := s.toTaxCodes(ctx, rows)
	if err != nil {
		return TaxCodePage{}, err
	}
	return TaxCodePage{Items: items, Total: total}, nil
}

func (s *service) CreateTaxCode(ctx context.Context, by uuid.UUID, in NewTaxCode) (TaxCode, error) {
	in.Code, in.Name = strings.TrimSpace(in.Code), strings.TrimSpace(in.Name)
	if fields := newTaxCodeViolations(in); len(fields) > 0 {
		return TaxCode{}, &core.ValidationError{Fields: fields}
	}
	var row store.GetTaxCodeRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		now := s.now()
		id, err := q.InsertTaxCode(ctx, store.InsertTaxCodeParams{
			Code:           in.Code,
			Name:           in.Name,
			DppNumerator:   int32(in.DPPNumerator),   //nolint:gosec // newTaxCodeViolations bounds it to int32.
			DppDenominator: int32(in.DPPDenominator), //nolint:gosec // newTaxCodeViolations bounds it to int32.
			PpnRate:        in.PPNRate.String(),
			Pph23Rate:      in.PPh23Rate.String(),
			Now:            now,
			By:             by,
		})
		if isDuplicateTaxCode(err) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "code", Message: "sudah dipakai Kode Pajak lain"}}}
		}
		if err != nil {
			return fmt.Errorf("insert tax code: %w", err)
		}
		row, err = q.GetTaxCode(ctx, id)
		if err != nil {
			return fmt.Errorf("read tax code: %w", err)
		}
		return nil
	})
	if err != nil {
		return TaxCode{}, fmt.Errorf("create tax code: %w", err)
	}
	return s.toTaxCode(ctx, row)
}

func (s *service) UpdateTaxCode(ctx context.Context, by uuid.UUID, id uuid.UUID, change TaxCodeChange) (TaxCode, error) {
	change.Name = strings.TrimSpace(change.Name)
	var fields []core.FieldError
	if change.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	// Versions start at 1, so 0 means the client did not send the version it edited.
	if change.Version < 1 {
		fields = append(fields, core.FieldError{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"})
	}
	if len(fields) > 0 {
		return TaxCode{}, &core.ValidationError{Fields: fields}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if change.Version > math.MaxInt32 {
		return TaxCode{}, ErrVersionConflict
	}
	var row store.GetTaxCodeRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockTaxCode(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrTaxCodeNotFound
		}
		if err != nil {
			return fmt.Errorf("lock tax code: %w", err)
		}
		if current != int32(change.Version) {
			return ErrVersionConflict
		}
		rows, err := q.UpdateTaxCode(ctx, store.UpdateTaxCodeParams{
			ID: id, Name: change.Name, IsActive: change.IsActive, Now: s.now(), By: by, Version: current,
		})
		if err != nil {
			return fmt.Errorf("update tax code: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		row, err = q.GetTaxCode(ctx, id)
		if err != nil {
			return fmt.Errorf("read tax code: %w", err)
		}
		return nil
	})
	if err != nil {
		return TaxCode{}, fmt.Errorf("save tax code: %w", err)
	}
	return s.toTaxCode(ctx, row)
}

func (s *service) TaxCodeRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]TaxCodeRef, error) {
	refs := map[uuid.UUID]TaxCodeRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.ListTaxCodeRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	return taxCodeRefsOf(rows, refs)
}

func (s *service) LockTaxCodeRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]TaxCodeRef, error) {
	refs := map[uuid.UUID]TaxCodeRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.WithTx(tx).LockTaxCodeRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock tax codes: %w", err)
	}
	listed := make([]store.ListTaxCodeRefsRow, 0, len(rows))
	for _, row := range rows {
		listed = append(listed, store.ListTaxCodeRefsRow(row))
	}
	return taxCodeRefsOf(listed, refs)
}

func (s *service) ActiveTaxCodes(ctx context.Context) ([]TaxCodeRef, error) {
	rows, err := s.q.ListActiveTaxCodeRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list active tax codes: %w", err)
	}
	refs := make([]TaxCodeRef, 0, len(rows))
	for _, row := range rows {
		ref, err := toTaxCodeRef(store.ListTaxCodeRefsRow(row))
		if err != nil {
			return nil, err
		}
		refs = append(refs, ref)
	}
	return refs, nil
}

func newTaxCodeViolations(in NewTaxCode) []core.FieldError {
	var fields []core.FieldError
	if in.Code == "" {
		fields = append(fields, core.FieldError{Field: "code", Message: "wajib diisi"})
	}
	if in.Name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	if in.DPPNumerator < 1 || in.DPPNumerator > math.MaxInt32 {
		fields = append(fields, core.FieldError{Field: "dpp_numerator", Message: "harus bilangan bulat 1 atau lebih"})
	}
	if in.DPPDenominator < 1 || in.DPPDenominator > math.MaxInt32 {
		fields = append(fields, core.FieldError{Field: "dpp_denominator", Message: "harus bilangan bulat 1 atau lebih"})
	} else if in.DPPNumerator >= 1 && in.DPPDenominator < in.DPPNumerator {
		// DPP Nilai Lain is a part of the line amount, never more than all of it.
		fields = append(fields, core.FieldError{Field: "dpp_denominator", Message: "tidak boleh lebih kecil dari pembilang"})
	}
	for _, rate := range []struct {
		field string
		value decimal.Decimal
	}{{"ppn_rate", in.PPNRate}, {"pph23_rate", in.PPh23Rate}} {
		if msg := rateViolation(rate.value); msg != "" {
			fields = append(fields, core.FieldError{Field: rate.field, Message: msg})
		}
	}
	return fields
}

// rateViolation explains why rate is not a storable tax rate, or is "" when it is.
func rateViolation(rate decimal.Decimal) string {
	if rate.IsNegative() || rate.GreaterThanOrEqual(decimal.NewFromInt(1)) {
		return "harus 0 atau lebih dan kurang dari 1 (misal 0.12 untuk 12%)"
	}
	if !rate.Equal(rate.Round(taxRatePlaces)) {
		return "maksimal 6 angka di belakang koma"
	}
	return ""
}

func isDuplicateTaxCode(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolation && pgErr.ConstraintName == taxCodeCodeKey
}

func taxCodeRefsOf(rows []store.ListTaxCodeRefsRow, refs map[uuid.UUID]TaxCodeRef) (map[uuid.UUID]TaxCodeRef, error) {
	for _, row := range rows {
		ref, err := toTaxCodeRef(row)
		if err != nil {
			return nil, err
		}
		refs[row.ID] = ref
	}
	return refs, nil
}

func toTaxCodeRef(row store.ListTaxCodeRefsRow) (TaxCodeRef, error) {
	ppn, pph23, err := parseRates(row.ID, row.PpnRate, row.Pph23Rate)
	if err != nil {
		return TaxCodeRef{}, err
	}
	return TaxCodeRef{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		TaxRule:   TaxRule{DPPNumerator: row.DppNumerator, DPPDenominator: row.DppDenominator, PPNRate: ppn},
		PPh23Rate: pph23,
		IsActive:  row.IsActive,
	}, nil
}

func parseRates(id uuid.UUID, ppnText, pph23Text string) (ppn, pph23 decimal.Decimal, err error) {
	ppn, err = decimal.NewFromString(ppnText)
	if err != nil {
		return decimal.Decimal{}, decimal.Decimal{}, fmt.Errorf("tax code %s: ppn_rate %q: %w", id, ppnText, err)
	}
	pph23, err = decimal.NewFromString(pph23Text)
	if err != nil {
		return decimal.Decimal{}, decimal.Decimal{}, fmt.Errorf("tax code %s: pph23_rate %q: %w", id, pph23Text, err)
	}
	return ppn, pph23, nil
}

func (s *service) toTaxCode(ctx context.Context, row store.GetTaxCodeRow) (TaxCode, error) {
	codes, err := s.toTaxCodes(ctx, []store.GetTaxCodeRow{row})
	if err != nil {
		return TaxCode{}, err
	}
	return codes[0], nil
}

// toTaxCodes resolves who last changed each Tax Code through core, in one call.
func (s *service) toTaxCodes(ctx context.Context, rows []store.GetTaxCodeRow) ([]TaxCode, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve tax code editors: %w", err)
	}
	codes := make([]TaxCode, 0, len(rows))
	for _, row := range rows {
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("tax code %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		ppn, pph23, err := parseRates(row.ID, row.PpnRate, row.Pph23Rate)
		if err != nil {
			return nil, err
		}
		codes = append(codes, TaxCode{
			ID:        row.ID,
			Code:      row.Code,
			Name:      row.Name,
			TaxRule:   TaxRule{DPPNumerator: row.DppNumerator, DPPDenominator: row.DppDenominator, PPNRate: ppn},
			PPh23Rate: pph23,
			IsActive:  row.IsActive,
			Version:   row.Version,
			UpdatedAt: row.UpdatedAt,
			UpdatedBy: by,
		})
	}
	return codes, nil
}
