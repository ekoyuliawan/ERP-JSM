package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

type account struct {
	ID                   string  `json:"id"`
	Code                 string  `json:"code"`
	Name                 string  `json:"name"`
	AccountType          string  `json:"account_type"`
	ParentID             *string `json:"parent_id"`
	IsPostable           bool    `json:"is_postable"`
	IsActive             bool    `json:"is_active"`
	IsCostCenterRequired bool    `json:"is_cost_center_required"`
	IsProjectRequired    bool    `json:"is_project_required"`
	ReportLine           *string `json:"report_line"`
	Version              int     `json:"version"`
	UpdatedAt            string  `json:"updated_at"`
	UpdatedBy            *struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

type accountNode struct {
	Account  account       `json:"account"`
	Children []accountNode `json:"children"`
}

type accountTree struct {
	Items []accountNode `json:"items"`
}

func (r response) account(t *testing.T) account {
	t.Helper()
	var got account
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode account %s: %v", r.body, err)
	}
	return got
}

// createAccount posts body and fails the test unless the Account is created.
func createAccount(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) account {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/accounts", body, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create account %v: status %d, want 201; body %s", body, res.status, res.body)
	}
	return res.account(t)
}

func listAccounts(t *testing.T, baseURL string, cookie *http.Cookie) accountTree {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/accounts", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list accounts: status %d, want 200; body %s", res.status, res.body)
	}
	var tree accountTree
	if err := json.Unmarshal(res.body, &tree); err != nil {
		t.Fatalf("decode tree %s: %v", res.body, err)
	}
	return tree
}

// codes renders a tree as "code(child,child)" so a whole shape compares in one string.
func codes(nodes []accountNode) string {
	out := ""
	for i, n := range nodes {
		if i > 0 {
			out += ","
		}
		out += n.Account.Code
		if len(n.Children) > 0 {
			out += "(" + codes(n.Children) + ")"
		}
	}
	return out
}

func TestAccountantBuildsAChartOfAccountsTree(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	expenses := createAccount(t, srv.URL, admin, map[string]any{
		"code": "6000", "name": "Beban", "account_type": "EXPENSE", "is_postable": false,
	})
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	cash := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "1100", "name": "Kas & Setara Kas", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
	})
	createAccount(t, srv.URL, admin, map[string]any{
		"code": "6101", "name": "Beban Gaji", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
		"parent_id": expenses.ID, "is_cost_center_required": true,
	})

	if cash.ParentID == nil || *cash.ParentID != assets.ID || !cash.IsPostable || !cash.IsActive ||
		cash.IsCostCenterRequired || cash.IsProjectRequired || cash.Version != 1 ||
		cash.UpdatedAt == "" || cash.UpdatedBy == nil || cash.UpdatedBy.Email != adminEmail {
		t.Fatalf("created leaf = %+v, want an active leaf under 1000, version 1, by the admin", cash)
	}
	if assets.ParentID != nil || assets.IsPostable {
		t.Fatalf("created header = %+v, want a root header", assets)
	}

	tree := listAccounts(t, srv.URL, admin)
	if got, want := codes(tree.Items), "1000(1100,1101),6000(6101)"; got != want {
		t.Fatalf("tree = %s, want %s", got, want)
	}
	if salaries := tree.Items[1].Children[0].Account; !salaries.IsCostCenterRequired || salaries.Name != "Beban Gaji" {
		t.Fatalf("6101 in tree = %+v, want Beban Gaji requiring a Cost Center", salaries)
	}
}

// invalidFields asserts a 422 VALIDATION_FAILED and returns the fields it names, sorted.
func (r response) invalidFields(t *testing.T) []string {
	t.Helper()
	if r.status != http.StatusUnprocessableEntity || r.problemCode(t) != "VALIDATION_FAILED" {
		t.Fatalf("status %d body %s, want 422 VALIDATION_FAILED", r.status, r.body)
	}
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(r.body, &problem); err != nil {
		t.Fatal(err)
	}
	fields := make([]string, 0, len(problem.Errors))
	for _, e := range problem.Errors {
		if e.Message == "" {
			t.Errorf("field %s has no message", e.Field)
		}
		fields = append(fields, e.Field)
	}
	slices.Sort(fields)
	return fields
}

