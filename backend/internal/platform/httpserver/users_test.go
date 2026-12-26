package httpserver_test

import (
	"encoding/json"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

type user struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
	Roles []struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		IsSystem bool   `json:"is_system"`
	} `json:"roles"`
	IsActive    bool       `json:"is_active"`
	LastLoginAt *time.Time `json:"last_login_at"`
	Version     int        `json:"version"`
	UpdatedBy   *struct {
		Email string `json:"email"`
	} `json:"updated_by"`
	TemporaryPassword string `json:"temporary_password"`
}

func (u user) roleNames() []string {
	names := make([]string, 0, len(u.Roles))
	for _, r := range u.Roles {
		names = append(names, r.Name)
	}
	return names
}

type userPage struct {
	Items []user `json:"items"`
	Total int    `json:"total"`
}

func (p userPage) emails() []string {
	emails := make([]string, 0, len(p.Items))
	for _, u := range p.Items {
		emails = append(emails, u.Email)
	}
	return emails
}

func addUser(t *testing.T, baseURL string, admin *http.Cookie, name, email string, roleIDs ...string) user {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/users",
		map[string]any{"name": name, "email": email, "role_ids": roleIDs}, admin)
	if res.status != http.StatusCreated {
		t.Fatalf("add user %s: status %d, want 201; body %s", email, res.status, res.body)
	}
	var added user
	if err := json.Unmarshal(res.body, &added); err != nil {
		t.Fatalf("decode user %s: %v", res.body, err)
	}
	return added
}

func listUsers(t *testing.T, baseURL string, admin *http.Cookie, query string) userPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/users"+query, nil, admin)
	if res.status != http.StatusOK {
		t.Fatalf("list users %s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page userPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode users %s: %v", res.body, err)
	}
	return page
}

func loginWith(t *testing.T, baseURL, email, password string) *http.Cookie {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/auth/login", loginRequest{Email: email, Password: password})
	if res.status != http.StatusOK {
		t.Fatalf("login %s: status %d, want 200; body %s", email, res.status, res.body)
	}
	return res.cookie(t, sessionCookie)
}

func mustChangePassword(t *testing.T, baseURL string, cookie *http.Cookie) bool {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/me", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("/me status %d, want 200; body %s", res.status, res.body)
	}
	var me struct {
		MustChangePassword *bool `json:"must_change_password"`
	}
	if err := json.Unmarshal(res.body, &me); err != nil || me.MustChangePassword == nil {
		t.Fatalf("/me without must_change_password: %s", res.body)
	}
	return *me.MustChangePassword
}

const ownPassword = "kalimat sandi milik budi sendiri"

func replaceTemporaryPassword(t *testing.T, baseURL string, cookie *http.Cookie, temporary string) {
	t.Helper()
	res := call(t, http.MethodPut, baseURL+"/api/v1/me/password",
		map[string]any{"current_password": temporary, "new_password": ownPassword}, cookie)
	if res.status != http.StatusNoContent {
		t.Fatalf("change password: status %d, want 204; body %s", res.status, res.body)
	}
}

