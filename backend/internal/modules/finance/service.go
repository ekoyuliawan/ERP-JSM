package finance

import (
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type service struct {
	pool *pgxpool.Pool
	q    *store.Queries
	now  func() time.Time
}

// New returns the finance Service. now is injected so recorded timestamps can be tested.
func New(pool *pgxpool.Pool, now func() time.Time) Service {
	return &service{pool: pool, q: store.New(pool), now: now}
}
