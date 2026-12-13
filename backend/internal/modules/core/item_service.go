package core

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

// likeEscaper keeps what a User searches for literal: % and _ are not wildcards to them.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func (s *service) Items(ctx context.Context, filter ItemFilter, page Page) (ItemPage, error) {
	var search *string
	if trimmed := strings.TrimSpace(filter.Search); trimmed != "" {
		escaped := likeEscaper.Replace(trimmed)
		search = &escaped
	}
	var result ItemPage
	// One snapshot for both queries, so the total always describes the listed items.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListItems(ctx, store.ListItemsParams{
			IsActive:   filter.IsActive,
			Search:     search,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list items: %w", err)
		}
		total, err := q.CountItems(ctx, store.CountItemsParams{IsActive: filter.IsActive, Search: search})
		if err != nil {
			return fmt.Errorf("count items: %w", err)
		}
		result.Total = total
		result.Items = make([]Item, 0, len(rows))
		for _, row := range rows {
			result.Items = append(result.Items, toItem(store.GetItemRow(row)))
		}
		return nil
	})
	if err != nil {
		return ItemPage{}, fmt.Errorf("read item page: %w", err)
	}
	return result, nil
}

func (s *service) Item(ctx context.Context, id uuid.UUID) (Item, error) {
	row, err := s.q.GetItem(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Item{}, ErrItemNotFound
	}
	if err != nil {
		return Item{}, fmt.Errorf("read item: %w", err)
	}
	return toItem(row), nil
}

func (s *service) CreateItem(ctx context.Context, tx pgx.Tx, by uuid.UUID, in NewItem) (uuid.UUID, error) {
	in.Code, in.Name, in.Unit = strings.TrimSpace(in.Code), strings.TrimSpace(in.Name), strings.TrimSpace(in.Unit)
	var fields []FieldError
	if in.Code == "" {
		fields = append(fields, FieldError{Field: "code", Message: "wajib diisi"})
	}
	fields = append(fields, itemFieldErrors(in.Name, in.Unit)...)
	if in.Type != ItemTypeService {
		fields = append(fields, FieldError{Field: "item_type", Message: "hanya Jasa yang dapat dibuat saat ini"})
	}
	if len(fields) > 0 {
		return uuid.Nil, &ValidationError{Fields: fields}
	}
	now := s.now()
	ids, err := s.q.WithTx(tx).InsertItem(ctx, store.InsertItemParams{
		Code: in.Code, Name: in.Name, ItemType: string(in.Type), Unit: in.Unit, Now: now, By: by,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("insert item: %w", err)
	}
	if len(ids) == 0 {
		return uuid.Nil, &ValidationError{Fields: []FieldError{{Field: "code", Message: "sudah dipakai Barang/Jasa lain"}}}
	}
	return ids[0], nil
}

func (s *service) UpdateItem(ctx context.Context, tx pgx.Tx, by uuid.UUID, id uuid.UUID, change ItemChange) error {
	change.Name, change.Unit = strings.TrimSpace(change.Name), strings.TrimSpace(change.Unit)
	fields := itemFieldErrors(change.Name, change.Unit)
	// Versions start at 1, so 0 means the client did not send the version it edited.
	if change.Version < 1 {
		fields = append(fields, FieldError{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"})
	}
	if len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if change.Version > math.MaxInt32 {
		return ErrVersionConflict
	}
	q := s.q.WithTx(tx)
	current, err := q.LockItem(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrItemNotFound
	}
	if err != nil {
		return fmt.Errorf("lock item: %w", err)
	}
	if current != int32(change.Version) {
		return ErrVersionConflict
	}
	rows, err := q.UpdateItem(ctx, store.UpdateItemParams{
		ID: id, Name: change.Name, Unit: change.Unit, IsActive: change.IsActive, Now: s.now(), By: by, Version: current,
	})
	if err != nil {
		return fmt.Errorf("update item: %w", err)
	}
	if rows == 0 {
		return ErrVersionConflict
	}
	return nil
}

func itemFieldErrors(name, unit string) []FieldError {
	var fields []FieldError
	if name == "" {
		fields = append(fields, FieldError{Field: "name", Message: "wajib diisi"})
	}
	if unit == "" {
		fields = append(fields, FieldError{Field: "unit", Message: "wajib diisi"})
	}
	return fields
}

func (s *service) ItemRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]ItemRef, error) {
	refs := map[uuid.UUID]ItemRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.ListItemRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve items: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toItemRef(row)
	}
	return refs, nil
}

func (s *service) LockItemRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]ItemRef, error) {
	refs := map[uuid.UUID]ItemRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.WithTx(tx).LockItemRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock items: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toItemRef(store.ListItemRefsRow(row))
	}
	return refs, nil
}

func toItemRef(row store.ListItemRefsRow) ItemRef {
	return ItemRef{ID: row.ID, Code: row.Code, Name: row.Name, Type: ItemType(row.ItemType), Unit: row.Unit, IsActive: row.IsActive}
}

func toItem(row store.GetItemRow) Item {
	return Item{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		Type:      ItemType(row.ItemType),
		Unit:      row.Unit,
		IsActive:  row.IsActive,
		Version:   row.Version,
		UpdatedAt: row.UpdatedAt,
		UpdatedBy: UserRef{ID: row.UpdatedByID, Email: row.UpdatedByEmail},
	}
}
