package main

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

const beforeUserNames = 44

// provisionBeforeUserNames provisions a schema older than core_users.name, which today's
// Provisioning writes: the column is there only while it runs.
func provisionBeforeUserNames(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	exec := func(sql string) {
		if _, err := pool.Exec(context.Background(), sql); err != nil {
			t.Fatal(err)
		}
	}
	exec("ALTER TABLE core_users ADD COLUMN name text")
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision on an older release: %v", err)
	}
	exec("ALTER TABLE core_users DROP COLUMN name")
}

func TestMigratingNamesEveryExistingUserAfterTheirEmail(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforeUserNames); err != nil {
		t.Fatalf("migrate to before User names: %v", err)
	}
	provisionBeforeUserNames(t, pool)
	longEmail := strings.Repeat("é", 60) + "@" + strings.Repeat("b", 50) + ".co.id"
	if _, err := pool.Exec(ctx,
		"INSERT INTO core_users (email, password_hash, created_at) VALUES ($1, 'x', now())", longEmail); err != nil {
		t.Fatal(err)
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	for email, want := range map[string]string{
		"admin@jsm.co.id": "admin@jsm.co.id",
		longEmail:         string([]rune(longEmail)[:100]),
	} {
		var got string
		if err := pool.QueryRow(ctx, "SELECT name FROM core_users WHERE email = $1", email).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("name of %s = %q, want %q", email, got, want)
		}
	}
}
