package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

type vendor struct {
	ID                string         `json:"id"`
	Code              string         `json:"code"`
	Name              string         `json:"name"`
	VendorType        string         `json:"vendor_type"`
	NPWP              *string        `json:"npwp"`
	NITKU             *string        `json:"nitku"`
	IsPKP             bool           `json:"is_pkp"`
	Address           *string        `json:"address"`
	PaymentTerm       paymentTermRef `json:"payment_term"`
	BankName          *string        `json:"bank_name"`
	BankAccountNumber *string        `json:"bank_account_number"`
	BankAccountHolder *string        `json:"bank_account_holder"`
	IsActive          bool           `json:"is_active"`
	Version           int            `json:"version"`
	UpdatedBy         struct {
		Email string `json:"email"`
	} `json:"updated_by"`
	CreatedAt time.Time `json:"created_at"`
	CreatedBy struct {
		Email string `json:"email"`
	} `json:"created_by"`
	UpdatedAt time.Time `json:"updated_at"`
}

type vendorPage struct {
	Items []vendor `json:"items"`
	Total int      `json:"total"`
}

func vendorBody(code string) map[string]any {
	return map[string]any{
		"code": code, "name": "PT Mitra Teknik", "vendor_type": "COMPANY",
		"npwp": sinarNPWP, "nitku": sinarHeadOffice, "is_pkp": true,
	}
}

// createVendor posts body and fails the test unless the Vendor is created.
func createVendor(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) vendor {
	t.Helper()
	if _, chosen := body["payment_term_id"]; !chosen {
		body["payment_term_id"] = termNamed(t, baseURL, cookie, "Net 30", 30)
	}
	res := call(t, http.MethodPost, baseURL+"/api/v1/vendors", body, cookie)
	if res.status != http.StatusCreated {
		t.Fatalf("create vendor %v: status %d, want 201; body %s", body["code"], res.status, res.body)
	}
	return decodeInto[vendor](t, res)
}

func listVendors(t *testing.T, baseURL string, cookie *http.Cookie, query string) vendorPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/vendors"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list vendors%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	return decodeInto[vendorPage](t, res)
}

func vendorCodes(items []vendor) string {
	out := make([]string, 0, len(items))
	for _, v := range items {
		out = append(out, v.Code)
	}
	return strings.Join(out, ",")
}

// vendorChange is an update body that keeps everything v holds, apart from changes.
func vendorChange(v vendor, changes map[string]any) map[string]any {
	text := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	body := map[string]any{
		"name": v.Name, "vendor_type": v.VendorType, "npwp": text(v.NPWP), "nitku": text(v.NITKU),
		"is_pkp": v.IsPKP, "address": text(v.Address), "payment_term_id": v.PaymentTerm.ID,
		"bank_name": text(v.BankName), "bank_account_number": text(v.BankAccountNumber),
		"bank_account_holder": text(v.BankAccountHolder), "is_active": v.IsActive, "version": v.Version,
	}
	for k, value := range changes {
		body[k] = value
	}
	return body
}

func updateVendor(t *testing.T, baseURL string, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, baseURL+"/api/v1/vendors/"+id, body, cookie)
}

func TestPurchasingStaffRecordsAVendorWithItsTaxIdentityAndBankAccount(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin

	body := vendorBody(" MT-01 ")
	body["name"], body["address"] = " PT Mitra Teknik ", " Jl. Raya Bekasi 5 "
	body["bank_name"], body["bank_account_number"], body["bank_account_holder"] = " BCA ", " 1234567890 ", " PT Mitra Teknik "
	full := createVendor(t, srv.URL, admin, body)
	// A person without NPWP, address, or bank account.
	plain := createVendor(t, srv.URL, admin, map[string]any{"code": "BUDI", "name": "Budi", "vendor_type": "INDIVIDUAL"})

	if full.Code != "MT-01" || full.Name != "PT Mitra Teknik" || full.VendorType != "COMPANY" || !full.IsPKP ||
		!full.IsActive || full.Version != 1 || full.PaymentTerm.Name != "Net 30" || full.UpdatedBy.Email != adminEmail {
		t.Errorf("created = %+v, want trimmed, PKP, active, version 1, on Net 30, by the administrator", full)
	}
	for field, got := range map[string]*string{
		sinarNPWP: full.NPWP, sinarHeadOffice: full.NITKU, "Jl. Raya Bekasi 5": full.Address,
		"BCA": full.BankName, "1234567890": full.BankAccountNumber, "PT Mitra Teknik": full.BankAccountHolder,
	} {
		if got == nil || *got != field {
			t.Errorf("created holds %v, want %q", got, field)
		}
	}
	if plain.IsPKP || plain.NPWP != nil || plain.NITKU != nil || plain.Address != nil ||
		plain.BankName != nil || plain.BankAccountNumber != nil || plain.BankAccountHolder != nil {
		t.Errorf("vendor with only the required fields = %+v, want the rest absent and not PKP", plain)
	}
	if page := listVendors(t, srv.URL, admin, ""); vendorCodes(page.Items) != "BUDI,MT-01" || page.Total != 2 {
		t.Errorf("list = %s (total %d), want BUDI,MT-01 (total 2)", vendorCodes(page.Items), page.Total)
	}
	for search, want := range map[string]string{"mt-": "MT-01", "budi": "BUDI", "0012345": "MT-01", "%": ""} {
		if got := vendorCodes(listVendors(t, srv.URL, admin, "?search="+url.QueryEscape(search)).Items); got != want {
			t.Errorf("search %q = %q, want %q", search, got, want)
		}
	}
}

