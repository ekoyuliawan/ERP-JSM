// Test pools need the decimal codec too, so tests open them through platform/db as well.
package httpserver

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPool(t *testing.T) {
	cfg, _ := pgxpool.ParseConfig("")
	// want: forbidigo
	_, _ = pgxpool.NewWithConfig(context.Background(), cfg)
}
