package httpserver_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
)

// grantUser creates a User with the admin's password holding one Role per entry in roles,
// each Role granting the listed Permissions. Slice 0 has no User management API, so
// this is test setup only; every assertion goes through HTTP.
func grantUser(t *testing.T, pool *pgxpool.Pool, email string, roles map[string][]string) {
	t.Helper()
	ctx := context.Background()
	var userID string
	err := pool.QueryRow(ctx, `INSERT INTO core_users (email, name, password_hash, created_at)
		SELECT $1, $1, password_hash, now() FROM core_users WHERE email = $2 RETURNING id`, email, adminEmail).Scan(&userID)
	if err != nil {
		t.Fatalf("create user %s: %v", email, err)
	}
	for name, permissions := range roles {
		var roleID string
		if err := pool.QueryRow(ctx, "INSERT INTO core_roles (name) VALUES ($1) RETURNING id", name).Scan(&roleID); err != nil {
			t.Fatalf("create role %s: %v", name, err)
		}
		for _, p := range permissions {
			if _, err := pool.Exec(ctx, "INSERT INTO core_role_permissions (role_id, permission_code) VALUES ($1, $2)", roleID, p); err != nil {
				t.Fatalf("grant %s to %s: %v", p, name, err)
			}
		}
		if _, err := pool.Exec(ctx, "INSERT INTO core_user_roles (user_id, role_id) VALUES ($1, $2)", userID, roleID); err != nil {
			t.Fatalf("assign %s: %v", name, err)
		}
	}
}

func loginAs(t *testing.T, baseURL, email string) *http.Cookie {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/auth/login", loginRequest{Email: email, Password: adminPassword})
	if res.status != http.StatusOK {
		t.Fatalf("login %s: status %d, want 200; body %s", email, res.status, res.body)
	}
	return res.cookie(t, sessionCookie)
}

type meWithPermissions struct {
	Email       string   `json:"email"`
	Permissions []string `json:"permissions"`
}

func permissionsOf(t *testing.T, baseURL string, cookie *http.Cookie) []string {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/me", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("/me status %d, want 200", res.status)
	}
	var current meWithPermissions
	if err := json.Unmarshal(res.body, &current); err != nil {
		t.Fatal(err)
	}
	slices.Sort(current.Permissions)
	return current.Permissions
}

func TestMeNamesTheRolesOfTheUserInOrder(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "keuangan@jsm.co.id", map[string][]string{
		"penyunting": {"company_settings.update"},
		"Pembaca":    {"company_settings.read"},
	})
	srv := in.srv
	rolesOf := func(cookie *http.Cookie) []string {
		t.Helper()
		res := call(t, http.MethodGet, srv.URL+"/api/v1/me", nil, cookie)
		if res.status != http.StatusOK {
			t.Fatalf("/me status %d, want 200; body %s", res.status, res.body)
		}
		var current struct {
			Roles []struct {
				Name     string `json:"name"`
				IsSystem bool   `json:"is_system"`
			} `json:"roles"`
		}
		if err := json.Unmarshal(res.body, &current); err != nil {
			t.Fatal(err)
		}
		names := []string{}
		for _, role := range current.Roles {
			names = append(names, fmt.Sprintf("%s:%t", role.Name, role.IsSystem))
		}
		return names
	}

	if got := rolesOf(in.admin); !slices.Equal(got, []string{"ADMINISTRATOR:true"}) {
		t.Errorf("admin roles = %v, want the system Role", got)
	}
	want := []string{"Pembaca:false", "penyunting:false"}
	if got := rolesOf(loginAs(t, srv.URL, "keuangan@jsm.co.id")); !slices.Equal(got, want) {
		t.Errorf("two-role User roles = %v, want %v", got, want)
	}
}

type companySettings struct {
	LegalName                  string  `json:"legal_name"`
	NPWP                       string  `json:"npwp"`
	NITKU                      *string `json:"nitku"`
	Address                    string  `json:"address"`
	PaymentInstructions        *string `json:"payment_instructions"`
	SignatoryName              *string `json:"signatory_name"`
	SignatoryTitle             *string `json:"signatory_title"`
	SigningCity                *string `json:"signing_city"`
	Phone                      *string `json:"phone"`
	Email                      *string `json:"email"`
	BaseCurrencyCode           string  `json:"base_currency_code"`
	FiscalYearStartMonth       int     `json:"fiscal_year_start_month"`
	FiscalYearStartMonthLocked bool    `json:"fiscal_year_start_month_locked"`
	Version                    int     `json:"version"`
	UpdatedAt                  string  `json:"updated_at"`
	UpdatedBy                  *struct {
		Email string `json:"email"`
		Name  string `json:"name"`
	} `json:"updated_by"`
}

func TestAdminSeesTheProvisionedCompanySettings(t *testing.T) {
	in := newInstance(t)
	srv := in.srv

	res := call(t, http.MethodGet, srv.URL+"/api/v1/company-settings", nil, in.admin)

	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", res.status, res.body)
	}
	var got companySettings
	if err := json.Unmarshal(res.body, &got); err != nil {
		t.Fatal(err)
	}
	if got.LegalName != "PT Jaya Sentosa Makmur" || got.NPWP != "0123456789012345" || got.BaseCurrencyCode != "IDR" ||
		got.NITKU != nil || got.Address != "" || got.Version != 1 || got.UpdatedAt == "" || got.UpdatedBy != nil {
		t.Fatalf("company settings = %s, want the provisioned values, version 1, no updated_by", res.body)
	}
}

func TestCompanySettingsRequireTheReadPermission(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := in.srv

	res := call(t, http.MethodGet, srv.URL+"/api/v1/company-settings", nil, loginAs(t, srv.URL, "gudang@jsm.co.id"))
	if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
		t.Errorf("without company_settings.read: status %d body %s, want 403 PERMISSION_DENIED", res.status, res.body)
	}

	res = call(t, http.MethodGet, srv.URL+"/api/v1/company-settings", nil)
	if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Errorf("without a Session: status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
}

func TestMeListsTheEffectivePermissionsOfAllRoles(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "keuangan@jsm.co.id", map[string][]string{
		"Pembaca":    {"company_settings.read"},
		"Penyunting": {"company_settings.update"},
	})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := in.srv
	both := []string{"company_settings.read", "company_settings.update"}
	catalog, err := httpapi.PermissionCatalog()
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(catalog)

	if got := permissionsOf(t, srv.URL, in.admin); !slices.Equal(got, catalog) {
		t.Errorf("admin permissions = %v, want the whole catalog %v", got, catalog)
	}
	if got := permissionsOf(t, srv.URL, loginAs(t, srv.URL, "keuangan@jsm.co.id")); !slices.Equal(got, both) {
		t.Errorf("two-role User permissions = %v, want the union %v", got, both)
	}
	if got := permissionsOf(t, srv.URL, loginAs(t, srv.URL, "gudang@jsm.co.id")); len(got) != 0 {
		t.Errorf("User without permissions got %v, want an empty list", got)
	}
}
