package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type costCenter struct {
	ID        string `json:"id"`
	Code      string `json:"code"`
	Name      string `json:"name"`
	IsActive  bool   `json:"is_active"`
	Version   int    `json:"version"`
	UpdatedAt string `json:"updated_at"`
	UpdatedBy struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

type costCenterPage struct {
	Items []costCenter `json:"items"`
	Total int          `json:"total"`
}

func (r response) costCenter(t *testing.T) costCenter {
	t.Helper()
	var got costCenter
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode cost center %s: %v", r.body, err)
	}
	return got
}

// createCostCenter posts a Cost Center and fails the test unless it is created.
func createCostCenter(t *testing.T, baseURL string, cookie *http.Cookie, code, name string) costCenter {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/cost-centers", map[string]any{"code": code, "name": name}, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create cost center %s: status %d, want 201; body %s", code, res.status, res.body)
	}
	return res.costCenter(t)
}

// listCostCenters gets query (e.g. "?page=2") and fails the test unless it answers 200.
func listCostCenters(t *testing.T, baseURL string, cookie *http.Cookie, query string) costCenterPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/cost-centers"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list cost centers%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page costCenterPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode page %s: %v", res.body, err)
	}
	return page
}

func costCenterCodes(items []costCenter) string {
	out := make([]string, 0, len(items))
	for _, c := range items {
		out = append(out, c.Code)
	}
	return strings.Join(out, ",")
}

func TestAccountantCreatesCostCentersAndListsThemByCode(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	created := createCostCenter(t, srv.URL, admin, " TEL ", " Telco ")
	createCostCenter(t, srv.URL, admin, "BPO", "Business Process Outsourcing")
	createCostCenter(t, srv.URL, admin, "GA", "GA/Backoffice")

	if created.Code != "TEL" || created.Name != "Telco" || !created.IsActive || created.Version != 1 {
		t.Errorf("created = %+v, want trimmed, active, version 1", created)
	}
	if created.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %q, want the administrator", created.UpdatedBy.Email)
	}
	page := listCostCenters(t, srv.URL, admin, "")
	if got := costCenterCodes(page.Items); got != "BPO,GA,TEL" || page.Total != 3 {
		t.Errorf("list = %s (total %d), want BPO,GA,TEL (total 3)", got, page.Total)
	}
}

