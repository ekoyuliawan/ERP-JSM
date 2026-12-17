package httpserver_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
)

type item struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	ItemType       string `json:"item_type"`
	Unit           string `json:"unit"`
	RevenueAccount *ref   `json:"revenue_account"`
	DefaultTaxCode *ref   `json:"default_tax_code"`
	IsActive       bool   `json:"is_active"`
	Version        int    `json:"version"`
	UpdatedBy      struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

type itemPage struct {
	Items []item `json:"items"`
	Total int    `json:"total"`
}

func (r response) item(t *testing.T) item {
	t.Helper()
	var got item
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode item %s: %v", r.body, err)
	}
	return got
}

func (w world) itemBody(code string) map[string]any {
	return map[string]any{
		"code": code, "name": "Jasa Outsourcing Tenaga Kerja", "unit": "Orang",
		"revenue_account_id": w.revenue.ID, "default_tax_code_id": w.ppn.ID,
	}
}

// createItem posts body and fails the test unless the Item is created.
func createItem(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) item {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/items", body, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create item %v: status %d, want 201; body %s", body["code"], res.status, res.body)
	}
	return res.item(t)
}

func listItems(t *testing.T, baseURL string, cookie *http.Cookie, query string) itemPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/items"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list items%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page itemPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode page %s: %v", res.body, err)
	}
	return page
}

func itemCodes(items []item) string {
	out := make([]string, 0, len(items))
	for _, i := range items {
		out = append(out, i.Code)
	}
	return strings.Join(out, ",")
}

func updateItem(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/items/"+id, body, cookie)
}

func TestAccountantCreatesServiceItemsWithTheirRevenueAccountAndDefaultTaxCode(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := createAccount(t, srv.URL, admin, map[string]any{"code": "4102", "name": "Pendapatan Fee Manajemen", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})

	body := w.itemBody(" OS-01 ")
	body["name"], body["unit"] = " Jasa Outsourcing Tenaga Kerja ", " Orang "
	outsourcing := createItem(t, srv.URL, admin, body)
	fee := createItem(t, srv.URL, admin, map[string]any{
		"code": "FEE", "name": "Management Fee", "unit": "Bulan", "revenue_account_id": otherRevenue.ID,
	})

	if outsourcing.Code != "OS-01" || outsourcing.Name != "Jasa Outsourcing Tenaga Kerja" || outsourcing.Unit != "Orang" ||
		outsourcing.ItemType != "SERVICE" || !outsourcing.IsActive || outsourcing.Version != 1 {
		t.Errorf("created = %+v, want trimmed, SERVICE, active, version 1", outsourcing)
	}
	if outsourcing.RevenueAccount == nil || outsourcing.RevenueAccount.Code != "4101" ||
		outsourcing.DefaultTaxCode == nil || outsourcing.DefaultTaxCode.Code != "PPN12" {
		t.Errorf("settings = %+v / %+v, want 4101 / PPN12", outsourcing.RevenueAccount, outsourcing.DefaultTaxCode)
	}
	if fee.DefaultTaxCode != nil || fee.RevenueAccount == nil || fee.RevenueAccount.Code != "4102" {
		t.Errorf("fee settings = %+v / %+v, want 4102 and no default Tax Code", fee.RevenueAccount, fee.DefaultTaxCode)
	}
	if outsourcing.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %q, want the administrator", outsourcing.UpdatedBy.Email)
	}
	// JASA is the Item every world starts with.
	page := listItems(t, srv.URL, admin, "")
	if itemCodes(page.Items) != "FEE,JASA,OS-01" || page.Total != 3 {
		t.Errorf("list = %s (total %d), want FEE,JASA,OS-01 (total 3)", itemCodes(page.Items), page.Total)
	}
	if listed := page.Items[2]; listed.RevenueAccount == nil || listed.RevenueAccount.Code != "4101" ||
		listed.DefaultTaxCode == nil || listed.DefaultTaxCode.Code != "PPN12" {
		t.Errorf("listed settings = %+v / %+v, want 4101 / PPN12", listed.RevenueAccount, listed.DefaultTaxCode)
	}
	for search, want := range map[string]string{"os-": "OS-01", "management": "FEE", "%": "", "  ": "FEE,JASA,OS-01"} {
		if got := itemCodes(listItems(t, srv.URL, admin, "?search="+url.QueryEscape(search)).Items); got != want {
			t.Errorf("search %q = %q, want %q", search, got, want)
		}
	}
}