func TestANewUserLogsInWithTheTemporaryPasswordAndMustReplaceIt(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	sales := roleNamed(t, url, admin, "Staf Penjualan")

	res := call(t, http.MethodPost, url+"/api/v1/users",
		map[string]any{"name": "  Budi Santoso  ", "email": " Budi@jsm.co.id ", "role_ids": []string{sales.ID, sales.ID}}, admin)
	if res.status != http.StatusCreated {
		t.Fatalf("status %d body %s, want 201", res.status, res.body)
	}
	if got := res.header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	var added user
	if err := json.Unmarshal(res.body, &added); err != nil {
		t.Fatal(err)
	}
	if added.Name != "Budi Santoso" || added.Email != "Budi@jsm.co.id" || !added.IsActive || added.Version != 1 ||
		added.LastLoginAt != nil || !slices.Equal(added.roleNames(), []string{"Staf Penjualan"}) {
		t.Errorf("added = %+v, want trimmed, active, version 1, never logged in, one Role", added)
	}
	if added.UpdatedBy == nil || added.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %+v, want the administrator", added.UpdatedBy)
	}
	// 16 characters of 32, so 80 bits, none of them 0/O or 1/l/I, in groups that can be read out.
	if !regexp.MustCompile(`^[a-km-np-z2-9]{4}(-[a-km-np-z2-9]{4}){3}$`).MatchString(added.TemporaryPassword) {
		t.Errorf("temporary password %q, want four groups of four unambiguous characters", added.TemporaryPassword)
	}

	budi := loginWith(t, url, "budi@jsm.co.id", added.TemporaryPassword)
	if !mustChangePassword(t, url, budi) {
		t.Error("must_change_password = false for a new User")
	}
	if res := call(t, http.MethodGet, url+"/api/v1/customers", nil, budi); res.status != http.StatusForbidden || res.problemCode(t) != "PASSWORD_CHANGE_REQUIRED" {
		t.Errorf("before the change: status %d body %s, want 403 PASSWORD_CHANGE_REQUIRED", res.status, res.body)
	}

	replaceTemporaryPassword(t, url, budi, added.TemporaryPassword)

	if mustChangePassword(t, url, budi) {
		t.Error("must_change_password stays true after the change")
	}
	if res := call(t, http.MethodGet, url+"/api/v1/customers", nil, budi); res.status != http.StatusOK {
		t.Errorf("after the change: status %d body %s, want 200", res.status, res.body)
	}
	if mustChangePassword(t, url, admin) {
		t.Error("the administrator of Provisioning chose their password")
	}
}

func TestEveryKindOfGuardedOperationWaitsForTheTemporaryPassword(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	second := addUser(t, url, admin, "Rina", "rina@jsm.co.id", roleNamed(t, url, admin, "ADMINISTRATOR").ID)
	rina := loginWith(t, url, second.Email, second.TemporaryPassword)
	const none = "0190f1d2-0000-7000-8000-000000000000"
	operations := []struct{ method, path string }{
		{http.MethodGet, "/api/v1/cost-centers"},
		{http.MethodPost, "/api/v1/cost-centers"},
		{http.MethodPut, "/api/v1/cost-centers/" + none},
		{http.MethodDelete, "/api/v1/roles/" + none + "?version=1"},
		{http.MethodPost, "/api/v1/manual-journals/" + none + "/submit"},
		{http.MethodPost, "/api/v1/manual-journals/" + none + "/post"},
		{http.MethodPost, "/api/v1/manual-journals/" + none + "/void"},
		{http.MethodGet, "/api/v1/users"},
		{http.MethodPost, "/api/v1/users"},
	}

	for _, op := range operations {
		res := call(t, op.method, url+op.path, map[string]any{}, rina)
		if res.status != http.StatusForbidden || res.problemCode(t) != "PASSWORD_CHANGE_REQUIRED" {
			t.Errorf("before %s %s: status %d body %s, want 403 PASSWORD_CHANGE_REQUIRED", op.method, op.path, res.status, res.body)
		}
	}

	replaceTemporaryPassword(t, url, rina, second.TemporaryPassword)

	for _, op := range operations {
		if res := call(t, op.method, url+op.path, map[string]any{}, rina); res.status == http.StatusForbidden {
			t.Errorf("after %s %s: status 403 body %s", op.method, op.path, res.body)
		}
	}
}

func TestAUserWithATemporaryPasswordCanStillLogOut(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "Pimpinan").ID)
	budi := loginWith(t, url, added.Email, added.TemporaryPassword)

	if res := call(t, http.MethodPost, url+"/api/v1/auth/logout", nil, budi); res.status != http.StatusNoContent {
		t.Errorf("logout: status %d body %s, want 204", res.status, res.body)
	}
}

