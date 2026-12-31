package core

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// The filter, order and page of a master list query. Every list query's sqlc params have these
// fields, so each converts from them.
type (
	ListFilter struct {
		IsActive *bool
		Search   *string
	}
	ListParams struct {
		IsActive   *bool
		Search     *string
		Sort       string
		PageOffset int64
		PageSize   int32
	}
)

// Listing reads one page of a master list from a module's queries Q: its rows as the list query
// returns them, the count of everything the filter matches, and how to turn the rows into the
// records it returns.
type Listing[Q, ListRow, Row, Item any] struct {
	// What names the list in errors, e.g. "customers".
	What string
	// Queries are the module's queries inside the snapshot.
	Queries func(tx pgx.Tx) Q
	List    func(ctx context.Context, q Q, p ListParams) ([]ListRow, error)
	Count   func(ctx context.Context, q Q, f ListFilter) (int64, error)
	AsRow   func(ListRow) Row
	ToItems func(ctx context.Context, rows []Row) ([]Item, error)
}

// Read takes the page and its total from a single snapshot, so the two agree. A blank search
// matches everything, and an empty sort is the list's own order.
func (l Listing[Q, ListRow, Row, Item]) Read(
	ctx context.Context, pool *pgxpool.Pool, isActive *bool, text, sort string, page Page,
) ([]Item, int64, error) {
	filter := ListFilter{IsActive: isActive, Search: db.SearchPattern(text)}
	listed, total, err := db.ReadPage(ctx, pool,
		func(tx pgx.Tx) ([]ListRow, error) {
			return l.List(ctx, l.Queries(tx), ListParams{
				IsActive:   filter.IsActive,
				Search:     filter.Search,
				Sort:       sort,
				PageOffset: page.Offset(),
				PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
		},
		func(tx pgx.Tx) (int64, error) {
			return l.Count(ctx, l.Queries(tx), filter)
		})
	if err != nil {
		return nil, 0, fmt.Errorf("read %s page: %w", l.What, err)
	}
	rows := make([]Row, len(listed))
	for i, row := range listed {
		rows[i] = l.AsRow(row)
	}
	items, err := l.ToItems(ctx, rows)
	if err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

// The keys a master list sorts by.
var (
	CodeAndName = []string{"code", "name"}
	NameOnly    = []string{"name"}
)

// CheckSort rejects a sort that is not one of keys, ascending, or with "-" before it, descending;
// an empty sort is the list's own order.
func CheckSort(sort string, keys []string) error {
	if sort == "" || slices.Contains(keys, strings.TrimPrefix(sort, "-")) {
		return nil
	}
	message := "harus " + strings.Join(keys, ", ") + `, boleh diawali "-"`
	return &ValidationError{Fields: []FieldError{{Field: "sort", Message: message}}}
}

// OptionalText is what a nullable text column holds for s: nothing when it is blank.
func OptionalText(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
