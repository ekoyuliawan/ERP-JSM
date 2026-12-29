package main

import (
	"context"
	"io"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// beforeDocumentReturn is the schema of an Instance that keeps no record of a return to DRAFT.
const beforeDocumentReturn = 71

// A document already in the books takes the return record as empty, and keeps it through down.
func TestMigratingTheDocumentReturnRecordOntoExistingDocumentsAndBack(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforeDocumentReturn); err != nil {
		t.Fatalf("migrate to before the return record: %v", err)
	}
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO fin_manual_journals (draft_code, status, journal_date, description, currency_code,
			exchange_rate, submitted_at, submitted_by_user_id, created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'DRAFT-0001', 'SUBMITTED', DATE '2026-03-10', 'Sewa', 'IDR', 1, now(), u.id, now(), u.id, now(), u.id
		FROM core_users u`); err != nil {
		t.Fatalf("seed a journal: %v", err)
	}
	journals := func() []string {
		return rowsOf(t, pool, `SELECT draft_code, status, submitted_by_user_id FROM fin_manual_journals ORDER BY draft_code`)
	}
	want := journals()

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	if got := journals(); !slices.Equal(got, want) {
		t.Errorf("journals after up = %q, want %q", got, want)
	}
	if got := rowsOf(t, pool, `SELECT count(*) FROM fin_manual_journals
		WHERE returned_at IS NULL AND returned_by_user_id IS NULL AND return_reason IS NULL`); !slices.Equal(got, []string{"1"}) {
		t.Errorf("journals without a return record = %q, want 1", got)
	}
	if _, err := provider.DownTo(ctx, beforeDocumentReturn); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := journals(); !slices.Equal(got, want) {
		t.Errorf("journals after down = %q, want %q", got, want)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
}
