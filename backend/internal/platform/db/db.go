// Package db owns the PostgreSQL connection pool shared by all modules.
package db

import (
	"context"
	"fmt"

	pgxdecimal "github.com/jackc/pgx-shopspring-decimal"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db/dbq"
)

func Open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse database URL: %w", err)
	}
	return OpenConfig(ctx, cfg)
}

// OpenConfig is the one place pools are opened (forbidigo bans pgxpool.New elsewhere): every
// connection gets the decimal codec, so stores read and write NUMERIC as decimal.Decimal and
// a value that is no decimal is a scan error, not a string to parse later.
func OpenConfig(ctx context.Context, cfg *pgxpool.Config) (*pgxpool.Pool, error) {
	afterConnect := cfg.AfterConnect
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		pgxdecimal.Register(conn.TypeMap())
		if afterConnect != nil {
			return afterConnect(ctx, conn)
		}
		return nil
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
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
