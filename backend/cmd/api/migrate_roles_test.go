package main

import (
	"context"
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

const beforeRoles = 45

func migrateToBeforeRoles(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(context.Background(), beforeRoles); err != nil {
		t.Fatalf("migrate to before Roles were managed: %v", err)
	}
}

func rolePermissions(t *testing.T, pool *pgxpool.Pool, name string) []string {
	t.Helper()
	var codes []string
	err := pool.QueryRow(context.Background(), `SELECT COALESCE(array_agg(rp.permission_code ORDER BY rp.permission_code)
		FILTER (WHERE rp.permission_code IS NOT NULL), '{}')
		FROM core_roles r LEFT JOIN core_role_permissions rp ON rp.role_id = r.id
		WHERE r.name = $1 GROUP BY r.id`, name).Scan(&codes)
	if err != nil {
		t.Fatalf("permissions of %s: %v", name, err)
	}
	return codes
}

func TestMigratingAddsTheStartingRolesAndLeavesATakenNameAlone(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateToBeforeRoles(t, pool)
	// Roles made by hand under starting Roles' names, one in another case.
	if _, err := pool.Exec(ctx, `WITH own AS (INSERT INTO core_roles (name) VALUES ('akuntan'), ('Pimpinan') RETURNING id)
		INSERT INTO core_role_permissions (role_id, permission_code) SELECT id, 'company_settings.read' FROM own`); err != nil {
		t.Fatal(err)
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	for _, name := range []string{"akuntan", "Pimpinan"} {
		if got := rolePermissions(t, pool, name); !slices.Equal(got, []string{"company_settings.read"}) {
			t.Errorf("permissions of %s = %v, want them as they were", name, got)
		}
	}
	var names []string
	if err := pool.QueryRow(ctx, "SELECT array_agg(name ORDER BY lower(name)) FROM core_roles").Scan(&names); err != nil {
		t.Fatal(err)
	}
	if want := []string{"akuntan", "Pimpinan", "Staf Kas & Bank", "Staf Penjualan"}; !slices.Equal(names, want) {
		t.Errorf("roles = %v, want %v", names, want)
	}
}

// What the old constraint allowed and the new one does not must not stop an upgrade.
func TestMigratingNumbersRoleNamesThatWouldClash(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateToBeforeRoles(t, pool)
	long := strings.Repeat("é", 100)
	// One at a time, so the ids follow the order of the list.
	for _, name := range []string{"Kasir", "kasir", "Kasir ", "Kasir (2)", long + "a", long + "b", "Administrator"} {
		if _, err := pool.Exec(ctx, "INSERT INTO core_roles (name) VALUES ($1)", name); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, "INSERT INTO core_roles (name, is_system) VALUES ('ADMINISTRATOR', true)"); err != nil {
		t.Fatal(err)
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	var names []string
	err := pool.QueryRow(ctx, `SELECT array_agg(name ORDER BY id) FROM core_roles
		WHERE name NOT IN ('Staf Penjualan', 'Staf Kas & Bank', 'Akuntan', 'Pimpinan')`).Scan(&names)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"Kasir", "kasir (3)", "Kasir (4)", "Kasir (2)",
		long, strings.Repeat("é", 96) + " (2)", "Administrator (2)", "ADMINISTRATOR",
	}
	if !slices.Equal(names, want) {
		t.Errorf("roles = %v, want %v", names, want)
	}
}

// The table of spec #390, "Role awal". Akuntan and Pimpinan are told by the actions they hold.
func TestMigratingGivesEachStartingRoleItsPermissions(t *testing.T) {
	pool := testdb.New(t)

	want := map[string][]string{
		"Staf Penjualan": permissionsFor(map[string]string{
			"sales_invoice": "create read submit", "credit_note": "create read submit",
			"customer": "create read update", "item": "create read update",
			"payment_term": "read", "customer_payment": "read",
		}),
		"Staf Kas & Bank": permissionsFor(map[string]string{
			"customer_payment": "create read submit", "customer_refund": "create read submit",
			"cash_receipt": "create read submit", "cash_disbursement": "create read submit",
			"cash_transfer": "create read submit", "bank_reconciliation": "create read",
			"withholding_certificate": "read update", "cash_account": "read", "sales_invoice": "read",
			"customer": "read",
		}),
		"Akuntan": permissionsFor(map[string]string{
			"company_settings": "read", "journal_entry": "read", "financial_report": "read",
			"account": "create read update", "cost_center": "create read update",
			"tax_code": "create read update", "cash_account": "create read update",
			"payment_term": "create read update", "fiscal_period": "create read update",
			"account_mapping": "read update", "faktur_pajak": "update",
			"manual_journal":      "create read submit post void",
			"opening_receivable":  "create read submit post void",
			"bank_reconciliation": "read post void", "sales_invoice": "read post void",
			"customer_payment": "read post void", "customer_refund": "read post void",
			"credit_note": "read post void", "cash_disbursement": "read post void",
			"cash_receipt": "read post void", "cash_transfer": "read post void",
			"customer": "read", "item": "read", "withholding_certificate": "read",
		}),
		// Every read of then but those over Users and Roles. A read added later is not here: only
		// ADMINISTRATOR holds it until an Administrator ticks it (ADR 0020).
		"Pimpinan": permissionsFor(map[string]string{
			"account": "read", "account_mapping": "read", "bank_reconciliation": "read", "cash_account": "read",
			"cash_disbursement": "read", "cash_receipt": "read", "cash_transfer": "read",
			"company_settings": "read", "cost_center": "read", "credit_note": "read", "customer": "read",
			"customer_payment": "read", "customer_refund": "read", "financial_report": "read",
			"fiscal_period": "read", "item": "read", "journal_entry": "read", "manual_journal": "read",
			"opening_receivable": "read", "payment_term": "read", "sales_invoice": "read",
			"tax_code": "read", "withholding_certificate": "read",
		}),
	}
	for name, permissions := range want {
		if got := rolePermissions(t, pool, name); !slices.Equal(got, permissions) {
			t.Errorf("%s = %v, want %v", name, got, permissions)
		}
	}
}

func permissionsFor(resources map[string]string) []string {
	var codes []string
	for resource, actions := range resources {
		for _, action := range strings.Fields(actions) {
			codes = append(codes, resource+"."+action)
		}
	}
	slices.Sort(codes)
	return codes
}