func TestTheItemFormOffersActiveRevenueAkunDetailAndActiveTaxCodes(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	createAccount(t, srv.URL, admin, map[string]any{"code": "4102", "name": "Pendapatan Fee Manajemen", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	closedRevenue := createAccount(t, srv.URL, admin, map[string]any{"code": "4103", "name": "Pendapatan Lama", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	closing := changeOf(closedRevenue)
	closing["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, closedRevenue.ID, closing); res.status != http.StatusOK {
		t.Fatalf("deactivate 4103: status %d; body %s", res.status, res.body)
	}
	createAccount(t, srv.URL, admin, map[string]any{"code": "4000", "name": "Pendapatan", "account_type": "REVENUE", "is_postable": false})
	oldPPN := createTaxCode(t, srv.URL, admin, ppn12("PPN11"))
	if res := updateTaxCode(t, srv.URL, admin, oldPPN.ID, map[string]any{"name": oldPPN.Name, "is_active": false, "version": oldPPN.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate PPN11: status %d; body %s", res.status, res.body)
	}

	res := call(t, http.MethodGet, srv.URL+"/api/v1/items/form-options", nil, admin)
	if res.status != http.StatusOK {
		t.Fatalf("form options: status %d; body %s", res.status, res.body)
	}
	var options struct {
		RevenueAccounts []ref `json:"revenue_accounts"`
		TaxCodes        []ref `json:"tax_codes"`
	}
	if err := json.Unmarshal(res.body, &options); err != nil {
		t.Fatalf("decode %s: %v", res.body, err)
	}
	codes := func(refs []ref) string {
		out := make([]string, 0, len(refs))
		for _, r := range refs {
			out = append(out, r.Code)
		}
		return strings.Join(out, ",")
	}
	if got := codes(options.RevenueAccounts); got != "4101,4102" {
		t.Errorf("revenue accounts = %s, want 4101,4102 (not the inactive 4103, header 4000 or expense 6101)", got)
	}
	if got := codes(options.TaxCodes); got != "PPN12" {
		t.Errorf("tax codes = %s, want PPN12 (not the inactive PPN11)", got)
	}
}

func TestAnItemIsSavedTogetherWithItsSalesSettingsOrNotAtAll(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	closedRevenue := createAccount(t, srv.URL, admin, map[string]any{"code": "4103", "name": "Pendapatan Lama", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	closing := changeOf(closedRevenue)
	closing["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, closedRevenue.ID, closing); res.status != http.StatusOK {
		t.Fatalf("deactivate 4103: status %d; body %s", res.status, res.body)
	}
	revenueHeader := createAccount(t, srv.URL, admin, map[string]any{"code": "4000", "name": "Pendapatan", "account_type": "REVENUE", "is_postable": false})
	oldPPN := createTaxCode(t, srv.URL, admin, ppn12("PPN11"))
	if res := updateTaxCode(t, srv.URL, admin, oldPPN.ID, map[string]any{"name": oldPPN.Name, "is_active": false, "version": oldPPN.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate PPN11: status %d; body %s", res.status, res.body)
	}
	createItem(t, srv.URL, admin, w.itemBody("OS-01"))

	with := func(changes map[string]any) map[string]any {
		body := w.itemBody("BARU")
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
		{"an expense account", with(map[string]any{"revenue_account_id": w.salaries.ID}), []string{"revenue_account_id"}},
		{"an Akun Header", with(map[string]any{"revenue_account_id": revenueHeader.ID}), []string{"revenue_account_id"}},
		{"an inactive account", with(map[string]any{"revenue_account_id": closedRevenue.ID}), []string{"revenue_account_id"}},
		{"no such account", with(map[string]any{"revenue_account_id": "019a0000-0000-7000-8000-000000000000"}), []string{"revenue_account_id"}},
		{"an inactive tax code", with(map[string]any{"default_tax_code_id": oldPPN.ID}), []string{"default_tax_code_id"}},
		{"code taken, ignoring case", with(map[string]any{"code": "os-01"}), []string{"code"}},
		// A taken code breaks the unique index, which ends the transaction: the settings are
		// checked before it, so they are still in the same answer.
		{
			"code taken and an inactive account",
			with(map[string]any{"code": "OS-01", "revenue_account_id": closedRevenue.ID}),
			[]string{"code", "revenue_account_id"},
		},
		{
			"every mistake at once",
			with(map[string]any{"code": " ", "name": "", "unit": " ", "revenue_account_id": w.cash.ID, "default_tax_code_id": oldPPN.ID}),
			[]string{"code", "default_tax_code_id", "name", "revenue_account_id", "unit"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/items", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	// Each rejected BARU was inserted into core before its settings failed; none was kept, so
	// the code is still free.
	if got := itemCodes(listItems(t, srv.URL, admin, "").Items); got != "JASA,OS-01" {
		t.Errorf("items after rejected creates = %s, want JASA,OS-01", got)
	}
	createItem(t, srv.URL, admin, w.itemBody("BARU"))
}

func TestChangingAnItemKeepsItsCodeAndNeedsTheCurrentVersion(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := createAccount(t, srv.URL, admin, map[string]any{"code": "4102", "name": "Pendapatan Fee Manajemen", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	os := createItem(t, srv.URL, admin, w.itemBody("OS-01"))

	// The code is not part of a change: sending it changes nothing.
	res := updateItem(t, srv.URL, admin, os.ID, map[string]any{
		"code": "LAIN", "name": "Jasa Outsourcing Satpam", "unit": " Paket ", "revenue_account_id": otherRevenue.ID,
		"is_active": false, "version": os.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	got := res.item(t)
	if got.Code != "OS-01" || got.Name != "Jasa Outsourcing Satpam" || got.Unit != "Paket" || got.IsActive || got.Version != 2 {
		t.Errorf("updated = %+v, want code OS-01 kept, renamed, Paket, inactive, version 2", got)
	}
	if got.RevenueAccount == nil || got.RevenueAccount.Code != "4102" || got.DefaultTaxCode != nil {
		t.Errorf("settings = %+v / %+v, want 4102 and the default Tax Code removed", got.RevenueAccount, got.DefaultTaxCode)
	}
	if page := listItems(t, srv.URL, admin, "?is_active=true"); itemCodes(page.Items) != "JASA" || page.Total != 1 {
		t.Errorf("active items = %s (total %d), want only the world's JASA", itemCodes(page.Items), page.Total)
	}

	stale := updateItem(t, srv.URL, admin, os.ID, map[string]any{
		"name": "X", "unit": "Orang", "revenue_account_id": w.revenue.ID, "is_active": true, "version": os.Version,
	})
	if stale.status != http.StatusConflict {
		t.Errorf("stale version: status %d, want 409; body %s", stale.status, stale.body)
	}
	invalid := updateItem(t, srv.URL, admin, os.ID, map[string]any{
		"name": "Jasa Baru", "unit": "Orang", "revenue_account_id": w.salaries.ID, "is_active": true, "version": got.Version,
	})
	if fields := invalid.invalidFields(t); !slices.Equal(fields, []string{"revenue_account_id"}) {
		t.Errorf("expense account: fields %v, want [revenue_account_id]; body %s", fields, invalid.body)
	}
	// The rejected change of the account rolled the rename back with it.
	if kept := listItems(t, srv.URL, admin, "").Items[1]; kept.Code != "OS-01" || kept.Name != "Jasa Outsourcing Satpam" || kept.Version != 2 || kept.IsActive {
		t.Errorf("after a rejected change = %+v, want it unchanged at version 2", kept)
	}
	missing := updateItem(t, srv.URL, admin, "019a0000-0000-7000-8000-000000000000", map[string]any{
		"name": "X", "unit": "Orang", "revenue_account_id": w.revenue.ID, "is_active": true, "version": 1,
	})
	if missing.status != http.StatusNotFound {
		t.Errorf("unknown item: status %d, want 404; body %s", missing.status, missing.body)
	}
}

func TestItemsNeedTheirPermissions(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"item.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := w.srv
	admin := w.admin
	os := createItem(t, srv.URL, admin, w.itemBody("OS-01"))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	change := w.itemBody("OS-01")
	change["is_active"], change["version"] = true, os.Version
	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without item.read", call(t, http.MethodGet, srv.URL+"/api/v1/items", nil, warehouse), http.StatusForbidden},
		{"form options without item.read", call(t, http.MethodGet, srv.URL+"/api/v1/items/form-options", nil, warehouse), http.StatusForbidden},
		{"create without item.create", call(t, http.MethodPost, srv.URL+"/api/v1/items", w.itemBody("BARU"), reader), http.StatusForbidden},
		{"update without item.update", updateItem(t, srv.URL, reader, os.ID, change), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/items", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listItems(t, srv.URL, reader, ""); itemCodes(page.Items) != "JASA,OS-01" {
		t.Errorf("reader sees %s, want JASA,OS-01", itemCodes(page.Items))
	}
}