func TestAVendorNeedsAUniqueCodeAConsistentTaxIdentityAndAWholeBankAccount(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	createVendor(t, srv.URL, admin, vendorBody("MT-01"))
	gone := createPaymentTerm(t, in, netTerm("Net 7", 7))
	if res := updatePaymentTerm(t, in, admin, gone.ID, map[string]any{"name": "Net 7", "net_days": 7, "is_active": false, "version": gone.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 7: status %d body %s", res.status, res.body)
	}

	with := func(changes map[string]any) map[string]any {
		body := vendorBody("BARU")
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
		{"blank code and name", with(map[string]any{"code": " ", "name": ""}), []string{"code", "name"}},
		{"code taken, ignoring case", with(map[string]any{"code": "mt-01"}), []string{"code"}},
		{"an unknown type", with(map[string]any{"vendor_type": "COOPERATIVE"}), []string{"vendor_type"}},
		{"NPWP of 15 digits", with(map[string]any{"npwp": "001234567890100", "nitku": ""}), []string{"npwp"}},
		{"NITKU of 21 digits", with(map[string]any{"nitku": sinarNPWP + "00000"}), []string{"nitku"}},
		{"NITKU of another NPWP", with(map[string]any{"nitku": "0099999999999000000000"}), []string{"nitku"}},
		{"PKP without an NPWP", with(map[string]any{"npwp": "", "nitku": ""}), []string{"is_pkp"}},
		{"a bank name alone", with(map[string]any{"bank_name": "BCA"}), []string{"bank_account_holder", "bank_account_number"}},
		{"a number without a bank or holder", with(map[string]any{"bank_account_number": "123"}), []string{"bank_account_holder", "bank_name"}},
		{"a number that is not digits", with(map[string]any{"bank_name": "BCA", "bank_account_number": "12-3", "bank_account_holder": "Budi"}), []string{"bank_account_number"}},
		{"an unknown payment term", with(map[string]any{"payment_term_id": "0198c5a8-0000-7000-8000-000000000000"}), []string{"payment_term_id"}},
		{"an inactive payment term", with(map[string]any{"payment_term_id": gone.ID}), []string{"payment_term_id"}},
		{"too long texts", with(map[string]any{
			"name": strings.Repeat("a", 101), "address": strings.Repeat("a", 501),
			"bank_name": strings.Repeat("a", 101), "bank_account_number": strings.Repeat("1", 31), "bank_account_holder": strings.Repeat("a", 101),
		}), []string{"address", "bank_account_holder", "bank_account_number", "bank_name", "name"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, srv.URL+"/api/v1/vendors", tc.body, admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if got := listVendors(t, srv.URL, admin, "").Total; got != 1 {
		t.Errorf("total after rejected creates = %d, want 1", got)
	}
}

func TestChangingAVendorKeepsItsCodeAndNeedsTheCurrentVersion(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin
	body := vendorBody("MT-01")
	old := createPaymentTerm(t, in, netTerm("Net 14", 14))
	body["payment_term_id"] = old.ID
	v := createVendor(t, srv.URL, admin, body)
	if res := updatePaymentTerm(t, in, admin, old.ID, map[string]any{"name": "Net 14", "net_days": 14, "is_active": false, "version": old.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 14: status %d body %s", res.status, res.body)
	}

	// PKP may always be switched off and the NPWP cleared; a term it already holds stays.
	res := updateVendor(t, srv.URL, admin, v.ID, vendorChange(v, map[string]any{
		"code": "LAIN", "name": "PT Mitra Baru", "vendor_type": "GOVERNMENT", "npwp": "", "nitku": "", "is_pkp": false, "is_active": false,
	}))
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	got := decodeInto[vendor](t, res)
	if got.Code != "MT-01" || got.Name != "PT Mitra Baru" || got.VendorType != "GOVERNMENT" || got.NPWP != nil ||
		got.IsPKP || got.IsActive || got.PaymentTerm.Name != "Net 14" || got.Version != v.Version+1 {
		t.Errorf("updated = %+v, want the same code and term, new data, inactive, next version", got)
	}
	for query, want := range map[string]string{"?is_active=true": "", "?is_active=false": "MT-01"} {
		if page := listVendors(t, srv.URL, admin, query); vendorCodes(page.Items) != want {
			t.Errorf("%s = %s, want %q", query, vendorCodes(page.Items), want)
		}
	}

	stale := updateVendor(t, srv.URL, admin, v.ID, vendorChange(v, nil))
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	missing := updateVendor(t, srv.URL, admin, "00000000-0000-7000-8000-000000000000", vendorChange(got, nil))
	if missing.status != http.StatusNotFound {
		t.Errorf("unknown vendor: status %d, want 404", missing.status)
	}
}

func TestAVendorReadByItsIDNamesWhoMadeItAndWhoLastChangedIt(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "pembelian@jsm.co.id", map[string][]string{"Pembelian": {"vendor.read", "vendor.update"}})
	srv := in.srv
	made := createVendor(t, srv.URL, in.admin, vendorBody("MT-01"))
	buyer := loginAs(t, srv.URL, "pembelian@jsm.co.id")
	res := updateVendor(t, srv.URL, buyer, made.ID, vendorChange(made, map[string]any{"name": "PT Mitra Baru"}))
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d body %s", res.status, res.body)
	}

	read := call(t, http.MethodGet, srv.URL+"/api/v1/vendors/"+made.ID, nil, buyer)
	if read.status != http.StatusOK {
		t.Fatalf("read: status %d body %s", read.status, read.body)
	}
	got := decodeInto[vendor](t, read)
	if got.Name != "PT Mitra Baru" || got.Version != made.Version+1 {
		t.Errorf("read = %+v, want the changed Vendor", got)
	}
	if got.CreatedBy.Email != adminEmail || got.UpdatedBy.Email != "pembelian@jsm.co.id" {
		t.Errorf("made by %q, changed by %q; want the administrator then the clerk", got.CreatedBy.Email, got.UpdatedBy.Email)
	}
	if got.CreatedAt.IsZero() || got.UpdatedAt.Before(got.CreatedAt) {
		t.Errorf("created_at %v, updated_at %v", got.CreatedAt, got.UpdatedAt)
	}
}

func TestVendorsNeedTheirPermissions(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"vendor.read"}})
	grantUser(t, in.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := in.srv
	v := createVendor(t, srv.URL, in.admin, vendorBody("MT-01"))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without vendor.read", call(t, http.MethodGet, srv.URL+"/api/v1/vendors", nil, warehouse), http.StatusForbidden},
		{"form options without vendor.read", call(t, http.MethodGet, srv.URL+"/api/v1/vendors/form-options", nil, warehouse), http.StatusForbidden},
		{"create without vendor.create", call(t, http.MethodPost, srv.URL+"/api/v1/vendors", vendorBody("BARU"), reader), http.StatusForbidden},
		{"update without vendor.update", updateVendor(t, srv.URL, reader, v.ID, vendorChange(v, nil)), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/vendors", nil), http.StatusUnauthorized},
		{"read without vendor.read", call(t, http.MethodGet, srv.URL+"/api/v1/vendors/"+v.ID, nil, warehouse), http.StatusForbidden},
		{"read with vendor.read", call(t, http.MethodGet, srv.URL+"/api/v1/vendors/"+v.ID, nil, reader), http.StatusOK},
		{"read without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/vendors/"+v.ID, nil), http.StatusUnauthorized},
		{"read an unknown Vendor", call(t, http.MethodGet, srv.URL+"/api/v1/vendors/00000000-0000-7000-8000-000000000000", nil, in.admin), http.StatusNotFound},
		{"delete is not offered", call(t, http.MethodDelete, srv.URL+"/api/v1/vendors/"+v.ID, nil, in.admin), http.StatusMethodNotAllowed},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listVendors(t, srv.URL, reader, ""); vendorCodes(page.Items) != "MT-01" {
		t.Errorf("reader sees %s, want MT-01", vendorCodes(page.Items))
	}
}

func TestAPaymentTermKeepsItsNumbersOnceAVendorRefersToIt(t *testing.T) {
	in := newInstance(t)
	term := createPaymentTerm(t, in, netTerm("Net 45", 45))
	body := vendorBody("MT-01")
	body["payment_term_id"] = term.ID
	createVendor(t, in.srv.URL, in.admin, body)

	res := updatePaymentTerm(t, in, in.admin, term.ID, map[string]any{"name": "Net 45", "net_days": 60, "is_active": true, "version": term.Version})
	if got := res.invalidFields(t); !slices.Equal(got, []string{"net_days"}) {
		t.Errorf("invalid fields = %v, want [net_days]; body %s", got, res.body)
	}
}

func TestAVendorFormOffersOnlyActivePaymentTerms(t *testing.T) {
	in := newInstance(t)
	createPaymentTerm(t, in, netTerm("Net 30", 30))
	gone := createPaymentTerm(t, in, netTerm("Net 7", 7))
	if res := updatePaymentTerm(t, in, in.admin, gone.ID, map[string]any{"name": "Net 7", "net_days": 7, "is_active": false, "version": gone.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 7: status %d body %s", res.status, res.body)
	}

	res := call(t, http.MethodGet, in.srv.URL+"/api/v1/vendors/form-options", nil, in.admin)
	options := decodeInto[struct {
		PaymentTerms []paymentTermRef `json:"payment_terms"`
	}](t, res)
	if res.status != http.StatusOK || len(options.PaymentTerms) != 1 || options.PaymentTerms[0].Name != "Net 30" {
		t.Errorf("form options: status %d body %s, want 200 with Net 30 alone", res.status, res.body)
	}
}
