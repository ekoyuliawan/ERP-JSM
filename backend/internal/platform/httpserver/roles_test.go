package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
)

type role struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	IsSystem    bool     `json:"is_system"`
	UserCount   int      `json:"user_count"`
	Version     int      `json:"version"`
	Permissions []string `json:"permissions"`
	UpdatedBy   *struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

func (r response) role(t *testing.T) role {
	t.Helper()
	var got role
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode role %s: %v", r.body, err)
	}
	return got
}

// listed is permissions as the API wants them: a list, empty when there are none.
func listed(permissions []string) []string {
	if permissions == nil {
		return []string{}
	}
	return permissions
}

func createRole(t *testing.T, baseURL string, cookie *http.Cookie, name string, permissions ...string) role {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/roles",
		map[string]any{"name": name, "permissions": listed(permissions)}, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create role %s: status %d, want 201; body %s", name, res.status, res.body)
	}
	return res.role(t)
}

func listRoles(t *testing.T, baseURL string, cookie *http.Cookie) []role {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/roles", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list roles: status %d, want 200; body %s", res.status, res.body)
	}
	var list struct {
		Items []role `json:"items"`
	}
	if err := json.Unmarshal(res.body, &list); err != nil {
		t.Fatalf("decode roles %s: %v", res.body, err)
	}
	return list.Items
}

func roleNamed(t *testing.T, baseURL string, cookie *http.Cookie, name string) role {
	t.Helper()
	for _, r := range listRoles(t, baseURL, cookie) {
		if r.Name == name {
			return r
		}
	}
	t.Fatalf("no role %q", name)
	return role{}
}

func readRole(t *testing.T, baseURL string, cookie *http.Cookie, id string) role {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/roles/"+id, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("read role: status %d, want 200; body %s", res.status, res.body)
	}
	return res.role(t)
}

func updateRole(t *testing.T, baseURL string, cookie *http.Cookie, id, name string, version int, permissions ...string) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/roles/"+id,
		map[string]any{"name": name, "version": version, "permissions": listed(permissions)}, cookie)
}

func deleteRole(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) response {
	t.Helper()
	return call(t, http.MethodDelete, baseURL+"/api/v1/roles/"+id+"?version="+strconv.Itoa(version), nil, cookie)
}

func TestAdministratorCreatesChangesAndDeletesARole(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin

	created := createRole(t, url, admin, "  Kasir  ", "cash_receipt.submit", "cash_receipt.read", "cash_receipt.read")

	if created.Name != "Kasir" || created.Version != 1 || created.IsSystem || created.UserCount != 0 {
		t.Errorf("created = %+v, want trimmed, version 1, used by nobody", created)
	}
	if want := []string{"cash_receipt.read", "cash_receipt.submit"}; !slices.Equal(created.Permissions, want) {
		t.Errorf("permissions = %v, want %v", created.Permissions, want)
	}
	if created.UpdatedBy == nil || created.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %+v, want the administrator", created.UpdatedBy)
	}

	res := updateRole(t, url, admin, created.ID, "Kasir Utama", 1, "cash_disbursement.read")
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d body %s, want 200", res.status, res.body)
	}
	saved := readRole(t, url, admin, created.ID)
	if saved.Name != "Kasir Utama" || saved.Version != 2 || !slices.Equal(saved.Permissions, []string{"cash_disbursement.read"}) {
		t.Errorf("saved = %+v, want renamed, version 2, the permissions replaced", saved)
	}

	// The name of a Role is free to be kept in another case.
	if res := updateRole(t, url, admin, created.ID, "KASIR UTAMA", 2); res.status != http.StatusOK {
		t.Fatalf("recase own name: status %d body %s, want 200", res.status, res.body)
	}
	if res := deleteRole(t, url, admin, created.ID, 3); res.status != http.StatusNoContent {
		t.Fatalf("delete: status %d body %s, want 204", res.status, res.body)
	}
	if res := call(t, http.MethodGet, url+"/api/v1/roles/"+created.ID, nil, admin); res.status != http.StatusNotFound {
		t.Errorf("read after delete: status %d, want 404", res.status)
	}
}

