package httpserver_test

import (
	"bytes"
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
		{http.MethodPut, "/api/v1/users/" + none},
		{http.MethodPost, "/api/v1/users/" + none + "/reset-password"},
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
		"change": call(t, http.MethodPut, url+"/api/v1/users/"+listUsers(t, url, in.admin, "").Items[0].ID,
			map[string]any{"name": "X", "email": "x@jsm.co.id", "role_ids": []string{}, "is_active": false, "version": 1}, other),
		"reset": call(t, http.MethodPost, url+"/api/v1/users/"+listUsers(t, url, in.admin, "").Items[0].ID+"/reset-password",
			map[string]any{"version": 1}, other),
	} {
		if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
			t.Errorf("%s: status %d body %s, want 403", name, res.status, res.body)
		}
	}
}

const noSuchUser = "0190f1d2-0000-7000-8000-000000000000"

// userChange is the change that leaves u as it is, with edit applied to it.
func userChange(u user, edit map[string]any) map[string]any {
	roleIDs := make([]string, 0, len(u.Roles))
	for _, r := range u.Roles {
		roleIDs = append(roleIDs, r.ID)
	}
	change := map[string]any{"name": u.Name, "email": u.Email, "role_ids": roleIDs, "is_active": u.IsActive, "version": u.Version}
	for key, value := range edit {
		change[key] = value
	}
	return change
}

func changeUser(t *testing.T, baseURL string, admin *http.Cookie, id string, change map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/users/"+id, change, admin)
}

func (r response) user(t *testing.T) user {
	t.Helper()
	if r.status != http.StatusOK {
		t.Fatalf("status %d body %s, want 200", r.status, r.body)
	}
	var u user
	if err := json.Unmarshal(r.body, &u); err != nil {
		t.Fatalf("decode user %s: %v", r.body, err)
	}
	return u
}

func resetPassword(t *testing.T, baseURL string, admin *http.Cookie, id string, version int) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/users/"+id+"/reset-password", map[string]any{"version": version}, admin)
}

func loginStatus(t *testing.T, baseURL, email, password string) int {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/auth/login", loginRequest{Email: email, Password: password}).status
}

func meStatus(t *testing.T, baseURL string, cookie *http.Cookie) int {
	t.Helper()
	return call(t, http.MethodGet, baseURL+"/api/v1/me", nil, cookie).status
}

// lockOut gives the wrong password until the User is locked out.
func lockOut(t *testing.T, baseURL, email string) {
	t.Helper()
	for range 5 {
		loginStatus(t, baseURL, email, "password-yang-salah")
	}
}

// theAdministrator is the User of Provisioning, as the list reads them.
func theAdministrator(t *testing.T, baseURL string, admin *http.Cookie) user {
	t.Helper()
	found := listUsers(t, baseURL, admin, "?q="+adminEmail).Items
	if len(found) != 1 {
		t.Fatalf("users %s: %+v", adminEmail, found)
	}
	return found[0]
}

func TestTheAdministratorChangesANameEmailAndRoles(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	sales := roleNamed(t, url, admin, "Staf Penjualan").ID
	cash := roleNamed(t, url, admin, "Staf Kas & Bank").ID
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", sales)
	budi := loginWith(t, url, added.Email, added.TemporaryPassword)

	res := changeUser(t, url, admin, added.ID, userChange(added, map[string]any{
		"name": "  Budi Santoso ", "email": " Budi.S@jsm.co.id ", "role_ids": []string{cash, sales, cash},
	}))

	if got := res.header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	changed := res.user(t)
	if changed.Name != "Budi Santoso" || changed.Email != "Budi.S@jsm.co.id" || !changed.IsActive || changed.Version != 2 ||
		!slices.Equal(changed.roleNames(), []string{"Staf Kas & Bank", "Staf Penjualan"}) ||
		changed.UpdatedBy == nil || changed.UpdatedBy.Email != adminEmail {
		t.Errorf("changed = %+v, want the new name, email and Roles, version 2, changed by the administrator", changed)
	}
	if strings.Contains(string(res.body), "temporary_password") {
		t.Errorf("body %s, want no temporary password", res.body)
	}
	if status := meStatus(t, url, budi); status != http.StatusOK {
		t.Errorf("Session after a change of email: status %d, want 200", status)
	}
	if status := loginStatus(t, url, "budi.s@jsm.co.id", added.TemporaryPassword); status != http.StatusOK {
		t.Errorf("login with the new email: status %d, want 200", status)
	}
	if status := loginStatus(t, url, added.Email, added.TemporaryPassword); status != http.StatusUnauthorized {
		t.Errorf("login with the old email: status %d, want 401", status)
	}
}

