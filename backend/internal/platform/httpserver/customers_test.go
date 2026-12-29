package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

type customer struct {
	ID             string         `json:"id"`
	Code           string         `json:"code"`
	Name           string         `json:"name"`
	NPWP           *string        `json:"npwp"`
	NITKU          *string        `json:"nitku"`
	BillingAddress string         `json:"billing_address"`
	PaymentTerm    paymentTermRef `json:"payment_term"`
	WithholdsPPh23 bool           `json:"withholds_pph23"`
	VATCollector   string         `json:"vat_collector"`
	IsActive       bool           `json:"is_active"`
	Version        int            `json:"version"`
	UpdatedBy      struct {
		Email string `json:"email"`
	} `json:"updated_by"`
	CreatedAt time.Time `json:"created_at"`
	CreatedBy struct {
		Email string `json:"email"`
	} `json:"created_by"`
	UpdatedAt time.Time `json:"updated_at"`
}

type customerPage struct {
	Items []customer `json:"items"`
	Total int        `json:"total"`
}

func (r response) customer(t *testing.T) customer {
	t.Helper()
	var got customer
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode customer %s: %v", r.body, err)
	}
	return got
}

const (
	sinarNPWP = "0012345678901000"
	// Sinar Jaya's head office and Surabaya branch share its NPWP and differ by NITKU.
	sinarHeadOffice = sinarNPWP + "000000"
	sinarSurabaya   = sinarNPWP + "000001"
)

func customerBody(code string) map[string]any {
	return map[string]any{
		"code": code, "name": "PT Sinar Jaya", "npwp": sinarNPWP, "nitku": sinarHeadOffice,
		"billing_address": "Jl. Gatot Subroto 1, Jakarta",
	}
}

// termNamed is the id of the Payment Term of that name, which it makes when there is none.
func termNamed(t *testing.T, baseURL string, cookie *http.Cookie, name string, days int) string {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/payment-terms?search="+url.QueryEscape(name), nil, cookie)
	var page paymentTermPage
	if err := json.Unmarshal(res.body, &page); err != nil || res.status != http.StatusOK {
		t.Fatalf("find payment term %s: status %d body %s err %v", name, res.status, res.body, err)
	}
	for _, term := range page.Items {
		if term.Name == name {
			return term.ID
		}
	}
	made := call(t, http.MethodPost, baseURL+"/api/v1/payment-terms", netTerm(name, days), cookie)
	if made.status != http.StatusCreated {
		t.Fatalf("create payment term %s: status %d body %s", name, made.status, made.body)
	}
	return made.paymentTerm(t).ID
}

// createCustomer posts body and fails the test unless the Customer is created.
func createCustomer(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) customer {
	t.Helper()
	if _, chosen := body["payment_term_id"]; !chosen {
		// A Customer on Net 30 unless the test chooses its term.
		body["payment_term_id"] = termNamed(t, baseURL, cookie, "Net 30", 30)
	}
	res := call(t, http.MethodPost, baseURL+"/api/v1/customers", body, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create customer %v: status %d, want 201; body %s", body["code"], res.status, res.body)
	}
	return res.customer(t)
}

func listCustomers(t *testing.T, baseURL string, cookie *http.Cookie, query string) customerPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/customers"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list customers%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page customerPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode page %s: %v", res.body, err)
	}
	return page
}

func customerCodes(items []customer) string {
	out := make([]string, 0, len(items))
	for _, c := range items {
		out = append(out, c.Code)
	}
	return strings.Join(out, ",")
}

func updateCustomer(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/customers/"+id, body, cookie)
}

