package main

import (
	"context"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

const (
	beforeRoles = 45
	// The version before the migration that completes the starting Roles (issue #590).
	beforeCompletedRoles = 77
)

func migrationsOf(t *testing.T, pool *pgxpool.Pool) *goose.Provider {
	t.Helper()
	sqlDB := stdlib.OpenDBFromPool(pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	return provider
}

func migrateTo(t *testing.T, pool *pgxpool.Pool, version int64) {
	t.Helper()
	if _, err := migrationsOf(t, pool).UpTo(context.Background(), version); err != nil {
		t.Fatalf("migrate to %d: %v", version, err)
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
	migrateTo(t, pool, beforeRoles)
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
	if want := []string{"akuntan", "Pimpinan", "Staf Kas & Bank", "Staf Pembelian", "Staf Penjualan"}; !slices.Equal(names, want) {
		t.Errorf("roles = %v, want %v", names, want)
	}
}

// What the old constraint allowed and the new one does not must not stop an upgrade.
func TestMigratingNumbersRoleNamesThatWouldClash(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeRoles)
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
		WHERE name NOT IN ('Staf Penjualan', 'Staf Kas & Bank', 'Staf Pembelian', 'Akuntan', 'Pimpinan')`).Scan(&names)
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

// The table of spec #390, "Role awal", as issue #590 completes it. Akuntan and Pimpinan are told
// by the actions they hold.
var startingRoles = map[string]map[string]string{
	"Staf Penjualan": {
		"sales_invoice": "create read submit", "credit_note": "create read submit",
		"customer": "create read update", "item": "create read update",
		"payment_term": "read", "customer_payment": "read",
		"customer_deposit": "create read submit", "invoice_handover": "create read update",
	},
	"Staf Kas & Bank": {
		"customer_payment": "create read submit", "customer_refund": "create read submit",
		"cash_receipt": "create read submit", "cash_disbursement": "create read submit",
		"cash_transfer": "create read submit", "bank_reconciliation": "create read",
		"withholding_certificate": "read update", "cash_account": "read", "sales_invoice": "read",
		"customer": "read", "vendor_payment": "create read submit", "customer_deposit": "read",
		"ap_bill": "read", "vendor_deposit": "read", "vendor": "read",
	},
	"Staf Pembelian": {
		"vendor": "create read update", "ap_bill": "create read submit",
		"vendor_deposit": "create read submit", "vendor_payment": "read", "payment_term": "read",
	},
	"Akuntan": {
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
		"customer_deposit": "read post void", "ap_bill": "read post void",
		"vendor_deposit": "read post void", "vendor_payment": "read post void",
		"opening_payable": "create read submit post void", "invoice_handover": "read void",
		"vendor": "read", "vendor_tax_invoice": "update", "vendor_withholding_certificate": "update",
	},
	// Every read but those over Users and Roles, and the Permission to approve every Source
	// Document. A read added later is not here: only ADMINISTRATOR holds it until an
	// Administrator ticks it or a migration completes the starting Roles (ADR 0020).
	"Pimpinan": {
		"account": "read", "account_mapping": "read", "bank_reconciliation": "read", "cash_account": "read",
		"cash_disbursement": "read approve", "cash_receipt": "read approve", "cash_transfer": "read approve",
		"company_settings": "read", "cost_center": "read", "credit_note": "read approve", "customer": "read",
		"customer_payment": "read approve", "customer_refund": "read approve", "financial_report": "read",
		"fiscal_period": "read", "item": "read", "journal_entry": "read", "manual_journal": "read approve",
		"opening_receivable": "read approve", "payment_term": "read", "sales_invoice": "read approve",
		"tax_code": "read", "withholding_certificate": "read", "customer_deposit": "read approve",
		"invoice_handover": "read", "ap_bill": "read approve", "vendor_deposit": "read approve",
		"vendor_payment": "read approve", "opening_payable": "read approve", "vendor": "read",
	},
}

func TestMigratingGivesEachStartingRoleItsPermissions(t *testing.T) {
	pool := testdb.New(t)

	for name, resources := range startingRoles {
		if got, want := rolePermissions(t, pool, name), permissionsFor(resources); !slices.Equal(got, want) {
			t.Errorf("%s = %v, want %v", name, got, want)
		}
	}
}

// Only a starting Role that is as its own migration left it is completed: not one an Administrator
// changed, saved or deleted, and not a Role of the Instance's own under the new name.
func TestMigratingCompletesOnlyTheStartingRolesNobodyChanged(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeCompletedRoles)
	mustExec(t, pool, `INSERT INTO core_role_permissions (role_id, permission_code)
		SELECT id, 'company_settings.update' FROM core_roles WHERE name = 'Akuntan'`)
	mustExec(t, pool, `DELETE FROM core_role_permissions WHERE permission_code = 'item.read'
		AND role_id = (SELECT id FROM core_roles WHERE name = 'Pimpinan')`)
	// An Administrator saved it as it was.
	mustExec(t, pool, `WITH saver AS (INSERT INTO core_users (email, name, password_hash, created_at)
			VALUES ('admin@jsm.co.id', 'Admin', 'x', now()) RETURNING id)
		UPDATE core_roles SET updated_by_user_id = saver.id, version = 2 FROM saver WHERE core_roles.name = 'Staf Penjualan'`)
	mustExec(t, pool, `DELETE FROM core_role_permissions WHERE role_id = (SELECT id FROM core_roles WHERE name = 'Staf Kas & Bank')`)
	mustExec(t, pool, `DELETE FROM core_roles WHERE name = 'Staf Kas & Bank'`)
	mustExec(t, pool, `WITH own AS (INSERT INTO core_roles (name) VALUES ('staf pembelian') RETURNING id)
		INSERT INTO core_role_permissions (role_id, permission_code) SELECT id, 'company_settings.read' FROM own`)
	before := everyRole(t, pool)

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	after := everyRole(t, pool)
	for _, name := range []string{"Akuntan", "Pimpinan", "Staf Penjualan", "staf pembelian"} {
		if after[name] != before[name] {
			t.Errorf("%s = %+v, want it as it was: %+v", name, after[name], before[name])
		}
	}
	for _, name := range []string{"Staf Kas & Bank", "Staf Pembelian"} {
		if role, found := after[name]; found {
			t.Errorf("%s = %+v, want no such Role", name, role)
		}
	}
}

// A completed Role is a new version, so that a Role form opened before the upgrade is refused, and
// no User is said to have written it.
func TestMigratingDownAndUpAgainGivesTheSameRoles(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	migrateTo(t, pool, beforeCompletedRoles)
	before := everyRole(t, pool)
	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	up := everyRole(t, pool)
	// Pimpinan is completed again once it can approve.
	for name, version := range map[string]int{"Akuntan": 2, "Pimpinan": 3, "Staf Penjualan": 2, "Staf Kas & Bank": 2} {
		if up[name].Version != version || up[name].Saved || !up[name].UpdatedAt.After(before[name].UpdatedAt) {
			t.Errorf("%s = %+v, want version %d, newer than %v, saved by nobody", name, up[name], version, before[name].UpdatedAt)
		}
	}

	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeCompletedRoles); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	down := everyRole(t, pool)
	if _, found := down["Staf Pembelian"]; found {
		t.Errorf("after down, Staf Pembelian is still there")
	}
	for name, role := range before {
		if down[name].Permissions != role.Permissions {
			t.Errorf("after down, %s = %s, want %s", name, down[name].Permissions, role.Permissions)
		}
	}

	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up again: %v", err)
	}
	again := everyRole(t, pool)
	for name, role := range up {
		if again[name].Permissions != role.Permissions {
			t.Errorf("up again, %s = %s, want %s", name, again[name].Permissions, role.Permissions)
		}
	}
	if len(again) != len(up) {
		t.Errorf("up again has %d Roles, want %d", len(again), len(up))
	}
}

func TestMigratingDownKeepsRolesChangedOrHeldSince(t *testing.T) {
	pool := testdb.NewEmpty(t)
	ctx := context.Background()
	if err := runMigrate(ctx, pool, []string{"up"}, io.Discard); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	// The Permissions to approve go with their own migration, which this test is not about.
	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeApprovals); err != nil {
		t.Fatalf("migrate down to before the approvals: %v", err)
	}
	mustExec(t, pool, `WITH holder AS (INSERT INTO core_users (email, name, password_hash, created_at)
			VALUES ('budi@jsm.co.id', 'Budi', 'x', now()) RETURNING id)
		INSERT INTO core_user_roles (user_id, role_id) SELECT holder.id, r.id FROM holder, core_roles r WHERE r.name = 'Staf Pembelian'`)
	mustExec(t, pool, `DELETE FROM core_role_permissions WHERE permission_code = 'vendor.read'
		AND role_id = (SELECT id FROM core_roles WHERE name = 'Pimpinan')`)
	before := everyRole(t, pool)

	if _, err := migrationsOf(t, pool).DownTo(ctx, beforeCompletedRoles); err != nil {
		t.Fatalf("migrate down: %v", err)
	}

	after := everyRole(t, pool)
	for _, name := range []string{"Staf Pembelian", "Pimpinan"} {
		if after[name] != before[name] {
			t.Errorf("%s = %+v, want it as it was: %+v", name, after[name], before[name])
		}
	}
}

type storedRole struct {
	Permissions string
	Version     int
	UpdatedAt   time.Time
	Saved       bool
}

// everyRole is every Role by its name.
func everyRole(t *testing.T, pool *pgxpool.Pool) map[string]storedRole {
	t.Helper()
	rows, err := pool.Query(context.Background(), `SELECT r.name,
			COALESCE(string_agg(rp.permission_code, ' ' ORDER BY rp.permission_code), ''),
			r.version, r.updated_at, r.updated_by_user_id IS NOT NULL
		FROM core_roles r LEFT JOIN core_role_permissions rp ON rp.role_id = r.id GROUP BY r.id`)
	if err != nil {
		t.Fatal(err)
	}
	roles := map[string]storedRole{}
	var name string
	var role storedRole
	_, err = pgx.ForEachRow(rows, []any{&name, &role.Permissions, &role.Version, &role.UpdatedAt, &role.Saved}, func() error {
		roles[name] = role
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return roles
}

func mustExec(t *testing.T, pool *pgxpool.Pool, sql string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql); err != nil {
		t.Fatal(err)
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