func TestAChangeOfAUserFollowsTheRulesOfANewOne(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	role := roleNamed(t, url, admin, "Pimpinan").ID
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", role)

	cases := []struct {
		name        string
		edit        map[string]any
		wantFields  []string
		wantMessage string
	}{
		{"blank name", map[string]any{"name": " "}, []string{"name"}, "wajib diisi"},
		{"email with a name", map[string]any{"email": "Budi <budi@jsm.co.id>"}, []string{"email"}, "email"},
		{"a taken email", map[string]any{"email": strings.ToUpper(adminEmail)}, []string{"email"}, "sudah dipakai"},
		{"no Role", map[string]any{"role_ids": []string{}}, []string{"role_ids"}, "satu Role"},
		{"a Role that is not there", map[string]any{"role_ids": []string{noSuchUser}}, []string{"role_ids"}, "tidak ada"},
		{"every mistake at once", map[string]any{"name": "", "email": "x", "role_ids": []string{}}, []string{"email", "name", "role_ids"}, "wajib"},
		{"no version", map[string]any{"version": 0}, []string{"version"}, "version"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := changeUser(t, url, admin, added.ID, userChange(added, tc.edit))
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
			if !strings.Contains(string(res.body), tc.wantMessage) {
				t.Errorf("body %s, want it to say %q", res.body, tc.wantMessage)
			}
		})
	}
	got := listUsers(t, url, admin, "?q=budi").Items[0]
	if got.Name != "Budi" || got.Email != "budi@jsm.co.id" || got.Version != 1 || !slices.Equal(got.roleNames(), []string{"Pimpinan"}) {
		t.Errorf("after the refusals: %+v, want unchanged", got)
	}
}

func TestAUserChangedByAnotherOrNotThereIsNeitherChangedNorReset(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "Pimpinan").ID)
	changeUser(t, url, admin, added.ID, userChange(added, map[string]any{"name": "Budi Santoso"})).user(t)

	for name, res := range map[string]response{
		"change": changeUser(t, url, admin, added.ID, userChange(added, map[string]any{"is_active": false})),
		"reset":  resetPassword(t, url, admin, added.ID, added.Version),
	} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s on an old version: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}
	for name, res := range map[string]response{
		"change": changeUser(t, url, admin, noSuchUser, userChange(added, nil)),
		"reset":  resetPassword(t, url, admin, noSuchUser, 1),
	} {
		if res.status != http.StatusNotFound {
			t.Errorf("%s of no User: status %d body %s, want 404", name, res.status, res.body)
		}
	}
	if status := loginStatus(t, url, added.Email, added.TemporaryPassword); status != http.StatusOK {
		t.Errorf("login after the refusals: status %d, want 200", status)
	}
}

func TestDeactivatingAUserEndsAllTheirSessionsAndBlocksLogin(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "ADMINISTRATOR").ID)
	laptop := loginWith(t, url, added.Email, added.TemporaryPassword)
	phone := loginWith(t, url, added.Email, added.TemporaryPassword)
	wrong := call(t, http.MethodPost, url+"/api/v1/auth/login", loginRequest{Email: added.Email, Password: "password-yang-salah"})

	changed := changeUser(t, url, admin, added.ID, userChange(added, map[string]any{"is_active": false})).user(t)

	if changed.IsActive || changed.Version != 2 {
		t.Errorf("changed = %+v, want inactive, version 2", changed)
	}
	for name, cookie := range map[string]*http.Cookie{"laptop": laptop, "phone": phone} {
		if res := call(t, http.MethodGet, url+"/api/v1/me", nil, cookie); res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
			t.Errorf("%s: status %d body %s, want 401 UNAUTHENTICATED", name, res.status, res.body)
		}
	}
	res := call(t, http.MethodPost, url+"/api/v1/auth/login", loginRequest{Email: added.Email, Password: added.TemporaryPassword})
	if res.status != http.StatusUnauthorized || !bytes.Equal(res.body, wrong.body) {
		t.Errorf("login of a deactivated User: status %d body %s, want the generic wrong-password answer", res.status, res.body)
	}
	if status := meStatus(t, url, admin); status != http.StatusOK {
		t.Errorf("the administrator: status %d, want 200", status)
	}
}

