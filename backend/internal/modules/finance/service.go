package finance

import (
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type service struct {
	pool *pgxpool.Pool
	q    *store.Queries
	core core.Service
	now  func() time.Time
}

// New returns the finance Service. finance reaches core data, such as who changed a record,
// only through coreService. now is injected so recorded timestamps can be tested.
func New(pool *pgxpool.Pool, coreService core.Service, now func() time.Time) Service {
	return &service{pool: pool, q: store.New(pool), core: coreService, now: now}
}