func TestSalesAdminCreatesCustomersWhoseBranchesShareAnNPWP(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin

	body := customerBody(" SJ-JKT ")
	body["name"] = " PT Sinar Jaya "
	head := createCustomer(t, srv.URL, admin, body)
	branch := customerBody("SJ-SBY")
	branch["name"], branch["nitku"] = "PT Sinar Jaya Cabang Surabaya", sinarSurabaya
	createCustomer(t, srv.URL, admin, branch)
	cash := createCustomer(t, srv.URL, admin, map[string]any{
		"code": "TUNAI", "name": "Pembeli Tunai", "npwp": "", "billing_address": "Jakarta",
		"payment_term_id": termNamed(t, srv.URL, admin, "Net 0", 0),
	})

	if head.Code != "SJ-JKT" || head.Name != "PT Sinar Jaya" || !head.IsActive || head.Version != 1 || head.PaymentTerm.Name != "Net 30" || head.PaymentTerm.NetDays != 30 {
		t.Errorf("created = %+v, want trimmed, active, version 1, on Net 30", head)
	}
	if head.NPWP == nil || *head.NPWP != sinarNPWP || head.NITKU == nil || *head.NITKU != sinarHeadOffice {
		t.Errorf("created NPWP/NITKU = %v/%v, want %s/%s", head.NPWP, head.NITKU, sinarNPWP, sinarHeadOffice)
	}
	if cash.NPWP != nil || cash.NITKU != nil {
		t.Errorf("customer without NPWP = %v/%v, want both absent", cash.NPWP, cash.NITKU)
	}
	if head.UpdatedBy.Email != adminEmail {
		t.Errorf("updated_by = %q, want the administrator", head.UpdatedBy.Email)
	}
	if page := listCustomers(t, srv.URL, admin, ""); customerCodes(page.Items) != "SJ-JKT,SJ-SBY,TUNAI" || page.Total != 3 {
		t.Errorf("list = %s (total %d), want SJ-JKT,SJ-SBY,TUNAI (total 3)", customerCodes(page.Items), page.Total)
	}
}

func TestCustomersAreSearchedByCodeNameOrNPWP(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	createCustomer(t, srv.URL, admin, customerBody("SJ-JKT"))
	createCustomer(t, srv.URL, admin, map[string]any{
		"code": "MAJU", "name": "CV Maju 100% Jaya", "npwp": "0098765432101000",
		"billing_address": "Bandung", "payment_term_id": termNamed(t, srv.URL, admin, "Net 14", 14),
	})

	for search, want := range map[string]string{
		"sj-":          "SJ-JKT",
		"sinar":        "SJ-JKT",
		"98765":        "MAJU",
		"100%":         "MAJU",
		"%":            "MAJU",
		"_":            "",
		"  ":           "MAJU,SJ-JKT",
		"tidak ada ya": "",
	} {
		query := "?search=" + url.QueryEscape(search)
		if got := customerCodes(listCustomers(t, srv.URL, admin, query).Items); got != want {
			t.Errorf("search %q = %q, want %q", search, got, want)
		}
	}
}

