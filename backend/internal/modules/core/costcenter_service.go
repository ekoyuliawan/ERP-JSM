package core

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const costCenterCodeKey = "core_cost_centers_code_key"

func (s *service) CostCenters(ctx context.Context, filter CostCenterFilter, page Page) (CostCenterPage, error) {
	if err := CheckSort(filter.Sort, CodeAndName); err != nil {
		return CostCenterPage{}, err
	}
	var result CostCenterPage
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListCostCenters(ctx, store.ListCostCentersParams{
			IsActive:   filter.IsActive,
			Sort:       filter.Sort,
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
	fields = AppendTooLong(fields, "name", in.Name, MaxShortText)
	if len(fields) > 0 {
		return CostCenter{}, &ValidationError{Fields: fields}
	}
	var created CostCenter
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		now := s.now()
		id, err := q.InsertCostCenter(ctx, store.InsertCostCenterParams{Code: in.Code, Name: in.Name, Now: now, By: by})
		if db.IsUniqueViolation(err, costCenterCodeKey) {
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
	fields = AppendTooLong(fields, "name", change.Name, MaxShortText)
	fields = append(fields, VersionViolations(change.Version)...)
	if len(fields) > 0 {
		return CostCenter{}, &ValidationError{Fields: fields}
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
		if !IsCurrentVersion(change.Version, current) {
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
	return costCenterRefs(ctx, s.q, ids)
}

func (s *service) CostCenterRefsIn(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error) {
	return costCenterRefs(ctx, s.q.WithTx(tx), ids)
}

func costCenterRefs(ctx context.Context, q *store.Queries, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error) {
	refs := map[uuid.UUID]CostCenterRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := q.ListCostCenterRefs(ctx, ids)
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

func toCostCenter(row store.GetCostCenterRow) CostCenter {
	return CostCenter{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		IsActive:  row.IsActive,
		Version:   row.Version,
		UpdatedAt: row.UpdatedAt,
		UpdatedBy: UserRef{ID: row.UpdatedByID, Email: row.UpdatedByEmail, Name: row.UpdatedByName},
	}
}
