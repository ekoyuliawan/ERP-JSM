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

// beforeCreditNoteNetTotal is the schema of an Instance whose Nota Kredit split their Total.
const beforeCreditNoteNetTotal = 76

// A Nota Kredit already there keeps its figures, a Draf over a collected invoice learns it from the
// invoice, and down refuses to change what a posted one says.
func TestMigratingCreditNoteNetTotalOntoExistingNotesAndBack(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforeCreditNoteNetTotal); err != nil {
		t.Fatalf("migrate to before the net total of credit notes: %v", err)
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
	exec(`INSERT INTO fin_payment_terms (name, net_days, created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'Uji', 30, now(), u.id, now(), u.id FROM core_users u`)
	exec(`INSERT INTO sls_customers (code, name, billing_address, payment_term_id, created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'A', 'PT A', 'Jakarta', t.id, now(), u.id, now(), u.id FROM core_users u, fin_payment_terms t WHERE t.name = 'Uji'`)
	invoice := func(code string, collected string) {
		exec(`INSERT INTO sls_sales_invoices (kind, draft_code, status, customer_id, invoice_date, due_date,
				currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total, ppn_collected_by_customer,
				created_at, created_by_user_id, updated_at, updated_by_user_id)
			SELECT 'SALES_INVOICE', '` + code + `', 'DRAFT', c.id, DATE '2026-03-10', DATE '2026-04-09', 'IDR', 1,
				1000, 917, 110, 1110, ` + collected + `, now(), u.id, now(), u.id
			FROM core_users u, sls_customers c`)
	}
	note := func(code, invoiceCode, columns, values string) {
		exec(`INSERT INTO sls_credit_notes (draft_code, sales_invoice_id, customer_id, document_date, reason,
				currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total, created_at, created_by_user_id,
				updated_at, updated_by_user_id` + columns + `)
			SELECT '` + code + `', i.id, i.customer_id, DATE '2026-03-20', 'Batal', 'IDR', 1, 1000, 917, 110, 1110,
				now(), u.id, now(), u.id` + values + `
			FROM core_users u, sls_sales_invoices i WHERE i.draft_code = '` + invoiceCode + `'`)
	}
	invoice("INV-ORDINARY", "false")
	invoice("INV-COLLECTED", "true")
	note("NK-POSTED", "INV-ORDINARY", `, status, number, journal_entry_id, submitted_at, submitted_by_user_id,
			posted_at, posted_by_user_id, invoice_reduction, credit_amount, pph23_correction`,
		`, 'POSTED', 'NK/2026/03/0001', gen_random_uuid(), now(), u.id, now(), u.id, 1000, 100, 10`)
	note("NK-COLLECTED", "INV-COLLECTED", "", "")
	figures := func() []string {
		return rowsOf(t, pool, `SELECT draft_code, total, invoice_reduction, credit_amount, pph23_correction
			FROM sls_credit_notes ORDER BY draft_code`)
	}
	want := figures()

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	if got := figures(); !slices.Equal(got, want) {
		t.Errorf("notes after up = %q, want %q", got, want)
	}
	got := rowsOf(t, pool, `SELECT draft_code, ppn_collected_by_customer, net_total FROM sls_credit_notes ORDER BY draft_code`)
	if wanted := []string{"NK-COLLECTED true 1000", "NK-POSTED false 1110"}; !slices.Equal(got, wanted) {
		t.Errorf("notes after up = %q, want %q", got, wanted)
	}

	if _, err := provider.DownTo(ctx, beforeCreditNoteNetTotal); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := figures(); !slices.Equal(got, want) {
		t.Errorf("notes after down = %q, want %q", got, want)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}

	exec(`UPDATE sls_credit_notes SET status = 'POSTED', number = 'NK/2026/03/0002', journal_entry_id = gen_random_uuid(),
		submitted_at = now(), submitted_by_user_id = created_by_user_id, posted_at = now(),
		posted_by_user_id = created_by_user_id, invoice_reduction = net_total, credit_amount = 0, pph23_correction = 0
		WHERE draft_code = 'NK-COLLECTED'`)
	if _, err := provider.DownTo(ctx, beforeCreditNoteNetTotal); err == nil {
		t.Fatal("down with a posted note that left collected PPN out succeeded, want refused")
	}
}
