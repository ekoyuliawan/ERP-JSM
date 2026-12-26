package main

import (
	"bytes"
	"context"
	"errors"
	"maps"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

const adminPassword = "kata-sandi-admin-yang-panjang"

func provisionArgs(overrides ...string) []string {
	args := map[string]string{
		"--legal-name":    "PT Jaya Sentosa Makmur",
		"--npwp":          "0123456789012345",
		"--nitku":         "0123456789012345000000",
		"--base-currency": "IDR",
		"--admin-email":   "admin@jsm.co.id",
	}
	for i := 0; i+1 < len(overrides); i += 2 {
		args[overrides[i]] = overrides[i+1]
	}
	out := make([]string, 0, 2*len(args))
	for flag, value := range args {
		out = append(out, flag+"="+value)
	}
	return out
}

func provision(t *testing.T, pool *pgxpool.Pool, args []string, password string) error {
	t.Helper()
	return runProvision(context.Background(), pool, args, strings.NewReader(password+"\n"), &bytes.Buffer{})
}

func countRows(t *testing.T, pool *pgxpool.Pool) map[string]int {
	t.Helper()
	counts := map[string]int{}
	// Only what Provisioning writes: the migrations bring Roles of their own.
	for table, query := range map[string]string{
		"core_company_settings": "SELECT count(*) FROM core_company_settings",
		"core_roles":            "SELECT count(*) FROM core_roles WHERE is_system",
		"core_role_permissions": `SELECT count(*) FROM core_role_permissions rp
			JOIN core_roles r ON r.id = rp.role_id WHERE r.is_system`,
		"core_users":      "SELECT count(*) FROM core_users",
		"core_user_roles": "SELECT count(*) FROM core_user_roles",
	} {
		var n int
		if err := pool.QueryRow(context.Background(), query).Scan(&n); err != nil {
			t.Fatal(err)
		}
		counts[table] = n
	}
	return counts
}

func assertNothingProvisioned(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	for table, n := range countRows(t, pool) {
		if n != 0 {
			t.Errorf("%s has %d rows, want 0: a failed provision must leave nothing behind", table, n)
		}
	}
}

func TestProvisionSetsUpTheInstanceOnce(t *testing.T) {
	pool := testdb.New(t)

	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("first provision: %v", err)
	}
	catalog, err := httpapi.PermissionCatalog()
	if err != nil {
		t.Fatal(err)
	}
	// The ADMINISTRATOR Role holds the entire catalog the contract defines.
	want := map[string]int{
		"core_company_settings": 1, "core_roles": 1, "core_role_permissions": len(catalog),
		"core_users": 1, "core_user_roles": 1,
	}
	if got := countRows(t, pool); !maps.Equal(got, want) {
		t.Fatalf("rows after provision = %v, want %v", got, want)
	}

	err = provision(t, pool, provisionArgs("--legal-name", "PT Lain", "--admin-email", "lain@jsm.co.id"), adminPassword)
	if !errors.Is(err, core.ErrAlreadyProvisioned) {
		t.Fatalf("second provision error = %v, want ErrAlreadyProvisioned", err)
	}
	if got := countRows(t, pool); !maps.Equal(got, want) {
		t.Fatalf("rows after rejected provision = %v, want unchanged %v", got, want)
	}
	var legalName string
	if err := pool.QueryRow(context.Background(), "SELECT legal_name FROM core_company_settings").Scan(&legalName); err != nil {
		t.Fatal(err)
	}
	if legalName != "PT Jaya Sentosa Makmur" {
		t.Fatalf("legal name = %q, a rejected provision must not overwrite Company Settings", legalName)
	}
}

