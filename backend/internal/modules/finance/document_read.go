package finance

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// documentReader is how a Source Document of finance reads its header and lines.
type documentReader[H, L, D any] struct {
	// kind names the document in errors, as in "cash disbursement".
	kind     string
	notFound error
	header   func(q *store.Queries) (H, error)
	lines    func(q *store.Queries) ([]L, error)
	// build makes the document of what was read, inside tx, the snapshot it was read in, so its
	// Document Trail and references are of the same save.
	build func(tx pgx.Tx, header H, lines []L) (D, error)
}

// readDocumentOf reads one document in one snapshot, so its header, its lines and its Document
// Trail are of the same save.
func readDocumentOf[H, L, D any](ctx context.Context, s *service, r documentReader[H, L, D]) (D, error) {
	var document D
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		header, err := r.header(q)
		if errors.Is(err, pgx.ErrNoRows) {
			return r.notFound
		}
		if err != nil {
			return fmt.Errorf("read %s: %w", r.kind, err)
		}
		lines, err := r.lines(q)
		if err != nil {
			return fmt.Errorf("read %s lines: %w", r.kind, err)
		}
		document, err = r.build(tx, header, lines)
		return err
	})
	if err != nil {
		var none D
		return none, fmt.Errorf("read %s: %w", r.kind, err)
	}
	return document, nil
}
