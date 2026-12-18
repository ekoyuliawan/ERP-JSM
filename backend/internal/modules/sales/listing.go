package sales

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// The filter and page of a master list query. Every list query's sqlc params have these
// fields, so each converts from them.
type (
	listFilter struct {
		IsActive *bool
		Search   *string
	}
	listParams struct {
		IsActive   *bool
		Search     *string
		PageOffset int64
		PageSize   int32
	}
)

// listing reads one page of a master list: its rows as the list query returns them, the count
// of everything the filter matches, and how to turn the rows into the records it returns.
type listing[ListRow, Row, Item any] struct {
	// what names the list in errors, e.g. "customers".
	what    string
	list    func(ctx context.Context, q *store.Queries, p listParams) ([]ListRow, error)
	count   func(ctx context.Context, q *store.Queries, f listFilter) (int64, error)
	asRow   func(ListRow) Row
	toItems func(ctx context.Context, rows []Row) ([]Item, error)
}

// read takes the page and its total from a single snapshot, so the two agree. A blank search
// matches everything.
func (l listing[ListRow, Row, Item]) read(
	ctx context.Context, s *service, isActive *bool, text string, page core.Page,
) ([]Item, int64, error) {
	filter := listFilter{IsActive: isActive, Search: db.SearchPattern(text)}
	var listed []ListRow
	var total int64
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		params := listParams{
			IsActive:   filter.IsActive,
			Search:     filter.Search,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		}
		if listed, err = l.list(ctx, q, params); err != nil {
			return fmt.Errorf("list %s: %w", l.what, err)
		}
		if total, err = l.count(ctx, q, filter); err != nil {
			return fmt.Errorf("count %s: %w", l.what, err)
		}
		return nil
	})
	if err != nil {
		return nil, 0, fmt.Errorf("read %s page: %w", l.what, err)
	}
	rows := make([]Row, len(listed))
	for i, row := range listed {
		rows[i] = l.asRow(row)
	}
	items, err := l.toItems(ctx, rows)
	if err != nil {
		return nil, 0, err
	}
	return items, total, nil
}