func TestProvisionNamesTheAdministrator(t *testing.T) {
	longEmail := strings.Repeat("a", 60) + "@" + strings.Repeat("b", 50) + ".co.id"
	tests := []struct {
		name string
		args []string
		want string
	}{
		{"with --admin-name, without edge spaces", provisionArgs("--admin-name", "  Siti Aminah "), "Siti Aminah"},
		{"without it, the email", provisionArgs(), "admin@jsm.co.id"},
		{"an email too long for a name is cut", provisionArgs("--admin-email", longEmail), longEmail[:100]},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.New(t)
			if err := provision(t, pool, tt.args, adminPassword); err != nil {
				t.Fatalf("provision: %v", err)
			}
			var got string
			if err := pool.QueryRow(context.Background(), "SELECT name FROM core_users").Scan(&got); err != nil {
				t.Fatal(err)
			}
			if got != tt.want {
				t.Errorf("name = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestProvisionIsAtomic(t *testing.T) {
	t.Run("invalid input writes nothing", func(t *testing.T) {
		pool := testdb.New(t)
		if err := provision(t, pool, provisionArgs("--admin-email", "bukan-email"), adminPassword); err == nil {
			t.Fatal("provision with an invalid email must fail")
		}
		assertNothingProvisioned(t, pool)
	})

	t.Run("a failure after Company Settings is written rolls everything back", func(t *testing.T) {
		pool := testdb.New(t)
		// The admin email is already taken, so the transaction fails on its last insert,
		// after Company Settings and the ADMINISTRATOR role were written.
		_, err := pool.Exec(context.Background(),
			"INSERT INTO core_users (email, name, password_hash, created_at) VALUES ('ADMIN@jsm.co.id', 'Lama', 'x', now())")
		if err != nil {
			t.Fatal(err)
		}
		if err := provision(t, pool, provisionArgs(), adminPassword); err == nil {
			t.Fatal("provision must fail when the admin email is taken")
		}
		counts := countRows(t, pool)
		if counts["core_company_settings"] != 0 || counts["core_roles"] != 0 || counts["core_role_permissions"] != 0 {
			t.Fatalf("rows after failed provision = %v, want no Company Settings or roles", counts)
		}
	})
}

func TestProvisionValidatesInput(t *testing.T) {
	pool := testdb.New(t)
	tests := []struct {
		name     string
		args     []string
		password string
		field    string
	}{
		{"NPWP must be 16 digits", provisionArgs("--npwp", "012345678901234"), adminPassword, "npwp"},
		{"NPWP must be numeric", provisionArgs("--npwp", "01.234.567.8-901.234"), adminPassword, "npwp"},
		{"NITKU must be 22 digits", provisionArgs("--nitku", "0123456789012345"), adminPassword, "nitku"},
		{"Base Currency must be ISO 4217", provisionArgs("--base-currency", "ABC"), adminPassword, "base_currency_code"},
		{"Base Currency must be a currency, not gold", provisionArgs("--base-currency", "XAU"), adminPassword, "base_currency_code"},
		{"admin email must be an address", provisionArgs("--admin-email", "Admin <admin@jsm.co.id>"), adminPassword, "admin_email"},
		{"admin name allows at most 100 characters", provisionArgs("--admin-name", strings.Repeat("a", 101)), adminPassword, "admin_name"},
		{"legal name is required", provisionArgs("--legal-name", " "), adminPassword, "legal_name"},
		{"password needs 12 characters", provisionArgs(), "sebelas-kar", "admin_password"},
		{"password allows at most 128 characters", provisionArgs(), strings.Repeat("a", 129), "admin_password"},
		{"password must not be a common one", provisionArgs(), "PasswordPassword", "admin_password"},
		{"password must not be the email", provisionArgs(), "Admin@JSM.co.id", "admin_password"},
		{"password must not be the name", provisionArgs("--admin-name", "Siti Aminah Lubis"), "siti aminah lubis", "admin_password"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := provision(t, pool, tt.args, tt.password)
			validation, ok := errors.AsType[*core.ValidationError](err)
			if !ok {
				t.Fatalf("error = %v, want a ValidationError", err)
			}
			if len(validation.Fields) != 1 || validation.Fields[0].Field != tt.field {
				t.Fatalf("invalid fields = %+v, want only %q", validation.Fields, tt.field)
			}
		})
	}
	assertNothingProvisioned(t, pool)

	if err := provision(t, pool, provisionArgs("--nitku", ""), strings.Repeat("é", 128)); err != nil {
		t.Fatalf("NITKU is optional and 128 multibyte characters is a valid password, got: %v", err)
	}
}

func TestProvisionNeverTakesThePasswordFromArguments(t *testing.T) {
	pool := testdb.New(t)
	args := append(provisionArgs(), "--admin-password="+adminPassword)
	if err := runProvision(context.Background(), pool, args, strings.NewReader(""), &bytes.Buffer{}); err == nil {
		t.Fatal("a password flag must be rejected")
	}
	assertNothingProvisioned(t, pool)
}
