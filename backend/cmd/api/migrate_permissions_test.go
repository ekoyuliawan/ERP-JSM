package main

import (
	"context"
	"io"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// firstRelease is the schema an Instance had when the earliest Instances were provisioned.
const firstRelease = 1

// An Instance provisioned before a feature existed must not end up with nobody able to use
// it: every migration that adds Permissions also grants them to ADMINISTRATOR.
func TestMigratingAnOlderInstanceGrantsNewPermissionsToTheAdministrator(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, firstRelease); err != nil {
		t.Fatalf("migrate to the first release: %v", err)
	}
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision on the first release: %v", err)
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	result, err := core.New(pool, time.Now).Login(ctx, "admin@jsm.co.id", adminPassword)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	catalog, err := httpapi.PermissionCatalog()
	if err != nil {
		t.Fatal(err)
	}
	got := make([]string, 0, len(result.User.Permissions))
	for _, p := range result.User.Permissions {
		got = append(got, string(p))
	}
	slices.Sort(got)
	slices.Sort(catalog)
	if !slices.Equal(got, catalog) {
		t.Fatalf("administrator permissions after migrating = %v, want the whole catalog %v", got, catalog)
	}
}
