package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type service struct {
	pool *pgxpool.Pool
	q    *store.Queries
	core core.Service
	now  func() time.Time
	// pending counts every kind of document awaiting posting: Manual Journals first, then
	// those of the other modules.
	pending []PendingDocumentCounter
}

// New returns the finance Service. finance reaches core data, such as who changed a record,
// only through coreService. now is injected so recorded timestamps can be tested. counters
// are the other modules' PendingDocumentCounter, asked before a Fiscal Period closes.
func New(pool *pgxpool.Pool, coreService core.Service, now func() time.Time, counters ...PendingDocumentCounter) Service {
	q := store.New(pool)
	return &service{
		pool: pool, q: q, core: coreService, now: now,
		pending: append([]PendingDocumentCounter{manualJournalCounter{q: q}}, counters...),
	}
}

// manualJournalCounter counts the Manual Journals awaiting posting the same way another
// module's counter does.
type manualJournalCounter struct {
	q *store.Queries
}

func (c manualJournalCounter) CountPending(ctx context.Context, tx pgx.Tx, from, to time.Time) (PendingDocuments, error) {
	n, err := c.q.WithTx(tx).CountPendingManualJournals(ctx, store.CountPendingManualJournalsParams{FromDate: from, ToDate: to})
	if err != nil {
		return PendingDocuments{}, fmt.Errorf("count manual journals awaiting posting: %w", err)
	}
	return PendingDocuments{DocumentType: JournalSourceManualJournal, Count: n}, nil
}
