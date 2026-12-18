package sales

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

type service struct {
	pool    *pgxpool.Pool
	q       *store.Queries
	core    core.Service
	finance finance.Service
	now     func() time.Time
}

// New returns the sales Service. sales reaches core data (Users, Items) and finance data
// (Accounts, Tax Codes, the Posting Engine) only through their Services. now is injected so
// recorded timestamps can be tested.
func New(pool *pgxpool.Pool, coreService core.Service, financeService finance.Service, now func() time.Time) Service {
	return &service{pool: pool, q: store.New(pool), core: coreService, finance: financeService, now: now}
}

// readWithTrail reads a Source Document in one snapshot, so its header, its lines and its Document
// Trail are of the same save: read fills the document it is given the queries of the snapshot for,
// and answers the record of its Document Trail, which is resolved in the same snapshot. what names
// the document in an error.
func (s *service) readWithTrail(ctx context.Context, what string, read func(q *store.Queries) (finance.DocumentTrailRecord, error)) (finance.DocumentTrail, error) {
	var trail finance.DocumentTrail
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		record, err := read(s.q.WithTx(tx))
		if err != nil {
			return err
		}
		if trail, err = s.finance.DocumentTrail(ctx, tx, record); err != nil {
			return fmt.Errorf("read %s trail: %w", what, err)
		}
		return nil
	})
	return trail, err
}