func TestACostCenterNeedsAUniqueCodeAndAName(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	createCostCenter(t, srv.URL, admin, "BPO", "Business Process Outsourcing")

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{"blank code and name", map[string]any{"code": "  ", "name": ""}, []string{"code", "name"}},
		{"code taken, ignoring case", map[string]any{"code": "bpo", "name": "BPO Kedua"}, []string{"code"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/cost-centers", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if got := listCostCenters(t, srv.URL, admin, "").Total; got != 1 {
		t.Errorf("total after rejected creates = %d, want 1", got)
	}
}

func TestCostCentersArePagedWithTotal(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	for _, code := range []string{"C1", "C2", "C3", "C4", "C5"} {
		createCostCenter(t, srv.URL, admin, code, "Divisi "+code)
	}

	pages := map[string]string{
		"?page_size=2":              "C1,C2",
		"?page=2&page_size=2":       "C3,C4",
		"?page=3&page_size=2":       "C5",
		"?page=4&page_size=2":       "",
		"?page=9223372036854775807": "",
		"?page_size=200":            "C1,C2,C3,C4,C5",
	}
	for query, want := range pages {
		page := listCostCenters(t, srv.URL, admin, query)
		if got := costCenterCodes(page.Items); got != want || page.Total != 5 {
			t.Errorf("%s = %q (total %d), want %q (total 5)", query, got, page.Total, want)
		}
	}
}

func TestAPageOutsideTheLimitsIsRejectedPerField(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	cases := map[string][]string{
		"?page_size=201":        {"page_size"},
		"?page_size=0":          {"page_size"},
		"?page=0":               {"page"},
		"?page=-1&page_size=-1": {"page", "page_size"},
	}
	for query, want := range cases {
		res := call(t, http.MethodGet, srv.URL+"/api/v1/cost-centers"+query, nil, admin)
		if got := res.invalidFields(t); !slices.Equal(got, want) {
			t.Errorf("%s: invalid fields = %v, want %v; status %d", query, got, want, res.status)
		}
	}
	if res := call(t, http.MethodGet, srv.URL+"/api/v1/cost-centers?page_size=lima", nil, admin); res.status != http.StatusBadRequest {
		t.Errorf("non-numeric page_size: status %d, want 400", res.status)
	}
}

func updateCostCenter(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/cost-centers/"+id, body, cookie)
}

func TestRenamingAndDeactivatingACostCenterKeepsItListedAsInactive(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	telco := createCostCenter(t, srv.URL, admin, "TEL", "Telco")
	createCostCenter(t, srv.URL, admin, "BPO", "Business Process Outsourcing")

	res := updateCostCenter(t, srv.URL, admin, telco.ID, map[string]any{"name": " Telekomunikasi ", "is_active": false, "version": telco.Version})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	updated := res.costCenter(t)
	if updated.Code != "TEL" || updated.Name != "Telekomunikasi" || updated.IsActive || updated.Version != telco.Version+1 {
		t.Errorf("updated = %+v, want TEL renamed, inactive, next version", updated)
	}

	filters := map[string]string{"": "BPO,TEL", "?is_active=true": "BPO", "?is_active=false": "TEL"}
	for query, want := range filters {
		page := listCostCenters(t, srv.URL, admin, query)
		if got := costCenterCodes(page.Items); got != want || page.Total != int(strings.Count(want, ",")+1) {
			t.Errorf("%q = %s (total %d), want %s", query, got, page.Total, want)
		}
	}
	if res := call(t, http.MethodDelete, srv.URL+"/api/v1/cost-centers/"+telco.ID, nil, admin); res.status == http.StatusOK || res.status == http.StatusNoContent {
		t.Errorf("DELETE a Cost Center: status %d, want it not to exist", res.status)
	}
}

func TestEditingACostCenterWithAStaleVersionIsAConflictAndChangesNothing(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	telco := createCostCenter(t, srv.URL, admin, "TEL", "Telco")
	first := updateCostCenter(t, srv.URL, admin, telco.ID, map[string]any{"name": "Telco Satu", "is_active": true, "version": telco.Version})
	if first.status != http.StatusOK {
		t.Fatalf("first update: status %d; body %s", first.status, first.body)
	}

	res := updateCostCenter(t, srv.URL, admin, telco.ID, map[string]any{"name": "Telco Dua", "is_active": false, "version": telco.Version})
	if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d code %q, want 409 VERSION_CONFLICT", res.status, res.problemCode(t))
	}
	if got := listCostCenters(t, srv.URL, admin, "").Items[0]; got.Name != "Telco Satu" || !got.IsActive {
		t.Errorf("after stale update = %+v, want the first update kept", got)
	}
}

func TestEditingACostCenterNeedsANameAVersionAndAnExistingCostCenter(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	telco := createCostCenter(t, srv.URL, admin, "TEL", "Telco")

	res := updateCostCenter(t, srv.URL, admin, telco.ID, map[string]any{"name": " ", "is_active": true})
	if got := res.invalidFields(t); !slices.Equal(got, []string{"name", "version"}) {
		t.Errorf("invalid fields = %v, want [name version]", got)
	}
	res = updateCostCenter(t, srv.URL, admin, "0190f1d2-7a3b-7c4d-8e5f-000000000000", map[string]any{"name": "X", "is_active": true, "version": 1})
	if res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
		t.Errorf("unknown id: status %d code %q, want 404 NOT_FOUND", res.status, res.problemCode(t))
	}
}

func TestCostCentersRequireTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cost_center.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	telco := createCostCenter(t, srv.URL, login(t, srv.URL), "TEL", "Telco")
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")
	change := map[string]any{"name": "Telekomunikasi", "is_active": true, "version": telco.Version}

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without cost_center.read", call(t, http.MethodGet, srv.URL+"/api/v1/cost-centers", nil, warehouse), http.StatusForbidden},
		{"create without cost_center.create", call(t, http.MethodPost, srv.URL+"/api/v1/cost-centers", map[string]any{"code": "BPO", "name": "BPO"}, reader), http.StatusForbidden},
		{"update without cost_center.update", updateCostCenter(t, srv.URL, reader, telco.ID, change), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/cost-centers", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listCostCenters(t, srv.URL, reader, ""); costCenterCodes(page.Items) != "TEL" {
		t.Errorf("reader sees %s, want TEL", costCenterCodes(page.Items))
	}
}
