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

// beforeIncompleteDrafts is the schema of an Instance whose Drafts are always complete.
const beforeIncompleteDrafts = 74

// A Faktur already there keeps its numbers, and down refuses to lose or invent what a Draf lacks.
func TestMigratingIncompleteDraftsOntoExistingInvoicesAndBack(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforeIncompleteDrafts); err != nil {
		t.Fatalf("migrate to before incomplete drafts: %v", err)
	}
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	exec := func(statement string) {
		t.Helper()
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("%v\n%s", err, statement)
		}
	}
	const draftDeposit = `INSERT INTO sls_sales_invoices (kind, draft_code, status, customer_id, invoice_date, due_date,
			currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total, created_at, created_by_user_id,
			updated_at, updated_by_user_id)
		SELECT 'CUSTOMER_DEPOSIT', `
	const draftDepositValues = `, 'DRAFT', c.id, DATE '2026-03-10', DATE '2026-04-09', 'IDR', 1, 1000, 0, 0, 1000,
			now(), u.id, now(), u.id
		FROM core_users u, sls_customers c`
	exec(`INSERT INTO fin_payment_terms (name, net_days, created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'Uji', 30, now(), u.id, now(), u.id FROM core_users u`)
	exec(`INSERT INTO sls_customers (code, name, billing_address, payment_term_id, created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'A', 'PT A', 'Jakarta', t.id, now(), u.id, now(), u.id FROM core_users u, fin_payment_terms t WHERE t.name = 'Uji'`)
	exec(draftDeposit + `'DRAFT-0001'` + draftDepositValues)
	exec(`INSERT INTO sls_sales_invoice_lines (sales_invoice_id, line_no, description, quantity, unit, unit_price, amount,
			dpp_amount, ppn_amount)
		SELECT id, 1, 'Uang muka', 1, '', 1000, 1000, 0, 0 FROM sls_sales_invoices`)
	invoices := func() []string {
		return rowsOf(t, pool, `SELECT i.draft_code, i.total, i.net_total, l.description, l.amount
			FROM sls_sales_invoices i JOIN sls_sales_invoice_lines l ON l.sales_invoice_id = i.id ORDER BY i.draft_code`)
	}
	want := invoices()

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	if got := invoices(); !slices.Equal(got, want) {
		t.Errorf("invoices after up = %q, want %q", got, want)
	}

	// A Uang Muka with neither Keterangan nor Nominal has no line at all.
	exec(draftDeposit + `'DRAFT-0002'` + draftDepositValues)
	if _, err := provider.DownTo(ctx, beforeIncompleteDrafts); err == nil {
		t.Fatal("down with a Uang Muka without its value succeeded, want refused")
	}
	exec(`DELETE FROM sls_sales_invoices WHERE draft_code = 'DRAFT-0002'`)
	exec(`UPDATE sls_sales_invoice_lines SET amount = NULL, dpp_amount = NULL, ppn_amount = NULL, description = NULL`)
	if _, err := provider.DownTo(ctx, beforeIncompleteDrafts); err == nil {
		t.Fatal("down with an incomplete line succeeded, want refused")
	}
	exec(`UPDATE sls_sales_invoice_lines SET description = 'Uang muka', amount = 1000, dpp_amount = 0, ppn_amount = 0`)
	if _, err := provider.DownTo(ctx, beforeIncompleteDrafts); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := invoices(); !slices.Equal(got, want) {
		t.Errorf("invoices after down = %q, want %q", got, want)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
}