func TestTheStartingRolesAreThereAndSaveAgainAsTheyAre(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin

	var names []string
	for _, listed := range listRoles(t, url, admin) {
		names = append(names, listed.Name)
		if listed.IsSystem {
			continue
		}
		detail := readRole(t, url, admin, listed.ID)
		if detail.UpdatedBy != nil || len(detail.Permissions) == 0 {
			t.Errorf("%s = %+v, want permissions written by the migration", detail.Name, detail)
		}
		res := updateRole(t, url, admin, listed.ID, detail.Name, detail.Version, detail.Permissions...)
		if res.status != http.StatusOK {
			t.Errorf("save %s again: status %d body %s, want 200", detail.Name, res.status, res.body)
		}
	}

	want := []string{"ADMINISTRATOR", "Akuntan", "Pimpinan", "Staf Kas & Bank", "Staf Pembelian", "Staf Penjualan"}
	if !slices.Equal(names, want) {
		t.Errorf("roles = %v, want %v", names, want)
	}
}

func TestARoleNeedsAUniqueNameAndPermissionsItMayHold(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	createRole(t, url, admin, "Kasir", "cash_receipt.read")

	cases := []struct {
		name        string
		body        map[string]any
		wantFields  []string
		wantMessage string
	}{
		{"blank name", map[string]any{"name": "  ", "permissions": []string{}}, []string{"name"}, "wajib diisi"},
		{"name too long", map[string]any{"name": strings.Repeat("é", 101), "permissions": []string{}}, []string{"name"}, "100"},
		{"name taken, ignoring case", map[string]any{"name": "kASIR", "permissions": []string{}}, []string{"name"}, "sudah dipakai"},
		{"the system role's name", map[string]any{"name": "Administrator", "permissions": []string{}}, []string{"name"}, "sudah dipakai"},
		{"without the read it needs", map[string]any{"name": "A", "permissions": []string{"cash_receipt.submit"}}, []string{"permissions"}, "cash_receipt.read"},
		{"faktur pajak without reading invoices", map[string]any{"name": "B", "permissions": []string{"faktur_pajak.update"}}, []string{"permissions"}, "sales_invoice.read"},
		{"vendor tax invoice without reading bills", map[string]any{"name": "G", "permissions": []string{"vendor_tax_invoice.update"}}, []string{"permissions"}, "ap_bill.read"},
		{"bukti potong vendor without reading bills", map[string]any{"name": "H", "permissions": []string{"vendor_withholding_certificate.update"}}, []string{"permissions"}, "ap_bill.read"},
		{"over users", map[string]any{"name": "C", "permissions": []string{"user.read"}}, []string{"permissions"}, "Administrator"},
		{"over roles", map[string]any{"name": "D", "permissions": []string{"role.read", "role.update"}}, []string{"permissions"}, "Administrator"},
		{"outside the catalog", map[string]any{"name": "E", "permissions": []string{"gudang.read"}}, []string{"permissions"}, "tidak dikenal"},
		{"without permissions", map[string]any{"name": "F"}, []string{"permissions"}, "wajib diisi"},
		{"every mistake at once", map[string]any{"name": "", "permissions": []string{"item.update"}}, []string{"name", "permissions"}, "item.read"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, url+"/api/v1/roles", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
			if !strings.Contains(string(res.body), tc.wantMessage) {
				t.Errorf("body %s, want it to say %q", res.body, tc.wantMessage)
			}
		})
	}

	if got := len(listRoles(t, url, admin)); got != 7 {
		t.Errorf("%d roles after the refusals, want only the 7 there were", got)
	}
}

func TestARefusedChangeLeavesTheRoleAsItWas(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	kasir := createRole(t, url, admin, "Kasir", "cash_receipt.read")
	createRole(t, url, admin, "Gudang")

	taken := updateRole(t, url, admin, kasir.ID, "gudang", 1, "cash_receipt.read")
	if got := taken.invalidFields(t); !slices.Equal(got, []string{"name"}) {
		t.Errorf("taken name: fields %v, want name", got)
	}
	unreadable := updateRole(t, url, admin, kasir.ID, "Kasir", 1, "cash_receipt.create")
	if got := unreadable.invalidFields(t); !slices.Equal(got, []string{"permissions"}) {
		t.Errorf("create without read: fields %v, want permissions", got)
	}

	// A change that leaves the list out must not take every Permission away.
	without := call(t, http.MethodPut, url+"/api/v1/roles/"+kasir.ID, map[string]any{"name": "Kasir", "version": 1}, admin)
	if got := without.invalidFields(t); !slices.Equal(got, []string{"permissions"}) {
		t.Errorf("without permissions: fields %v, want permissions; body %s", got, without.body)
	}

	after := readRole(t, url, admin, kasir.ID)
	if after.Name != "Kasir" || after.Version != 1 || !slices.Equal(after.Permissions, []string{"cash_receipt.read"}) {
		t.Errorf("after refusals = %+v, want unchanged", after)
	}
}