func TestAReactivatedUserKeepsTheirRolesAndGetsANewTemporaryPassword(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "Pimpinan").ID)
	budi := loginWith(t, url, added.Email, added.TemporaryPassword)
	replaceTemporaryPassword(t, url, budi, added.TemporaryPassword)
	lockOut(t, url, added.Email)
	inactive := changeUser(t, url, admin, added.ID, userChange(added, map[string]any{"is_active": false})).user(t)

	res := changeUser(t, url, admin, added.ID, userChange(inactive, map[string]any{"is_active": true}))

	if got := res.header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	active := res.user(t)
	if !active.IsActive || active.TemporaryPassword == "" || active.TemporaryPassword == added.TemporaryPassword ||
		!slices.Equal(active.roleNames(), []string{"Pimpinan"}) {
		t.Fatalf("reactivated = %+v, want active, a new temporary password, the same Role", active)
	}
	if status := meStatus(t, url, budi); status != http.StatusUnauthorized {
		t.Errorf("Session from before: status %d, want 401", status)
	}
	if status := loginStatus(t, url, added.Email, ownPassword); status != http.StatusUnauthorized {
		t.Errorf("login with the password from before: status %d, want 401", status)
	}
	again := loginWith(t, url, added.Email, active.TemporaryPassword)
	if !mustChangePassword(t, url, again) {
		t.Error("must_change_password = false after reactivation")
	}
}

func TestAResetPasswordEndsEverySessionLiftsTheLockAndMustBeReplaced(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "Pimpinan").ID)
	budi := loginWith(t, url, added.Email, added.TemporaryPassword)
	replaceTemporaryPassword(t, url, budi, added.TemporaryPassword)
	lockOut(t, url, added.Email)

	res := resetPassword(t, url, admin, added.ID, added.Version)

	if got := res.header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	reset := res.user(t)
	if reset.Version != 2 || reset.TemporaryPassword == "" || reset.TemporaryPassword == added.TemporaryPassword ||
		reset.UpdatedBy == nil || reset.UpdatedBy.Email != adminEmail {
		t.Fatalf("reset = %+v, want version 2, a new temporary password, changed by the administrator", reset)
	}
	if status := meStatus(t, url, budi); status != http.StatusUnauthorized {
		t.Errorf("Session from before: status %d, want 401", status)
	}
	if status := loginStatus(t, url, added.Email, ownPassword); status != http.StatusUnauthorized {
		t.Errorf("login with the password from before: status %d, want 401", status)
	}
	again := loginWith(t, url, added.Email, reset.TemporaryPassword)
	if !mustChangePassword(t, url, again) {
		t.Error("must_change_password = false after a reset")
	}
}

func TestAPasswordIsResetNeitherForOneselfNorForAnInactiveUser(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	me := theAdministrator(t, url, admin)
	added := addUser(t, url, admin, "Budi", "budi@jsm.co.id", roleNamed(t, url, admin, "Pimpinan").ID)
	inactive := changeUser(t, url, admin, added.ID, userChange(added, map[string]any{"is_active": false})).user(t)

	for name, tc := range map[string]struct {
		u       user
		message string
	}{
		"oneself":  {me, "Ganti password"},
		"inactive": {inactive, "nonaktif"},
	} {
		res := resetPassword(t, url, admin, tc.u.ID, tc.u.Version)
		if message := res.fieldMessage(t, "user"); !strings.Contains(message, tc.message) {
			t.Errorf("%s: %q, want it to say %q", name, message, tc.message)
		}
	}
	if status := meStatus(t, url, admin); status != http.StatusOK {
		t.Errorf("the administrator: status %d, want 200", status)
	}
}

func TestAnAdministratorCannotDeactivateThemselvesNorDropTheirRole(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL, in.admin
	sales := roleNamed(t, url, admin, "Staf Penjualan").ID
	administrator := roleNamed(t, url, admin, "ADMINISTRATOR").ID
	me := theAdministrator(t, url, admin)
	// Another Administrator, so that what refuses is not that one must remain.
	addUser(t, url, admin, "Rina", "rina@jsm.co.id", administrator)

	for name, tc := range map[string]struct {
		edit  map[string]any
		field string
	}{
		"deactivate": {map[string]any{"is_active": false}, "is_active"},
		"drop Role":  {map[string]any{"role_ids": []string{sales}}, "role_ids"},
	} {
		res := changeUser(t, url, admin, me.ID, userChange(me, tc.edit))
		if got := res.invalidFields(t); !slices.Equal(got, []string{tc.field}) {
			t.Errorf("%s: invalid fields %v, want %s; body %s", name, got, tc.field, res.body)
		}
		if !strings.Contains(string(res.body), "sendiri") {
			t.Errorf("%s: body %s, want it to say this is their own account", name, res.body)
		}
	}
	// What leaves them an active Administrator is theirs to change.
	changed := changeUser(t, url, admin, me.ID, userChange(me, map[string]any{
		"name": "Pemilik", "role_ids": []string{administrator, sales},
	})).user(t)
	if changed.Name != "Pemilik" || !slices.Equal(changed.roleNames(), []string{"ADMINISTRATOR", "Staf Penjualan"}) {
		t.Errorf("changed = %+v, want the new name and both Roles", changed)
	}
}
