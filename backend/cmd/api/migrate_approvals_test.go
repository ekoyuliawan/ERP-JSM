package main

import (
	"context"
	"io"
	"slices"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// beforeApprovals is the schema of an Instance without the step Disetujui.
const beforeApprovals = 79

// A Faktur already there, in any status, stays valid and holds no Approval; nothing needs one until
// an Administrator says so.
func TestMigratingApprovalsOntoExistingInvoicesAndBack(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeApprovals)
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
	invoice := func(code, status string) {
		t.Helper()
		exec(`INSERT INTO sls_sales_invoices (kind, draft_code, status, customer_id, invoice_date, due_date, currency_code,
				exchange_rate, subtotal, total_dpp, total_ppn, total, created_at, created_by_user_id, updated_at, updated_by_user_id)
			SELECT 'SALES_INVOICE', '` + code + `', 'DRAFT', c.id, DATE '2026-03-10', DATE '2026-04-09', 'IDR', 1, 1000, 0, 0, 1000,
				now(), u.id, now(), u.id
			FROM core_users u, sls_customers c`)
		if status == "DRAFT" {
			return
		}
		exec(`UPDATE sls_sales_invoices SET status = 'SUBMITTED', customer_name = 'PT A', customer_address = 'Jakarta',
			term_net_days = 30, submitted_at = now(), submitted_by_user_id = created_by_user_id WHERE draft_code = '` + code + `'`)
		if status == "SUBMITTED" {
			return
		}
		exec(`WITH entry AS (
				INSERT INTO fin_journal_entries (entry_date, source_type, source_id, source_number, entry_kind, description, created_at, created_by_user_id)
				SELECT invoice_date, 'SALES_INVOICE', id, draft_code, 'ORIGINAL', 'Uji', now(), created_by_user_id
				FROM sls_sales_invoices WHERE draft_code = '` + code + `'
				RETURNING id)
			UPDATE sls_sales_invoices SET status = 'POSTED', number = 'INV/' || draft_code, journal_entry_id = entry.id,
				posted_at = now(), posted_by_user_id = created_by_user_id
			FROM entry WHERE draft_code = '` + code + `'`)
		if status == "POSTED" {
			return
		}
		exec(`WITH reversal AS (
				INSERT INTO fin_journal_entries (entry_date, source_type, source_id, source_number, entry_kind,
					reverses_journal_entry_id, description, created_at, created_by_user_id)
				SELECT invoice_date, 'SALES_INVOICE', id, number, 'REVERSAL', journal_entry_id, 'Uji', now(), created_by_user_id
				FROM sls_sales_invoices WHERE draft_code = '` + code + `'
				RETURNING id)
			UPDATE sls_sales_invoices SET status = 'VOIDED', reversal_journal_entry_id = reversal.id, void_date = invoice_date,
				void_reason = 'Uji', voided_at = now(), voided_by_user_id = created_by_user_id
			FROM reversal WHERE draft_code = '` + code + `'`)
	}
	for _, status := range []string{"DRAFT", "SUBMITTED", "POSTED", "VOIDED"} {
		invoice("DRAFT-"+status, status)
	}
	invoices := func() []string {
		return rowsOf(t, pool, `SELECT draft_code, status, number, total, version FROM sls_sales_invoices ORDER BY draft_code`)
	}
	want := invoices()

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	if got := invoices(); !slices.Equal(got, want) {
		t.Errorf("invoices after up = %q, want %q", got, want)
	}
	if got := rowsOf(t, pool, `SELECT count(*) FROM sls_sales_invoices WHERE approved_at IS NULL AND approved_by_user_id IS NULL`); !slices.Equal(got, []string{"4"}) {
		t.Errorf("invoices without an Approval = %q, want 4", got)
	}
	if got := rowsOf(t, pool, `SELECT cardinality(document_types), version FROM fin_approval_settings`); !slices.Equal(got, []string{"0 1"}) {
		t.Errorf("approval settings = %q, want none required at version 1", got)
	}
	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeApprovals); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := invoices(); !slices.Equal(got, want) {
		t.Errorf("invoices after down = %q, want %q", got, want)
	}
	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
}