func TestAnAccountBreakingTheHierarchyRulesIsRejectedPerField(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	cash := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
	})
	missing := "0190f1d2-7a3b-7c4d-8e5f-000000000000"

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{
			"blank code and name",
			map[string]any{"code": " ", "name": "", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS"},
			[]string{"code", "name"},
		},
		{
			"duplicate code ignoring case",
			map[string]any{"code": "1000", "name": "Lain", "account_type": "ASSET", "is_postable": false},
			[]string{"code"},
		},
		{
			"unknown type",
			map[string]any{"code": "9000", "name": "Lain", "account_type": "MISC", "is_postable": false},
			[]string{"account_type"},
		},
		{
			"parent that does not exist",
			map[string]any{"code": "1102", "name": "Bank", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": missing},
			[]string{"parent_id"},
		},
		{
			"child under a leaf",
			map[string]any{"code": "1101.1", "name": "Kas Kecil", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": cash.ID},
			[]string{"parent_id"},
		},
		{
			"type differing from the parent",
			map[string]any{"code": "1200", "name": "Hutang", "account_type": "LIABILITY", "is_postable": true, "report_line": "OTHER_PAYABLES", "parent_id": assets.ID},
			[]string{"account_type"},
		},
		{
			"Project dimension before Projects exist",
			map[string]any{"code": "1103", "name": "Bank", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID, "is_project_required": true},
			[]string{"is_project_required"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/accounts", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}

	if got, want := codes(listAccounts(t, srv.URL, admin).Items), "1000(1101)"; got != want {
		t.Fatalf("tree after rejected creates = %s, want %s unchanged", got, want)
	}
}

func TestAChildCannotBeAddedUnderAnInactiveHeader(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	res := call(t, http.MethodPut, srv.URL+"/api/v1/accounts/"+assets.ID, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false, "is_active": false,
		"is_cost_center_required": false, "is_project_required": false, "version": assets.Version,
	}, admin)
	if res.status != http.StatusOK || res.account(t).IsActive {
		t.Fatalf("deactivate childless header: status %d body %s, want 200 and inactive", res.status, res.body)
	}

	res = call(t, http.MethodPost, srv.URL+"/api/v1/accounts", map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
	}, admin)
	if got := res.invalidFields(t); !slices.Equal(got, []string{"parent_id"}) {
		t.Fatalf("invalid fields = %v, want [parent_id]", got)
	}
}

// changeOf is an update body that keeps every field of a as it is.
func changeOf(a account) map[string]any {
	body := map[string]any{
		"code": a.Code, "name": a.Name, "account_type": a.AccountType, "is_postable": a.IsPostable,
		"is_active": a.IsActive, "is_cost_center_required": a.IsCostCenterRequired,
		"is_project_required": a.IsProjectRequired, "version": a.Version,
	}
	if a.ReportLine != nil {
		body["report_line"] = *a.ReportLine
	}
	if a.ParentID != nil {
		body["parent_id"] = *a.ParentID
	}
	return body
}

func updateAccount(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/accounts/"+id, body, cookie)
}

type chart struct {
	assets, cash, liabilities account
}

// smallChart is 1000 Aset (header) > 1101 Kas (leaf), plus a childless 2000 Liabilitas header.
func smallChart(t *testing.T, baseURL string, cookie *http.Cookie) chart {
	t.Helper()
	assets := createAccount(t, baseURL, cookie, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	cash := createAccount(t, baseURL, cookie, map[string]any{
		"code": "1101", "name": "Kas", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
	})
	liabilities := createAccount(t, baseURL, cookie, map[string]any{
		"code": "2000", "name": "Liabilitas", "account_type": "LIABILITY", "is_postable": false,
	})
	return chart{assets: assets, cash: cash, liabilities: liabilities}
}

func TestEditingAnAccountWithTheCurrentVersionSavesAndRecordsWhoChangedIt(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"account.read", "account.update"}})
	srv := newServer(t, pool)
	c := smallChart(t, srv.URL, login(t, srv.URL))

	body := changeOf(c.cash)
	body["code"], body["name"], body["is_cost_center_required"] = " 1101-01 ", "Kas Besar", true
	res := updateAccount(t, srv.URL, loginAs(t, srv.URL, "akuntan@jsm.co.id"), c.cash.ID, body)

	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", res.status, res.body)
	}
	got := res.account(t)
	if got.Code != "1101-01" || got.Name != "Kas Besar" || !got.IsCostCenterRequired || got.Version != 2 ||
		got.UpdatedBy == nil || got.UpdatedBy.Email != "akuntan@jsm.co.id" {
		t.Fatalf("updated = %+v, want trimmed code, new name, Cost Center required, version 2, by akuntan", got)
	}
}

