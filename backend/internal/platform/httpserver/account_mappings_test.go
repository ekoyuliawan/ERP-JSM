package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type accountMapping struct {
	Code       string `json:"code"`
	Account    *ref   `json:"account"`
	Candidates []ref  `json:"candidates"`
	Version    int    `json:"version"`
	Locked     bool   `json:"locked"`
}

func listAccountMappings(t *testing.T, baseURL string, cookie *http.Cookie) []accountMapping {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/account-mappings", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list account mappings: status %d, want 200; body %s", res.status, res.body)
	}
	var list struct {
		Items []accountMapping `json:"items"`
	}
	if err := json.Unmarshal(res.body, &list); err != nil {
		t.Fatalf("decode account mappings %s: %v", res.body, err)
	}
	return list.Items
}

func mapAccount(t *testing.T, baseURL string, cookie *http.Cookie, code, accountID string, version int) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/account-mappings/"+code,
		map[string]any{"account_id": accountID, "version": version}, cookie)
}

// mappingOf is the mapping of code in mappings, failing the test if there is none.
func mappingOf(t *testing.T, mappings []accountMapping, code string) accountMapping {
	t.Helper()
	for _, m := range mappings {
		if m.Code == code {
			return m
		}
	}
	t.Fatalf("no mapping %s in %+v", code, mappings)
	return accountMapping{}
}

func mappingCodes(mappings []accountMapping) string {
	codes := make([]string, 0, len(mappings))
	for _, m := range mappings {
		codes = append(codes, m.Code)
	}
	return strings.Join(codes, " ")
}

func (r response) accountMapping(t *testing.T) accountMapping {
	t.Helper()
	var got accountMapping
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode account mapping %s: %v", r.body, err)
	}
	return got
}

// equityChart is an Ekuitas header with the Accounts a Retained Earnings mapping may and
// may not point at.
type equityChart struct {
	equity, retained, otherRetained, capital, inactiveRetained account
}

func newEquityChart(t *testing.T, baseURL string, cookie *http.Cookie) equityChart {
	t.Helper()
	equity := createAccount(t, baseURL, cookie, map[string]any{
		"code": "3000", "name": "Ekuitas", "account_type": "EQUITY", "is_postable": false,
	})
	leaf := func(code, name, line string) account {
		return createAccount(t, baseURL, cookie, map[string]any{
			"code": code, "name": name, "account_type": "EQUITY", "is_postable": true,
			"parent_id": equity.ID, "report_line": line,
		})
	}
	c := equityChart{
		equity:           equity,
		capital:          leaf("3101", "Modal Disetor", "SHARE_CAPITAL"),
		retained:         leaf("3201", "Laba Ditahan", "RETAINED_EARNINGS"),
		otherRetained:    leaf("3202", "Laba Ditahan Dicadangkan", "RETAINED_EARNINGS"),
		inactiveRetained: leaf("3203", "Laba Ditahan Lama", "RETAINED_EARNINGS"),
	}
	body := changeOf(c.inactiveRetained)
	body["is_active"] = false
	if res := updateAccount(t, baseURL, cookie, c.inactiveRetained.ID, body); res.status != http.StatusOK {
		t.Fatalf("deactivate 3203: status %d body %s", res.status, res.body)
	}
	return c
}

func TestAdministratorMapsRetainedEarningsToAnEligibleAccount(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	c := newEquityChart(t, srv.URL, admin)

	mappings := listAccountMappings(t, srv.URL, admin)
	if got := mappingCodes(mappings); got != "RETAINED_EARNINGS AR_TRADE PPN_OUT OPENING_BALANCE_EQUITY PPH23_PREPAID SALES_DISCOUNT AP_TRADE PPN_IN PPH23_PAYABLE PURCHASE_DISCOUNT PURCHASE_DEPOSIT SALES_DEPOSIT" {
		t.Fatalf("mapping codes = %q, want RETAINED_EARNINGS AR_TRADE PPN_OUT OPENING_BALANCE_EQUITY PPH23_PREPAID SALES_DISCOUNT AP_TRADE PPN_IN PPH23_PAYABLE PURCHASE_DISCOUNT PURCHASE_DEPOSIT SALES_DEPOSIT in that order", got)
	}
	unmapped := mappingOf(t, mappings, "RETAINED_EARNINGS")
	if unmapped.Code != "RETAINED_EARNINGS" ||
		unmapped.Account != nil || unmapped.Version != 0 {
		t.Fatalf("before mapping = %+v, want RETAINED_EARNINGS with no Account, version 0", unmapped)
	}
	// Only active Akun Detail of type Ekuitas on the "Saldo laba" Report Line qualify.
	if got := refCodes(unmapped.Candidates); got != "3201 3202 " {
		t.Fatalf("candidates = %q, want %q", got, "3201 3202 ")
	}

	res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.retained.ID, 0)
	if res.status != http.StatusOK {
		t.Fatalf("map: status %d body %s, want 200", res.status, res.body)
	}
	if got := res.accountMapping(t); got.Account == nil || got.Account.Code != "3201" || got.Version != 1 {
		t.Fatalf("after mapping = %+v, want 3201 at version 1", got)
	}
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "RETAINED_EARNINGS"); got.Account == nil || got.Account.ID != c.retained.ID {
		t.Fatalf("listed after mapping = %+v, want 3201", got)
	}
}