func TestEveryNewUserGetsAPasswordOfTheirOwnSaidOnlyOnce(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	role := roleNamed(t, url, admin, "ADMINISTRATOR").ID
	first := addUser(t, url, admin, "Ana", "ana@jsm.co.id", role)
	second := addUser(t, url, admin, "Beni", "beni@jsm.co.id", role)
	if first.TemporaryPassword == second.TemporaryPassword {
		t.Fatalf("both Users got %q", first.TemporaryPassword)
	}

	ana := call(t, http.MethodPost, url+"/api/v1/auth/login", loginRequest{Email: first.Email, Password: first.TemporaryPassword})
	cookie := ana.cookie(t, sessionCookie)
	for name, res := range map[string]response{
		"login": ana,
		"me":    call(t, http.MethodGet, url+"/api/v1/me", nil, cookie),
		"list":  call(t, http.MethodGet, url+"/api/v1/users", nil, admin),
		"role":  call(t, http.MethodGet, url+"/api/v1/roles/"+role, nil, admin),
	} {
		body := string(res.body)
		if res.status != http.StatusOK || strings.Contains(body, "temporary_password") ||
			strings.Contains(body, first.TemporaryPassword) || strings.Contains(body, second.TemporaryPassword) {
			t.Errorf("%s: status %d body %s, want no temporary password", name, res.status, body)
		}
	}
}

func TestAnEmailInUseIsRefusedIgnoringCaseAlsoWhenItsUserIsInactive(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	role := roleNamed(t, url, admin, "Pimpinan").ID
	addUser(t, url, admin, "Budi", "budi@jsm.co.id", role)
	if _, err := in.Pool.Exec(t.Context(), "UPDATE core_users SET is_active = false WHERE email = 'budi@jsm.co.id'"); err != nil {
		t.Fatal(err)
	}

	for name, email := range map[string]string{"the inactive User's": "BUDI@jsm.co.id", "the administrator's": strings.ToUpper(adminEmail)} {
		res := call(t, http.MethodPost, url+"/api/v1/users",
			map[string]any{"name": "Lain", "email": email, "role_ids": []string{role}}, admin)
		if message := res.fieldMessage(t, "email"); !strings.Contains(message, "sudah dipakai") {
			t.Errorf("%s email: %q, want it refused as used", name, message)
		}
	}
	if got := listUsers(t, url, admin, "").Total; got != 2 {
		t.Errorf("%d Users after the refusals, want 2", got)
	}
}

func TestAUserNeedsANameAPlainEmailAndARole(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	role := roleNamed(t, url, admin, "Pimpinan").ID
	const unknown = "0190f1d2-0000-7000-8000-000000000000"
	valid := func(change map[string]any) map[string]any {
		body := map[string]any{"name": "Budi", "email": "budi@jsm.co.id", "role_ids": []string{role}}
		for key, value := range change {
			body[key] = value
		}
		return body
	}

	cases := []struct {
		name        string
		body        map[string]any
		wantFields  []string
		wantMessage string
	}{
		{"blank name", valid(map[string]any{"name": "  "}), []string{"name"}, "wajib diisi"},
		{"name too long", valid(map[string]any{"name": strings.Repeat("é", 101)}), []string{"name"}, "100"},
		{"no email", valid(map[string]any{"email": ""}), []string{"email"}, "email"},
		{"email with a name", valid(map[string]any{"email": "Budi <budi@jsm.co.id>"}), []string{"email"}, "email"},
		{"no Role", valid(map[string]any{"role_ids": []string{}}), []string{"role_ids"}, "satu Role"},
		{"a Role that is not there", valid(map[string]any{"role_ids": []string{role, unknown}}), []string{"role_ids"}, "tidak ada"},
		{"every mistake at once", map[string]any{"name": "", "email": "x", "role_ids": []string{}}, []string{"email", "name", "role_ids"}, "wajib"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, url+"/api/v1/users", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
			if !strings.Contains(string(res.body), tc.wantMessage) {
				t.Errorf("body %s, want it to say %q", res.body, tc.wantMessage)
			}
		})
	}
	if got := listUsers(t, url, admin, "").Total; got != 1 {
		t.Errorf("%d Users after the refusals, want only the administrator", got)
	}
}

