package httpserver

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// A pool opened outside platform/db has no decimal codec.
func open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	// want: forbidigo
	return pgxpool.New(ctx, url)
}

var _ = open