func TestAStaleVersionOfARoleIsRefused(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	kasir := createRole(t, url, admin, "Kasir")
	if res := updateRole(t, url, admin, kasir.ID, "Kasir", 1, "item.read"); res.status != http.StatusOK {
		t.Fatalf("first change: %d %s", res.status, res.body)
	}

	for name, res := range map[string]response{
		"change": updateRole(t, url, admin, kasir.ID, "Kasir Lama", 1),
		"delete": deleteRole(t, url, admin, kasir.ID, 1),
	} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s on a stale version: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}
	if after := readRole(t, url, admin, kasir.ID); after.Name != "Kasir" || after.Version != 2 {
		t.Errorf("after = %+v, want unchanged", after)
	}
}

func TestTheAdministratorRoleCannotChangeOrBeDeleted(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	system := roleNamed(t, url, admin, "ADMINISTRATOR")
	if !system.IsSystem || system.UserCount != 1 {
		t.Fatalf("ADMINISTRATOR = %+v, want the system role of the one User", system)
	}
	held := len(readRole(t, url, admin, system.ID).Permissions)

	for name, res := range map[string]response{
		"change": updateRole(t, url, admin, system.ID, "Superuser", system.Version),
		"delete": deleteRole(t, url, admin, system.ID, system.Version),
	} {
		if got := res.invalidFields(t); !slices.Equal(got, []string{"role"}) {
			t.Errorf("%s: fields %v, want role", name, got)
		}
	}
	if after := readRole(t, url, admin, system.ID); after.Name != "ADMINISTRATOR" || len(after.Permissions) != held {
		t.Errorf("after = %+v, want unchanged", after)
	}
}

func TestARoleInUseCannotBeDeletedEvenByAnInactiveUser(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	grantUser(t, in.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {"cash_receipt.read"}})
	if _, err := in.Pool.Exec(t.Context(), "UPDATE core_users SET is_active = false WHERE email = 'kasir@jsm.co.id'"); err != nil {
		t.Fatal(err)
	}
	kasir := roleNamed(t, url, admin, "Kasir")
	if kasir.UserCount != 1 {
		t.Errorf("user count = %d, want the inactive User counted", kasir.UserCount)
	}

	res := deleteRole(t, url, admin, kasir.ID, kasir.Version)

	if message := res.fieldMessage(t, "role"); !strings.Contains(message, "1 User") {
		t.Errorf("message = %q, want it to name how many Users hold the role", message)
	}
	readRole(t, url, admin, kasir.ID)
}

func TestAUserLosesWhatTheirRoleNoLongerHoldsOnTheNextRequest(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	grantUser(t, in.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {"cost_center.read"}})
	kasir := loginAs(t, url, "kasir@jsm.co.id")
	if res := call(t, http.MethodGet, url+"/api/v1/cost-centers", nil, kasir); res.status != http.StatusOK {
		t.Fatalf("before: status %d, want 200", res.status)
	}
	held := roleNamed(t, url, admin, "Kasir")

	if res := updateRole(t, url, admin, held.ID, "Kasir", held.Version); res.status != http.StatusOK {
		t.Fatalf("take the permission: %d %s", res.status, res.body)
	}

	if res := call(t, http.MethodGet, url+"/api/v1/cost-centers", nil, kasir); res.status != http.StatusForbidden {
		t.Errorf("after: status %d, want 403", res.status)
	}
}

func TestOnlyTheAdministratorReachesRoles(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	grantUser(t, in.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"company_settings.read", "account.read"}})
	other := loginAs(t, url, "akuntan@jsm.co.id")
	kasir := createRole(t, url, admin, "Kasir")

	for name, res := range map[string]response{
		"list":   call(t, http.MethodGet, url+"/api/v1/roles", nil, other),
		"read":   call(t, http.MethodGet, url+"/api/v1/roles/"+kasir.ID, nil, other),
		"create": call(t, http.MethodPost, url+"/api/v1/roles", map[string]any{"name": "X", "permissions": []string{}}, other),
		"change": updateRole(t, url, other, kasir.ID, "Y", 1),
		"delete": deleteRole(t, url, other, kasir.ID, 1),
	} {
		if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
			t.Errorf("%s: status %d body %s, want 403", name, res.status, res.body)
		}
	}
}
