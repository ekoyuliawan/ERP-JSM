package core

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

const costCenterCodeKey = "core_cost_centers_code_key"

func (s *service) CostCenters(ctx context.Context, filter CostCenterFilter, page Page) (CostCenterPage, error) {
	var result CostCenterPage
	// One snapshot for both queries, so the total always describes the listed items.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListCostCenters(ctx, store.ListCostCentersParams{
			IsActive:   filter.IsActive,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list cost centers: %w", err)
		}
		total, err := q.CountCostCenters(ctx, filter.IsActive)
		if err != nil {
			return fmt.Errorf("count cost centers: %w", err)
		}
		result.Total = total
		result.Items = make([]CostCenter, 0, len(rows))
		for _, row := range rows {
			result.Items = append(result.Items, toCostCenter(store.GetCostCenterRow(row)))
		}
		return nil
	})
	if err != nil {
		return CostCenterPage{}, fmt.Errorf("read cost center page: %w", err)
	}
	return result, nil
}

func (s *service) CreateCostCenter(ctx context.Context, by uuid.UUID, in NewCostCenter) (CostCenter, error) {
	in.Code, in.Name = strings.TrimSpace(in.Code), strings.TrimSpace(in.Name)
	var fields []FieldError
	if in.Code == "" {
		fields = append(fields, FieldError{Field: "code", Message: "wajib diisi"})
	}
	if in.Name == "" {
		fields = append(fields, FieldError{Field: "name", Message: "wajib diisi"})
	}
	if len(fields) > 0 {
		return CostCenter{}, &ValidationError{Fields: fields}
	}
	var created CostCenter
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		now := s.now()
		id, err := q.InsertCostCenter(ctx, store.InsertCostCenterParams{Code: in.Code, Name: in.Name, Now: now, By: by})
		if isDuplicateCostCenterCode(err) {
			return &ValidationError{Fields: []FieldError{{Field: "code", Message: "sudah dipakai Pusat Biaya lain"}}}
		}
		if err != nil {
			return fmt.Errorf("insert cost center: %w", err)
		}
		row, err := q.GetCostCenter(ctx, id)
		if err != nil {
			return fmt.Errorf("read cost center: %w", err)
		}
		created = toCostCenter(row)
		return nil
	})
	if err != nil {
		return CostCenter{}, fmt.Errorf("create cost center: %w", err)
	}
	return created, nil
}

func (s *service) UpdateCostCenter(ctx context.Context, by uuid.UUID, id uuid.UUID, change CostCenterChange) (CostCenter, error) {
	change.Name = strings.TrimSpace(change.Name)
	var fields []FieldError
	if change.Name == "" {
		fields = append(fields, FieldError{Field: "name", Message: "wajib diisi"})
	}
	// Versions start at 1, so 0 means the client did not send the version it edited.
	if change.Version < 1 {
		fields = append(fields, FieldError{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"})
	}
	if len(fields) > 0 {
		return CostCenter{}, &ValidationError{Fields: fields}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if change.Version > math.MaxInt32 {
		return CostCenter{}, ErrVersionConflict
	}
	var updated CostCenter
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockCostCenter(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrCostCenterNotFound
		}
		if err != nil {
			return fmt.Errorf("lock cost center: %w", err)
		}
		if current != int32(change.Version) {
			return ErrVersionConflict
		}
		rows, err := q.UpdateCostCenter(ctx, store.UpdateCostCenterParams{
			ID:       id,
			Name:     change.Name,
			IsActive: change.IsActive,
			Now:      s.now(),
			By:       by,
			Version:  current,
		})
		if err != nil {
			return fmt.Errorf("update cost center: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		row, err := q.GetCostCenter(ctx, id)
		if err != nil {
			return fmt.Errorf("read cost center: %w", err)
		}
		updated = toCostCenter(row)
		return nil
	})
	if err != nil {
		return CostCenter{}, fmt.Errorf("save cost center: %w", err)
	}
	return updated, nil
}

func (s *service) CostCenterRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error) {
	refs := map[uuid.UUID]CostCenterRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.ListCostCenterRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve cost centers: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = CostCenterRef(row)
	}
	return refs, nil
}

func (s *service) LockCostCenterRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error) {
	refs := map[uuid.UUID]CostCenterRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.WithTx(tx).LockCostCenterRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock cost centers: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = CostCenterRef(row)
	}
	return refs, nil
}

func (s *service) ActiveCostCenters(ctx context.Context) ([]CostCenterRef, error) {
	rows, err := s.q.ListActiveCostCenterRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list active cost centers: %w", err)
	}
	refs := make([]CostCenterRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, CostCenterRef(row))
	}
	return refs, nil
}

func (s *service) AllCostCenters(ctx context.Context) ([]CostCenterRef, error) {
	rows, err := s.q.ListAllCostCenterRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list cost centers: %w", err)
	}
	refs := make([]CostCenterRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, CostCenterRef(row))
	}
	return refs, nil
}

func isDuplicateCostCenterCode(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolation && pgErr.ConstraintName == costCenterCodeKey
}

func toCostCenter(row store.GetCostCenterRow) CostCenter {
	return CostCenter{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		IsActive:  row.IsActive,
		Version:   row.Version,
		UpdatedAt: row.UpdatedAt,
		UpdatedBy: UserRef{ID: row.UpdatedByID, Email: row.UpdatedByEmail},
	}
}
