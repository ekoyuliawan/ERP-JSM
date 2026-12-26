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

// beforePaymentTermsInFinance is the schema of an Instance whose Payment Terms are sales' own.
const beforePaymentTermsInFinance = 47

// Payment Terms move to finance with every term and reference as it was, and no foreign key from
// sales into finance's table (ADR 0014); migrating down gives sales its table and keys back.
func TestMigratingPaymentTermsToFinanceAndBackKeepsEveryTermAndReference(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforePaymentTermsInFinance); err != nil {
		t.Fatalf("migrate to before payment terms moved: %v", err)
	}
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	seed := []string{
		`INSERT INTO sls_payment_terms (name, net_days, discount_percent, discount_days, is_active, version, created_at, created_by_user_id, updated_at, updated_by_user_id)
		 SELECT t.name, t.net, t.percent, t.days, t.active, t.version, now(), u.id, now(), u.id
		 FROM core_users u, (VALUES ('2/10 n/30', 30, 2.5, 10, true, 3), ('Net 14', 14, NULL::numeric, NULL::integer, false, 2)) AS t (name, net, percent, days, active, version)`,
		`INSERT INTO sls_customers (code, name, billing_address, payment_term_id, created_at, created_by_user_id, updated_at, updated_by_user_id)
		 SELECT 'A', 'PT A', 'Jakarta', t.id, now(), u.id, now(), u.id FROM core_users u, sls_payment_terms t WHERE t.name = 'Net 14'`,
		`INSERT INTO sls_sales_invoices (draft_code, status, customer_id, invoice_date, due_date, currency_code, exchange_rate,
		                                subtotal, total_dpp, total_ppn, total, term_id, term_net_days,
		                                created_at, created_by_user_id, updated_at, updated_by_user_id)
		 SELECT 'DRAFT-0001', 'DRAFT', c.id, DATE '2026-03-10', DATE '2026-04-09', 'IDR', 1, 0, 0, 0, 0, t.id, 30,
		        now(), u.id, now(), u.id
		 FROM core_users u, sls_customers c, sls_payment_terms t WHERE c.code = 'A' AND t.name = '2/10 n/30'`,
	}
	for _, statement := range seed {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("seed: %v\n%s", err, statement)
		}
	}
	terms := func(table string) []string {
		return rowsOf(t, pool, `SELECT id, name, net_days, COALESCE(discount_percent::text, '-'), COALESCE(discount_days::text, '-'),
			is_active, version, created_at, created_by_user_id, updated_at, updated_by_user_id FROM `+table+` ORDER BY name`)
	}
	references := func() []string {
		return rowsOf(t, pool, `SELECT 'customer', payment_term_id FROM sls_customers
			UNION ALL SELECT 'invoice', term_id FROM sls_sales_invoices ORDER BY 1`)
	}
	foreignKeys := func(table string) []string {
		return rowsOf(t, pool, `SELECT conrelid::regclass FROM pg_constraint
			WHERE contype = 'f' AND confrelid = '`+table+`'::regclass ORDER BY 1`)
	}
	wantTerms, wantReferences := terms("sls_payment_terms"), references()

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	if got := terms("fin_payment_terms"); !slices.Equal(got, wantTerms) {
		t.Errorf("terms after up = %q, want %q", got, wantTerms)
	}
	if got := references(); !slices.Equal(got, wantReferences) {
		t.Errorf("references after up = %q, want %q", got, wantReferences)
	}
	if got := foreignKeys("fin_payment_terms"); len(got) != 0 {
		t.Errorf("foreign keys onto fin_payment_terms from %q, want none: sales does not reference finance's table", got)
	}
	if got := rowsOf(t, pool, `SELECT conname FROM pg_constraint WHERE conrelid = 'fin_payment_terms'::regclass AND conname LIKE 'sls%'
		UNION ALL SELECT indexname FROM pg_indexes WHERE tablename = 'fin_payment_terms' AND indexname LIKE 'sls%'`); len(got) != 0 {
		t.Errorf("fin_payment_terms still has constraints or indexes named after sales: %q", got)
	}

	if _, err := provider.DownTo(ctx, beforePaymentTermsInFinance); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := terms("sls_payment_terms"); !slices.Equal(got, wantTerms) {
		t.Errorf("terms after down = %q, want %q", got, wantTerms)
	}
	if got := references(); !slices.Equal(got, wantReferences) {
		t.Errorf("references after down = %q, want %q", got, wantReferences)
	}
	if got, want := foreignKeys("sls_payment_terms"), []string{"sls_customers", "sls_sales_invoices"}; !slices.Equal(got, want) {
		t.Errorf("foreign keys onto sls_payment_terms after down from %q, want %q", got, want)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
}