func TestUsersAreListedByNameWithRolesStatusAndLastLogin(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	sales := roleNamed(t, url, admin, "Staf Penjualan").ID
	cash := roleNamed(t, url, admin, "Staf Kas & Bank").ID
	zaki := addUser(t, url, admin, "Zaki", "zaki@jsm.co.id", sales, cash)
	addUser(t, url, admin, "ani", "ani@cabang.co.id", sales)
	if _, err := in.Pool.Exec(t.Context(), "UPDATE core_users SET is_active = false WHERE email = 'ani@cabang.co.id'"); err != nil {
		t.Fatal(err)
	}
	before := time.Now().Add(-time.Minute)

	all := listUsers(t, url, admin, "")
	// By name regardless of case: "Administrator JSM", "ani", "Zaki".
	if want := []string{adminEmail, "ani@cabang.co.id", "zaki@jsm.co.id"}; all.Total != 3 || !slices.Equal(all.emails(), want) {
		t.Fatalf("users = %v of %d, want %v", all.emails(), all.Total, want)
	}
	first := all.Items[0]
	if first.LastLoginAt == nil || first.LastLoginAt.Before(before) || first.UpdatedBy != nil ||
		!slices.Equal(first.roleNames(), []string{"ADMINISTRATOR"}) || !first.Roles[0].IsSystem {
		t.Errorf("administrator = %+v, want logged in, written by no User, the system Role", first)
	}
	if last := all.Items[2]; last.LastLoginAt != nil || !slices.Equal(last.roleNames(), []string{"Staf Kas & Bank", "Staf Penjualan"}) {
		t.Errorf("zaki = %+v, want never logged in, Roles ordered by name", last)
	}

	loginWith(t, url, zaki.Email, zaki.TemporaryPassword)
	if got := listUsers(t, url, admin, "?q=ZAKI").Items; len(got) != 1 || got[0].LastLoginAt == nil {
		t.Errorf("after logging in: %+v, want zaki with a last login", got)
	}

	for query, want := range map[string][]string{
		"?is_active=false":         {"ani@cabang.co.id"},
		"?is_active=true":          {adminEmail, "zaki@jsm.co.id"},
		"?q=cabang":                {"ani@cabang.co.id"},
		"?q=istrator+j":            {adminEmail},
		"?q=cabang&is_active=true": {},
		"?page=2&page_size=2":      {"zaki@jsm.co.id"},
		"?q=%25":                   {},
	} {
		page := listUsers(t, url, admin, query)
		if !slices.Equal(page.emails(), want) {
			t.Errorf("%s: %v, want %v", query, page.emails(), want)
		}
		if query == "?page=2&page_size=2" && page.Total != 3 {
			t.Errorf("%s: total %d, want 3", query, page.Total)
		}
	}
}

func TestOnlyTheAdministratorReachesUsers(t *testing.T) {
	in := newInstance(t)
	url := in.srv.URL
	grantUser(t, in.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"company_settings.read", "account.read"}})
	other := loginAs(t, url, "akuntan@jsm.co.id")

	for name, res := range map[string]response{
		"list": call(t, http.MethodGet, url+"/api/v1/users", nil, other),
		"add": call(t, http.MethodPost, url+"/api/v1/users",
			map[string]any{"name": "X", "email": "x@jsm.co.id", "role_ids": []string{}}, other),
	} {
		if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
			t.Errorf("%s: status %d body %s, want 403", name, res.status, res.body)
		}
	}
}