func TestRetainedEarningsOnlyMapsToAnActiveEquityAkunDetailOnSaldoLaba(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	c := newEquityChart(t, srv.URL, admin)

	cases := []struct{ name, id string }{
		{"on another Report Line", c.capital.ID},
		{"inactive", c.inactiveRetained.ID},
		{"an Akun Header", c.equity.ID},
		{"unknown", "0190f5b2-0000-7000-8000-000000000000"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", tc.id, 0).invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
				t.Errorf("invalid fields = %v, want [account_id]", got)
			}
		})
	}
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "RETAINED_EARNINGS"); got.Account != nil {
		t.Errorf("after refusals = %+v, want still unmapped", got)
	}
}

func TestTheRetainedEarningsMappingMovesWithOptimisticLocking(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	c := newEquityChart(t, srv.URL, admin)

	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.retained.ID, 0); res.status != http.StatusOK {
		t.Fatalf("first mapping: status %d body %s", res.status, res.body)
	}
	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.otherRetained.ID, 0); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Fatalf("second first-mapping: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	moved := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.otherRetained.ID, 1)
	if moved.status != http.StatusOK {
		t.Fatalf("move: status %d body %s", moved.status, moved.body)
	}
	if got := moved.accountMapping(t); got.Account == nil || got.Account.Code != "3202" || got.Version != 2 {
		t.Fatalf("after move = %+v, want 3202 at version 2", got)
	}
	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.retained.ID, 1); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Fatalf("stale move: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
}

func TestTheMappedRetainedEarningsAccountCannotBecomeUnfit(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	c := newEquityChart(t, srv.URL, admin)
	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.retained.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map: status %d body %s", res.status, res.body)
	}

	cases := []struct {
		name   string
		change func(map[string]any)
	}{
		{"deactivated", func(b map[string]any) { b["is_active"] = false }},
		{"moved off Saldo laba", func(b map[string]any) { b["report_line"] = "OTHER_EQUITY" }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			body := changeOf(c.retained)
			tc.change(body)
			res := updateAccount(t, srv.URL, admin, c.retained.ID, body)
			if res.status != http.StatusConflict || res.problemCode(t) != "ACCOUNT_MAPPED" {
				t.Fatalf("status %d body %s, want 409 ACCOUNT_MAPPED", res.status, res.body)
			}
		})
	}
	renamed := changeOf(c.retained)
	renamed["name"] = "Saldo Laba Ditahan"
	renamedRes := updateAccount(t, srv.URL, admin, c.retained.ID, renamed)
	if res := renamedRes; res.status != http.StatusOK {
		t.Fatalf("rename the mapped Account: status %d body %s, want 200", res.status, res.body)
	}

	// Once the mapping moves on, the old Account is free again.
	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", c.otherRetained.ID, 1); res.status != http.StatusOK {
		t.Fatalf("move: status %d body %s", res.status, res.body)
	}
	retained := renamedRes.account(t)
	freed := changeOf(retained)
	freed["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, retained.ID, freed); res.status != http.StatusOK {
		t.Fatalf("deactivate the formerly mapped Account: status %d body %s, want 200", res.status, res.body)
	}
}

func TestAccountMappingsRequireTheirPermissions(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"account_mapping.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := in.srv
	c := newEquityChart(t, srv.URL, in.admin)
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	if res := call(t, http.MethodGet, srv.URL+"/api/v1/account-mappings", nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without account_mapping.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, srv.URL+"/api/v1/account-mappings", nil, reader); res.status != http.StatusOK {
		t.Errorf("list with account_mapping.read: status %d, want 200", res.status)
	}
	if res := mapAccount(t, srv.URL, reader, "RETAINED_EARNINGS", c.retained.ID, 0); res.status != http.StatusForbidden {
		t.Errorf("map without account_mapping.update: status %d, want 403", res.status)
	}
}
