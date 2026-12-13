package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type taxCode struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	DPPNumerator   int    `json:"dpp_numerator"`
	DPPDenominator int    `json:"dpp_denominator"`
	PPNRate        string `json:"ppn_rate"`
	PPh23Rate      string `json:"pph23_rate"`
	IsActive       bool   `json:"is_active"`
	Version        int    `json:"version"`
	UpdatedBy      struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

type taxCodePage struct {
	Items []taxCode `json:"items"`
	Total int       `json:"total"`
}

func (r response) taxCode(t *testing.T) taxCode {
	t.Helper()
	var got taxCode
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode tax code %s: %v", r.body, err)
	}
	return got
}

// ppn12 is the Kode Pajak most services are invoiced with since 2025: PPN 12% of DPP 11/12.
func ppn12(code string) map[string]any {
	return map[string]any{
		"code": code, "name": "PPN 12% DPP 11/12",
		"dpp_numerator": 11, "dpp_denominator": 12, "ppn_rate": "0.12", "pph23_rate": "0.02",
	}
}

// createTaxCode posts body and fails the test unless the Tax Code is created.
func createTaxCode(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) taxCode {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/tax-codes", body, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create tax code %v: status %d, want 201; body %s", body["code"], res.status, res.body)
	}
	return res.taxCode(t)
}

func listTaxCodes(t *testing.T, baseURL string, cookie *http.Cookie, query string) taxCodePage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/tax-codes"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list tax codes%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page taxCodePage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode page %s: %v", res.body, err)
	}
	return page
}

func taxCodeCodes(items []taxCode) string {
	out := make([]string, 0, len(items))
	for _, c := range items {
		out = append(out, c.Code)
	}
	return strings.Join(out, ",")
}

func updateTaxCode(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/tax-codes/"+id, body, cookie)
}

func TestAccountantCreatesTaxCodesWithAFractionalDPPAndListsThemByCode(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	body := ppn12(" PPN12 ")
	body["name"] = " PPN 12% DPP 11/12 "
	created := createTaxCode(t, srv.URL, admin, body)
	createTaxCode(t, srv.URL, admin, map[string]any{
		"code": "EXPORT", "name": "Ekspor jasa 0%", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0", "pph23_rate": "0",
	})

	if created.Code != "PPN12" || created.Name != "PPN 12% DPP 11/12" || !created.IsActive || created.Version != 1 {
		t.Errorf("created = %+v, want trimmed, active, version 1", created)
	}
	if created.DPPNumerator != 11 || created.DPPDenominator != 12 || created.PPNRate != "0.12" || created.PPh23Rate != "0.02" {
		t.Errorf("created rule = %d/%d PPN %s PPh23 %s, want 11/12 PPN 0.12 PPh23 0.02",
			created.DPPNumerator, created.DPPDenominator, created.PPNRate, created.PPh23Rate)
	}
	if created.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %q, want the administrator", created.UpdatedBy.Email)
	}
	if page := listTaxCodes(t, srv.URL, admin, ""); taxCodeCodes(page.Items) != "EXPORT,PPN12" || page.Total != 2 {
		t.Errorf("list = %s (total %d), want EXPORT,PPN12 (total 2)", taxCodeCodes(page.Items), page.Total)
	}
}

