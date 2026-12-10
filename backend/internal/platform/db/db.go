// Package db owns the PostgreSQL connection pool shared by all modules.
package db

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db/dbq"
)

func Open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, fmt.Errorf("open database pool: %w", err)
	}
	return pool, nil
}

// HealthChecker reports database health with a real query round-trip.
type HealthChecker struct {
	q *dbq.Queries
}

func NewHealthChecker(pool *pgxpool.Pool) HealthChecker {
	return HealthChecker{q: dbq.New(pool)}
}

func (h HealthChecker) Ping(ctx context.Context) error {
	if _, err := h.q.Ping(ctx); err != nil {
		return fmt.Errorf("database health query: %w", err)
	}
	return nil
}
