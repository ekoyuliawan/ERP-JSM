package main

import (
	"bytes"
	"context"
	"os"
	"slices"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

func TestMigrateUpCreatesTheCoreSchema(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()

	var out bytes.Buffer
	if err := runMigrate(ctx, pool, []string{"up"}, &out); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	rows, err := pool.Query(ctx, `SELECT table_name FROM information_schema.tables
		WHERE table_schema = 'public' AND table_name LIKE 'core\_%' ORDER BY table_name`)
	if err != nil {
		t.Fatal(err)
	}
	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		tables = append(tables, name)
	}
	want := []string{
		"core_company_logo", "core_company_settings", "core_cost_centers",
		"core_document_sequence_counters", "core_document_sequences", "core_items",
		"core_permissions", "core_role_permissions", "core_roles", "core_sessions", "core_user_roles", "core_users",
	}
	if !slices.Equal(tables, want) {
		t.Fatalf("core tables = %v, want %v", tables, want)
	}

	out.Reset()
	if err := runMigrate(ctx, pool, []string{"up"}, &out); err != nil {
		t.Fatalf("second migrate up must be a no-op, got: %v", err)
	}
}

func TestMigrateRejectsUnknownDirection(t *testing.T) {
	if err := runMigrate(context.Background(), nil, []string{"down"}, &bytes.Buffer{}); err == nil {
		t.Fatal("migrate down must be rejected: only `up` is supported")
	}
}