func TestEditingAnAccountWithAStaleVersionIsAConflictAndChangesNothing(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := smallChart(t, srv.URL, admin)
	first := changeOf(c.cash)
	first["name"] = "Kas Besar"
	if res := updateAccount(t, srv.URL, admin, c.cash.ID, first); res.status != http.StatusOK {
		t.Fatalf("first edit: status %d body %s", res.status, res.body)
	}

	stale := changeOf(c.cash)
	stale["name"] = "Kas Kecil"
	res := updateAccount(t, srv.URL, admin, c.cash.ID, stale)

	if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Fatalf("stale edit: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	if name := listAccounts(t, srv.URL, admin).Items[0].Children[0].Account.Name; name != "Kas Besar" {
		t.Fatalf("name after stale edit = %q, want the first edit kept", name)
	}
}

func TestEditingAnAccountNeedsAVersionAndAnExistingAccount(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := smallChart(t, srv.URL, admin)

	body := changeOf(c.cash)
	delete(body, "version")
	if got := updateAccount(t, srv.URL, admin, c.cash.ID, body).invalidFields(t); !slices.Equal(got, []string{"version"}) {
		t.Errorf("without version: invalid fields = %v, want [version]", got)
	}

	res := updateAccount(t, srv.URL, admin, "0190f1d2-7a3b-7c4d-8e5f-000000000000", changeOf(c.cash))
	if res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
		t.Errorf("unknown Account: status %d body %s, want 404 NOT_FOUND", res.status, res.body)
	}
}

func TestTheStructureOfAnAccountWithChildrenIsLocked(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := smallChart(t, srv.URL, admin)

	body := changeOf(c.assets)
	body["account_type"], body["is_postable"], body["parent_id"] = "LIABILITY", true, c.liabilities.ID
	body["report_line"] = "OTHER_PAYABLES"
	if got, want := updateAccount(t, srv.URL, admin, c.assets.ID, body).invalidFields(t),
		[]string{"account_type", "is_postable", "parent_id"}; !slices.Equal(got, want) {
		t.Errorf("restructuring a header with children: invalid fields = %v, want %v", got, want)
	}

	// Code, name and flags stay editable.
	body = changeOf(c.assets)
	body["code"], body["name"] = "1", "Aktiva"
	if res := updateAccount(t, srv.URL, admin, c.assets.ID, body); res.status != http.StatusOK {
		t.Errorf("renaming a header with children: status %d body %s, want 200", res.status, res.body)
	}

	// A childless header may still be restructured, e.g. into a leaf of another type.
	body = changeOf(c.liabilities)
	body["account_type"], body["is_postable"], body["report_line"] = "EQUITY", true, "OTHER_EQUITY"
	if res := updateAccount(t, srv.URL, admin, c.liabilities.ID, body); res.status != http.StatusOK {
		t.Errorf("restructuring a childless header: status %d body %s, want 200", res.status, res.body)
	}
}

func TestAnAccountCannotBeMovedUnderItself(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	assets := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false,
	})
	current := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1100", "name": "Aset Lancar", "account_type": "ASSET", "is_postable": false, "parent_id": assets.ID,
	})
	other := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1900", "name": "Aset Lain", "account_type": "ASSET", "is_postable": false,
	})

	body := changeOf(current)
	body["parent_id"] = current.ID
	if got := updateAccount(t, srv.URL, admin, current.ID, body).invalidFields(t); !slices.Equal(got, []string{"parent_id"}) {
		t.Errorf("under itself: invalid fields = %v, want [parent_id]", got)
	}

	// Once 1100 hangs under 1900, moving 1900 under 1100 would be a cycle: refused.
	body = changeOf(current)
	body["parent_id"] = other.ID
	if got := updateAccount(t, srv.URL, admin, current.ID, body); got.status != http.StatusOK {
		t.Fatalf("move 1100 under 1900: status %d body %s", got.status, got.body)
	}
	body = changeOf(other)
	body["parent_id"] = current.ID
	if got := updateAccount(t, srv.URL, admin, other.ID, body).invalidFields(t); !slices.Equal(got, []string{"parent_id"}) {
		t.Errorf("under its own descendant: invalid fields = %v, want [parent_id]", got)
	}
}

