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
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, beforeRoles); err != nil {
		t.Fatalf("migrate to before Roles were managed: %v", err)
	}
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
	}
	for name, permissions := range want {
		if got := rolePermissions(t, pool, name); !slices.Equal(got, permissions) {
			t.Errorf("%s = %v, want %v", name, got, permissions)
		}
	}

	var reads []string
	err := pool.QueryRow(context.Background(), `SELECT array_agg(code ORDER BY code) FROM core_permissions
		WHERE code LIKE '%.read' AND code NOT IN ('user.read', 'role.read')`).Scan(&reads)
	if err != nil {
		t.Fatal(err)
	}
	if got := rolePermissions(t, pool, "Pimpinan"); !slices.Equal(got, reads) {
		t.Errorf("Pimpinan = %v, want every read %v", got, reads)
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
