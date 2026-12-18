package main

import (
	"context"
	"fmt"
	"io"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

// beforePaymentTerms is the schema of an Instance whose Customers still carry a number of days.
const beforePaymentTerms = 28

func rowsOf(t *testing.T, pool *pgxpool.Pool, query string) []string {
	t.Helper()
	rows, err := pool.Query(context.Background(), query)
	if err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			t.Fatal(err)
		}
		cells := make([]string, 0, len(values))
		for _, v := range values {
			cells = append(cells, fmt.Sprint(v))
		}
		out = append(out, strings.Join(cells, " "))
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

// An Instance with Customers and Sales Invoices from before Payment Terms were masters ends up
// with one "Net N" per number of days its Customers used, each Customer on its own, and every
// submitted invoice holding the term it was due under, without a discount.
func TestMigratingToPaymentTermsKeepsEveryCustomersDaysAndEveryInvoicesDueDate(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforePaymentTerms); err != nil {
		t.Fatalf("migrate to before payment terms: %v", err)
	}
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	seed := []string{
		`INSERT INTO sls_customers (code, name, billing_address, payment_term_days, created_at, created_by_user_id, updated_at, updated_by_user_id)
		 SELECT c.code, c.name, 'Jakarta', c.days, now(), u.id, now(), u.id
		 FROM core_users u, (VALUES ('A', 'PT A', 30), ('B', 'PT B', 30), ('C', 'PT C', 14), ('D', 'PT D', 0)) AS c (code, name, days)`,
		`INSERT INTO sls_sales_invoices (draft_code, number, status, customer_id, invoice_date, due_date, currency_code, exchange_rate,
		                                customer_name, customer_address, subtotal, total_dpp, total_ppn, total,
		                                created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
		                                journal_entry_id, posted_at, posted_by_user_id,
		                                reversal_journal_entry_id, void_date, void_reason, voided_at, voided_by_user_id)
		 SELECT i.draft, i.number, i.status, c.id, DATE '2026-03-10', DATE '2026-03-10' + i.days, 'IDR', 1,
		        CASE WHEN i.status = 'DRAFT' THEN NULL ELSE 'PT A' END, CASE WHEN i.status = 'DRAFT' THEN NULL ELSE 'Jakarta' END, 0, 0, 0, 0,
		        now(), u.id, now(), u.id,
		        CASE WHEN i.status = 'DRAFT' THEN NULL::timestamptz ELSE now() END, CASE WHEN i.status = 'DRAFT' THEN NULL::uuid ELSE u.id END,
		        CASE WHEN i.status IN ('POSTED', 'VOIDED') THEN uuidv7() END, CASE WHEN i.status IN ('POSTED', 'VOIDED') THEN now() END,
		        CASE WHEN i.status IN ('POSTED', 'VOIDED') THEN u.id END,
		        CASE WHEN i.status = 'VOIDED' THEN uuidv7() END, CASE WHEN i.status = 'VOIDED' THEN DATE '2026-03-11' END,
		        CASE WHEN i.status = 'VOIDED' THEN 'Salah' END, CASE WHEN i.status = 'VOIDED' THEN now() END,
		        CASE WHEN i.status = 'VOIDED' THEN u.id END
		 FROM core_users u, sls_customers c,
		      (VALUES ('DRAFT-0001', NULL, 'DRAFT', 5), ('DRAFT-0002', NULL, 'SUBMITTED', 30), ('DRAFT-0003', 'INV/2026/03/0001', 'POSTED', 45),
		              ('DRAFT-0004', 'INV/2026/03/0002', 'VOIDED', 0)) AS i (draft, number, status, days)
		 WHERE c.code = 'A'`,
	}
	for _, statement := range seed {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("seed: %v\n%s", err, statement)
		}
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	customers := rowsOf(t, pool, `SELECT c.code, t.name, t.net_days, COALESCE(t.discount_percent::text, '-'), COALESCE(t.discount_days::text, '-'), t.is_active
		FROM sls_customers c JOIN sls_payment_terms t ON t.id = c.payment_term_id ORDER BY c.code`)
	wantCustomers := []string{"A Net 30 30 - - true", "B Net 30 30 - - true", "C Net 14 14 - - true", "D Net 0 0 - - true"}
	if !slices.Equal(customers, wantCustomers) {
		t.Errorf("customers' terms = %q, want %q", customers, wantCustomers)
	}
	if terms := rowsOf(t, pool, `SELECT count(*) FROM sls_payment_terms`); !slices.Equal(terms, []string{"3"}) {
		t.Errorf("payment terms = %v, want one per distinct number of days: 3", terms)
	}
	invoices := rowsOf(t, pool, `SELECT status, COALESCE(term_net_days::text, '-'), COALESCE(term_discount_percent::text, '-'), COALESCE(term_discount_days::text, '-')
		FROM sls_sales_invoices ORDER BY draft_code`)
	wantInvoices := []string{"DRAFT - - -", "SUBMITTED 30 - -", "POSTED 45 - -", "VOIDED 0 - -"}
	if !slices.Equal(invoices, wantInvoices) {
		t.Errorf("invoices' frozen terms = %q, want %q: a DRAFT has none, the others due date minus invoice date", invoices, wantInvoices)
	}
	if left := rowsOf(t, pool, `SELECT column_name FROM information_schema.columns WHERE table_name = 'sls_customers' AND column_name = 'payment_term_days'`); len(left) != 0 {
		t.Errorf("sls_customers still has %v, want the days column dropped", left)
	}
}