func TestACustomerNeedsAUniqueCodeAndAnNITKUExtendingItsNPWP(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	createCustomer(t, srv.URL, admin, customerBody("SJ-JKT"))
	gone := createPaymentTerm(t, in, netTerm("Net 7", 7))
	if res := updatePaymentTerm(t, in, admin, gone.ID, map[string]any{"name": "Net 7", "net_days": 7, "is_active": false, "version": gone.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 7: status %d body %s", res.status, res.body)
	}

	with := func(changes map[string]any) map[string]any {
		body := customerBody("BARU")
		body["payment_term_id"] = termNamed(t, srv.URL, admin, "Net 30", 30)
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
		{"blank code, name and address", with(map[string]any{"code": " ", "name": "", "billing_address": " "}), []string{"billing_address", "code", "name"}},
		{"code taken, ignoring case", with(map[string]any{"code": "sj-jkt"}), []string{"code"}},
		{"NPWP of 15 digits", with(map[string]any{"npwp": "001234567890100", "nitku": ""}), []string{"npwp"}},
		{"NITKU of 21 digits", with(map[string]any{"nitku": sinarNPWP + "00000"}), []string{"nitku"}},
		{"NITKU without an NPWP", with(map[string]any{"npwp": ""}), []string{"nitku"}},
		{"NITKU of another NPWP", with(map[string]any{"nitku": "0099999999999000000000"}), []string{"nitku"}},
		{"an unknown payment term", with(map[string]any{"payment_term_id": "0198c5a8-0000-7000-8000-000000000000"}), []string{"payment_term_id"}},
		{"an inactive payment term", with(map[string]any{"payment_term_id": gone.ID}), []string{"payment_term_id"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/customers", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if got := listCustomers(t, srv.URL, admin, "").Total; got != 1 {
		t.Errorf("total after rejected creates = %d, want 1", got)
	}
}

func TestChangingACustomerKeepsItsCodeAndNeedsTheCurrentVersion(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	sj := createCustomer(t, srv.URL, admin, customerBody("SJ-JKT"))

	// The code is not part of a change: sending it changes nothing.
	res := updateCustomer(t, srv.URL, admin, sj.ID, map[string]any{
		"code": "LAIN", "name": "PT Sinar Jaya Abadi", "npwp": "", "nitku": "",
		"billing_address": " Jl. Sudirman 2, Jakarta ", "payment_term_id": termNamed(t, srv.URL, admin, "Net 45", 45),
		"is_active": false, "version": sj.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	got := res.customer(t)
	if got.Code != "SJ-JKT" || got.Name != "PT Sinar Jaya Abadi" || got.BillingAddress != "Jl. Sudirman 2, Jakarta" ||
		got.PaymentTerm.NetDays != 45 || got.IsActive || got.Version != sj.Version+1 {
		t.Errorf("updated = %+v, want same code, new data, inactive, next version", got)
	}
	if got.NPWP != nil || got.NITKU != nil {
		t.Errorf("cleared NPWP/NITKU = %v/%v, want both absent", got.NPWP, got.NITKU)
	}
	for query, want := range map[string]string{"?is_active=true": "", "?is_active=false": "SJ-JKT"} {
		if page := listCustomers(t, srv.URL, admin, query); customerCodes(page.Items) != want {
			t.Errorf("%s = %s, want %q", query, customerCodes(page.Items), want)
		}
	}

	invalid := updateCustomer(t, srv.URL, admin, sj.ID, map[string]any{
		"name": "X", "nitku": sinarHeadOffice, "billing_address": "X", "payment_term_id": got.PaymentTerm.ID, "is_active": true, "version": got.Version,
	})
	if fields := invalid.invalidFields(t); !slices.Equal(fields, []string{"nitku"}) {
		t.Errorf("NITKU without NPWP on update: invalid fields %v, want [nitku]; body %s", fields, invalid.body)
	}
	change := map[string]any{"name": "Basi", "billing_address": "X", "payment_term_id": got.PaymentTerm.ID, "is_active": true, "version": sj.Version}
	stale := updateCustomer(t, srv.URL, admin, sj.ID, change)
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	missing := updateCustomer(t, srv.URL, admin, "00000000-0000-7000-8000-000000000000", change)
	if missing.status != http.StatusNotFound {
		t.Errorf("unknown customer: status %d, want 404", missing.status)
	}
}

func TestACustomerReadByItsIDNamesWhoMadeItAndWhoLastChangedIt(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "penagih@jsm.co.id", map[string][]string{"Penagih": {"customer.read", "customer.update"}})
	srv := in.srv
	made := createCustomer(t, srv.URL, in.admin, customerBody("SJ-JKT"))
	clerk := loginAs(t, srv.URL, "penagih@jsm.co.id")
	res := updateCustomer(t, srv.URL, clerk, made.ID, map[string]any{
		"name": "PT Sinar Jaya Abadi", "billing_address": "Jakarta", "payment_term_id": made.PaymentTerm.ID,
		"is_active": true, "version": made.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d body %s", res.status, res.body)
	}

	read := call(t, http.MethodGet, srv.URL+"/api/v1/customers/"+made.ID, nil, clerk)
	if read.status != http.StatusOK {
		t.Fatalf("read: status %d body %s", read.status, read.body)
	}
	got := read.customer(t)
	if got.Name != "PT Sinar Jaya Abadi" || got.Version != made.Version+1 {
		t.Errorf("read = %+v, want the changed Customer", got)
	}
	if got.CreatedBy.Email != adminEmail || got.UpdatedBy.Email != "penagih@jsm.co.id" {
		t.Errorf("made by %q, changed by %q; want the administrator then the clerk", got.CreatedBy.Email, got.UpdatedBy.Email)
	}
	if got.CreatedAt.IsZero() || got.UpdatedAt.Before(got.CreatedAt) {
		t.Errorf("created_at %v, updated_at %v", got.CreatedAt, got.UpdatedAt)
	}
}

func TestCustomersNeedTheirPermissions(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"customer.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := in.srv
	sj := createCustomer(t, srv.URL, in.admin, customerBody("SJ-JKT"))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")
	change := map[string]any{"name": "X", "billing_address": "X", "payment_term_id": sj.PaymentTerm.ID, "is_active": true, "version": sj.Version}

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without customer.read", call(t, http.MethodGet, srv.URL+"/api/v1/customers", nil, warehouse), http.StatusForbidden},
		{"create without customer.create", call(t, http.MethodPost, srv.URL+"/api/v1/customers", customerBody("BARU"), reader), http.StatusForbidden},
		{"update without customer.update", updateCustomer(t, srv.URL, reader, sj.ID, change), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/customers", nil), http.StatusUnauthorized},
		{"read without customer.read", call(t, http.MethodGet, srv.URL+"/api/v1/customers/"+sj.ID, nil, warehouse), http.StatusForbidden},
		{"read with customer.read", call(t, http.MethodGet, srv.URL+"/api/v1/customers/"+sj.ID, nil, reader), http.StatusOK},
		{"read without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/customers/"+sj.ID, nil), http.StatusUnauthorized},
		{"read an unknown Customer", call(t, http.MethodGet, srv.URL+"/api/v1/customers/00000000-0000-7000-8000-000000000000", nil, in.admin), http.StatusNotFound},
		{"delete is not offered", call(t, http.MethodDelete, srv.URL+"/api/v1/customers/"+sj.ID, nil, in.admin), http.StatusMethodNotAllowed},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listCustomers(t, srv.URL, reader, ""); customerCodes(page.Items) != "SJ-JKT" {
		t.Errorf("reader sees %s, want SJ-JKT", customerCodes(page.Items))
	}
}

func TestACustomerIsNoPPh23WithholderUntilItIsMarkedOneAndAChangeReplacesTheMark(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	plain := createCustomer(t, srv.URL, admin, customerBody("SJ-JKT"))
	body := customerBody("SJ-SBY")
	body["withholds_pph23"] = true
	withholder := createCustomer(t, srv.URL, admin, body)

	if plain.WithholdsPPh23 || !withholder.WithholdsPPh23 {
		t.Fatalf("created withholds_pph23 = %v and %v, want false by default and true when sent", plain.WithholdsPPh23, withholder.WithholdsPPh23)
	}
	change := func(c customer, withholds bool) response {
		return updateCustomer(t, srv.URL, admin, c.ID, map[string]any{
			"name": c.Name, "billing_address": c.BillingAddress, "payment_term_id": c.PaymentTerm.ID,
			"is_active": true, "version": c.Version, "withholds_pph23": withholds,
		})
	}
	if got := change(plain, true).customer(t); !got.WithholdsPPh23 {
		t.Errorf("marked = %+v, want withholds_pph23 true", got)
	}
	// An update says everything about the Customer: leaving the mark out clears it.
	cleared := updateCustomer(t, srv.URL, admin, withholder.ID, map[string]any{
		"name": withholder.Name, "billing_address": withholder.BillingAddress, "payment_term_id": withholder.PaymentTerm.ID,
		"is_active": true, "version": withholder.Version,
	})
	if got := cleared.customer(t); got.WithholdsPPh23 {
		t.Errorf("update without the mark = %+v, want withholds_pph23 false", got)
	}
	var listed []string
	for _, c := range listCustomers(t, srv.URL, admin, "").Items {
		listed = append(listed, fmt.Sprintf("%s=%v", c.Code, c.WithholdsPPh23))
	}
	if got := strings.Join(listed, ","); got != "SJ-JKT=true,SJ-SBY=false" {
		t.Errorf("listed marks = %s, want SJ-JKT=true,SJ-SBY=false", got)
	}
}