func TestATaxCodeNeedsAUniqueCodeAValidFractionAndRatesBelowOne(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	createTaxCode(t, srv.URL, admin, ppn12("PPN12"))

	with := func(changes map[string]any) map[string]any {
		body := ppn12("BARU")
		for k, v := range changes {
			body[k] = v
		}
		return body
	}
	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{"blank code and name", with(map[string]any{"code": " ", "name": ""}), []string{"code", "name"}},
		{"code taken, ignoring case", with(map[string]any{"code": "ppn12"}), []string{"code"}},
		{"zero numerator and denominator", with(map[string]any{"dpp_numerator": 0, "dpp_denominator": 0}), []string{"dpp_denominator", "dpp_numerator"}},
		{"DPP above the line amount", with(map[string]any{"dpp_numerator": 13, "dpp_denominator": 12}), []string{"dpp_denominator"}},
		{"rates of 100% or below zero", with(map[string]any{"ppn_rate": "1", "pph23_rate": "-0.02"}), []string{"pph23_rate", "ppn_rate"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/tax-codes", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if got := listTaxCodes(t, srv.URL, admin, "").Total; got != 1 {
		t.Errorf("total after rejected creates = %d, want 1", got)
	}
}

func TestRenamingAndDeactivatingATaxCodeKeepsItsRule(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	ppn := createTaxCode(t, srv.URL, admin, ppn12("PPN12"))

	res := updateTaxCode(t, srv.URL, admin, ppn.ID, map[string]any{
		"name": " PPN 12% (lama) ", "is_active": false, "version": ppn.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	got := res.taxCode(t)
	if got.Name != "PPN 12% (lama)" || got.IsActive || got.Version != ppn.Version+1 {
		t.Errorf("updated = %+v, want renamed, inactive, next version", got)
	}
	if got.DPPNumerator != 11 || got.DPPDenominator != 12 || got.PPNRate != "0.12" {
		t.Errorf("rule after update = %d/%d PPN %s, want 11/12 PPN 0.12 unchanged", got.DPPNumerator, got.DPPDenominator, got.PPNRate)
	}
	for query, want := range map[string]string{"?is_active=true": "", "?is_active=false": "PPN12"} {
		if page := listTaxCodes(t, srv.URL, admin, query); taxCodeCodes(page.Items) != want {
			t.Errorf("%s = %s, want %q", query, taxCodeCodes(page.Items), want)
		}
	}

	stale := updateTaxCode(t, srv.URL, admin, ppn.ID, map[string]any{"name": "Basi", "is_active": true, "version": ppn.Version})
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	missing := updateTaxCode(t, srv.URL, admin, "00000000-0000-7000-8000-000000000000", map[string]any{"name": "X", "is_active": true, "version": 1})
	if missing.status != http.StatusNotFound {
		t.Errorf("unknown tax code: status %d, want 404", missing.status)
	}
}

func TestTaxCodesNeedTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"tax_code.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	ppn := createTaxCode(t, srv.URL, login(t, srv.URL), ppn12("PPN12"))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without tax_code.read", call(t, http.MethodGet, srv.URL+"/api/v1/tax-codes", nil, warehouse), http.StatusForbidden},
		{"create without tax_code.create", call(t, http.MethodPost, srv.URL+"/api/v1/tax-codes", ppn12("BARU"), reader), http.StatusForbidden},
		{"update without tax_code.update", updateTaxCode(t, srv.URL, reader, ppn.ID, map[string]any{"name": "X", "is_active": true, "version": ppn.Version}), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/tax-codes", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listTaxCodes(t, srv.URL, reader, ""); taxCodeCodes(page.Items) != "PPN12" {
		t.Errorf("reader sees %s, want PPN12", taxCodeCodes(page.Items))
	}
}

func TestUpdatingATaxCodeRejectsEveryRuleFieldSent(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	ppn := createTaxCode(t, srv.URL, admin, ppn12("PPN12"))

	// A new tax rule is a new Tax Code, so a rule field on an update is a mistake to report,
	// not something to drop quietly.
	res := updateTaxCode(t, srv.URL, admin, ppn.ID, map[string]any{
		"name": "PPN 11%", "is_active": true, "version": ppn.Version,
		"dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0.11", "pph23_rate": "0.02",
	})
	want := []string{"dpp_denominator", "dpp_numerator", "pph23_rate", "ppn_rate"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v; body %s", got, want, res.body)
	}
	if page := listTaxCodes(t, srv.URL, admin, ""); page.Items[0].Name != ppn.Name || page.Items[0].Version != ppn.Version {
		t.Errorf("after the rejected update = %+v, want it unchanged", page.Items[0])
	}
}

func TestAnUpdateWithRuleFieldsReportsEveryOtherMistakeToo(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	ppn := createTaxCode(t, srv.URL, admin, ppn12("PPN12"))

	res := updateTaxCode(t, srv.URL, admin, ppn.ID, map[string]any{
		"name": " ", "is_active": true, "version": 0, "ppn_rate": "0.11",
	})
	want := []string{"name", "ppn_rate", "version"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v; body %s", got, want, res.body)
	}
}