func TestDeactivatingAnAccountKeepsActiveAccountsUnderActiveHeaders(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := smallChart(t, srv.URL, admin)

	body := changeOf(c.assets)
	body["is_active"] = false
	if got := updateAccount(t, srv.URL, admin, c.assets.ID, body).invalidFields(t); !slices.Equal(got, []string{"is_active"}) {
		t.Fatalf("header above an active child: invalid fields = %v, want [is_active]", got)
	}

	body = changeOf(c.cash)
	body["is_active"] = false
	res := updateAccount(t, srv.URL, admin, c.cash.ID, body)
	if res.status != http.StatusOK || res.account(t).IsActive {
		t.Fatalf("deactivate leaf: status %d body %s, want 200 and inactive", res.status, res.body)
	}
	inactiveCash := res.account(t)

	body = changeOf(c.assets)
	body["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, c.assets.ID, body); res.status != http.StatusOK {
		t.Fatalf("header with only inactive children: status %d body %s, want 200", res.status, res.body)
	}

	body = changeOf(inactiveCash)
	body["is_active"] = true
	if got := updateAccount(t, srv.URL, admin, c.cash.ID, body).invalidFields(t); !slices.Equal(got, []string{"parent_id"}) {
		t.Errorf("reactivate under an inactive header: invalid fields = %v, want [parent_id]", got)
	}

	// Accounts are never deleted: both are still in the tree, just inactive.
	tree := listAccounts(t, srv.URL, admin)
	if codes(tree.Items) != "1000(1101),2000" || tree.Items[0].Account.IsActive || tree.Items[0].Children[0].Account.IsActive {
		t.Errorf("tree = %+v, want 1000 and 1101 kept but inactive", tree)
	}
	if res := call(t, http.MethodDelete, srv.URL+"/api/v1/accounts/"+c.cash.ID, nil, admin); res.status == http.StatusOK || res.status == http.StatusNoContent {
		t.Errorf("DELETE an Account: status %d, want it not to exist", res.status)
	}
}

func TestAccountsRequireTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"account.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	c := smallChart(t, srv.URL, login(t, srv.URL))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")
	newAccount := map[string]any{"code": "3000", "name": "Ekuitas", "account_type": "EQUITY", "is_postable": false}

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without account.read", call(t, http.MethodGet, srv.URL+"/api/v1/accounts", nil, warehouse), http.StatusForbidden},
		{"create without account.create", call(t, http.MethodPost, srv.URL+"/api/v1/accounts", newAccount, reader), http.StatusForbidden},
		{"update without account.update", updateAccount(t, srv.URL, reader, c.cash.ID, changeOf(c.cash)), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/accounts", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if tree := listAccounts(t, srv.URL, reader); codes(tree.Items) != "1000(1101),2000" {
		t.Errorf("reader sees %s, want the whole tree", codes(tree.Items))
	}
}

func TestTheProjectDimensionCannotBeSwitchedOnByEditingEither(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := smallChart(t, srv.URL, admin)

	body := changeOf(c.cash)
	body["is_project_required"] = true
	if got := updateAccount(t, srv.URL, admin, c.cash.ID, body).invalidFields(t); !slices.Equal(got, []string{"is_project_required"}) {
		t.Errorf("invalid fields = %v, want [is_project_required]", got)
	}
	if got := listAccounts(t, srv.URL, admin).Items[0].Children[0].Account; got.IsProjectRequired || got.Version != c.cash.Version {
		t.Errorf("Kas after rejected edit = %+v, want it unchanged", got)
	}
}
