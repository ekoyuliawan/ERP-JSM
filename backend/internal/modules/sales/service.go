package sales

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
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

// readWithTrail is finance.ReadWithTrail with the sales queries of its snapshot.
func (s *service) readWithTrail(ctx context.Context, what string, read func(tx pgx.Tx, q *store.Queries) (finance.DocumentTrailRecord, error)) (finance.DocumentTrail, error) {
	return finance.ReadWithTrail(ctx, s.pool, s.finance, what, func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		return read(tx, s.q.WithTx(tx))
	})
}
