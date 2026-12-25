package httpserver_test

import (
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// The names of the masters and a Customer's billing address are held to the limits of a
// document's texts, so they do not break lists and printed documents.

// ofLength is n characters, each two bytes long, so a limit counted in bytes fails these tests.
func ofLength(n int) string {
	return strings.Repeat("é", n)
}

// wantTooLong fails the test unless res refuses field, and only it, as longer than limit.
func wantTooLong(t *testing.T, action string, res response, field, limit string) {
	t.Helper()
	if got := res.invalidFields(t); len(got) != 1 || got[0] != field {
		t.Fatalf("%s: invalid fields = %v, want [%s]; body %s", action, got, field, res.body)
	}
	want := "paling banyak " + limit + " karakter"
	if got := res.fieldMessage(t, field); got != want {
		t.Errorf("%s: %s = %q, want %q", action, field, got, want)
	}
}

func TestACostCenterNameIsKeptWithin100Characters(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL+"/api/v1/cost-centers", in.admin
	body := func(code string, length int) map[string]any {
		return map[string]any{"code": code, "name": ofLength(length)}
	}

	wantTooLong(t, "create", call(t, http.MethodPost, url, body("PANJANG", 101), admin), "name", "100")
	made := createCostCenter(t, in.srv.URL, admin, "PAS", ofLength(100))

	change := map[string]any{"name": ofLength(101), "is_active": true, "version": made.Version}
	wantTooLong(t, "update", call(t, http.MethodPut, url+"/"+made.ID, change, admin), "name", "100")
	change["name"] = ofLength(100)
	if res := call(t, http.MethodPut, url+"/"+made.ID, change, admin); res.status != http.StatusOK {
		t.Errorf("update at the limit: status %d; body %s", res.status, res.body)
	}
}

func TestAnItemNameIsKeptWithin100Characters(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL + "/api/v1/items"
	body := func(code string, length int) map[string]any {
		body := w.itemBody(code)
		body["name"] = ofLength(length)
		return body
	}

	wantTooLong(t, "create", call(t, http.MethodPost, url, body("PANJANG", 101), w.admin), "name", "100")
	made := createItem(t, w.srv.URL, w.admin, body("PAS", 100))

	change := body("PAS", 101)
	delete(change, "code")
	change["is_active"], change["version"] = true, made.Version
	wantTooLong(t, "update", updateItem(t, w.srv.URL, w.admin, made.ID, change), "name", "100")
	change["name"] = ofLength(100)
	if res := updateItem(t, w.srv.URL, w.admin, made.ID, change); res.status != http.StatusOK {
		t.Errorf("update at the limit: status %d; body %s", res.status, res.body)
	}
}

func TestACustomerNameAndBillingAddressAreKeptWithinTheirLimits(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL + "/api/v1/customers"
	term := termNamed(t, w.srv.URL, w.admin, "Net 30", 30)
	body := func(code string, name, address int) map[string]any {
		return map[string]any{"code": code, "name": ofLength(name), "billing_address": ofLength(address), "payment_term_id": term}
	}

	wantTooLong(t, "create name", call(t, http.MethodPost, url, body("PANJANG", 101, 500), w.admin), "name", "100")
	wantTooLong(t, "create address", call(t, http.MethodPost, url, body("PANJANG", 100, 501), w.admin), "billing_address", "500")
	made := createCustomer(t, w.srv.URL, w.admin, body("PAS", 100, 500))

	change := func(name, address int) map[string]any {
		change := body("PAS", name, address)
		delete(change, "code")
		change["is_active"], change["version"] = true, made.Version
		return change
	}
	wantTooLong(t, "update name", updateCustomer(t, w.srv.URL, w.admin, made.ID, change(101, 500)), "name", "100")
	wantTooLong(t, "update address", updateCustomer(t, w.srv.URL, w.admin, made.ID, change(100, 501)), "billing_address", "500")
	if res := updateCustomer(t, w.srv.URL, w.admin, made.ID, change(100, 500)); res.status != http.StatusOK {
		t.Errorf("update at the limits: status %d; body %s", res.status, res.body)
	}
}

func TestAnAccountNameIsKeptWithin100Characters(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL+"/api/v1/accounts", in.admin
	body := func(code string, length int) map[string]any {
		return map[string]any{"code": code, "name": ofLength(length), "account_type": "ASSET", "is_postable": false}
	}

	wantTooLong(t, "create", call(t, http.MethodPost, url, body("1999", 101), admin), "name", "100")
	made := createAccount(t, in.srv.URL, admin, body("1000", 100))

	change := changeOf(made)
	change["name"] = ofLength(101)
	wantTooLong(t, "update", updateAccount(t, in.srv.URL, admin, made.ID, change), "name", "100")
	change["name"] = ofLength(100)
	if res := updateAccount(t, in.srv.URL, admin, made.ID, change); res.status != http.StatusOK {
		t.Errorf("update at the limit: status %d; body %s", res.status, res.body)
	}
}

func TestATaxCodeNameIsKeptWithin100Characters(t *testing.T) {
	in := newInstance(t)
	url, admin := in.srv.URL+"/api/v1/tax-codes", in.admin
	body := func(code string, length int) map[string]any {
		body := ppn12(code)
		body["name"] = ofLength(length)
		return body
	}

	wantTooLong(t, "create", call(t, http.MethodPost, url, body("PANJANG", 101), admin), "name", "100")
	made := createTaxCode(t, in.srv.URL, admin, body("PAS", 100))

	change := map[string]any{"name": ofLength(101), "is_active": true, "version": made.Version}
	wantTooLong(t, "update", updateTaxCode(t, in.srv.URL, admin, made.ID, change), "name", "100")
	change["name"] = ofLength(100)
	if res := updateTaxCode(t, in.srv.URL, admin, made.ID, change); res.status != http.StatusOK {
		t.Errorf("update at the limit: status %d; body %s", res.status, res.body)
	}
}

func TestACashAccountsTextsAreKeptWithinTheirLimits(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL + "/api/v1/cash-accounts"
	atLimit := bca(ofLength(100), w.createBankAsset(t, "1102", "Bank BCA"))
	atLimit["name"], atLimit["bank_name"], atLimit["account_holder"] = ofLength(100), ofLength(100), ofLength(100)
	atLimit["account_number"] = strings.Repeat("9", 30)
	longer := []struct{ field, value, limit string }{
		{"code", ofLength(101), "100"},
		{"name", ofLength(101), "100"},
		{"bank_name", ofLength(101), "100"},
		{"account_number", strings.Repeat("9", 31), "30"},
		{"account_holder", ofLength(101), "100"},
	}

	for _, over := range longer {
		body := maps.Clone(atLimit)
		body[over.field] = over.value
		wantTooLong(t, "create "+over.field, call(t, http.MethodPost, url, body, w.admin), over.field, over.limit)
	}
	made := createCashAccount(t, w.served, atLimit)

	change := maps.Clone(atLimit)
	delete(change, "code")
	change["allow_overdraft"], change["is_active"], change["version"] = false, true, made.Version
	// The code never changes, so a change has no limit to hold it to.
	for _, over := range longer[1:] {
		body := maps.Clone(change)
		body[over.field] = over.value
		wantTooLong(t, "update "+over.field, updateCashAccount(t, w.served, w.admin, made.ID, body), over.field, over.limit)
	}
	if res := updateCashAccount(t, w.served, w.admin, made.ID, change); res.status != http.StatusOK {
		t.Errorf("update at the limits: status %d; body %s", res.status, res.body)
	}
}

func TestAPaymentTermNameIsKeptWithin100Characters(t *testing.T) {
	in := newInstance(t)
	url := in.srv.URL + "/api/v1/payment-terms"

	wantTooLong(t, "create", call(t, http.MethodPost, url, netTerm(ofLength(101), 30), in.admin), "name", "100")
	made := createPaymentTerm(t, in, netTerm(ofLength(100), 30))

	change := netTerm(ofLength(101), 30)
	change["is_active"], change["version"] = true, made.Version
	wantTooLong(t, "update", updatePaymentTerm(t, in, in.admin, made.ID, change), "name", "100")
	change["name"] = ofLength(100)
	if res := updatePaymentTerm(t, in, in.admin, made.ID, change); res.status != http.StatusOK {
		t.Errorf("update at the limit: status %d; body %s", res.status, res.body)
	}
}

// Names saved before the limits existed stay as they are: nothing but a change to the record
// that holds one refuses it.
func TestMastersWithLongerNamesFromBeforeTheLimitsStayInUse(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	name, address := ofLength(101), ofLength(501)
	for _, stored := range []struct{ query, id string }{
		{"UPDATE sls_customers SET name = $1 WHERE id = $2", w.sinar.ID},
		{"UPDATE core_items SET name = $1 WHERE id = $2", w.jasa.ID},
		{"UPDATE fin_accounts SET name = $1 WHERE id = $2", w.rent.ID},
		{"UPDATE core_cost_centers SET name = $1 WHERE id = $2", w.bpo.ID},
		{"UPDATE fin_tax_codes SET name = $1 WHERE id = $2", w.ppn.ID},
	} {
		if _, err := w.Pool.Exec(t.Context(), stored.query, name, stored.id); err != nil {
			t.Fatalf("%s: %v", stored.query, err)
		}
	}
	if _, err := w.Pool.Exec(t.Context(), "UPDATE sls_customers SET billing_address = $1 WHERE id = $2", address, w.sinar.ID); err != nil {
		t.Fatal(err)
	}

	sold := invoiceLine(w.jasa, "1", "1000", &w.ppn)
	sold["cost_center_id"] = w.bpo.ID
	invoice := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", sold)))
	salesInvoices.mustSubmitAndPost(t, srv.URL, admin, invoice.ID, invoice.Version)
	rent := line(w.rent, "DEBIT", "1000")
	rent["cost_center_id"] = w.bpo.ID
	journal := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-31", "Sewa", rent, line(w.cash, "CREDIT", "1000"))))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, journal.ID, journal.Version)

	customers := listCustomers(t, srv.URL, admin, "").Items
	if got := byID(t, customers, func(c customer) string { return c.ID }, w.sinar.ID); got.Name != name || got.BillingAddress != address {
		t.Errorf("customer = %q at %q, want the longer name and address", got.Name, got.BillingAddress)
	}
	for master, got := range map[string]string{
		"item":        byID(t, listItems(t, srv.URL, admin, "").Items, func(i item) string { return i.ID }, w.jasa.ID).Name,
		"account":     accountsByID(listAccounts(t, srv.URL, admin).Items)[w.rent.ID].Name,
		"cost center": byID(t, listCostCenters(t, srv.URL, admin, "").Items, func(c costCenter) string { return c.ID }, w.bpo.ID).Name,
		"tax code":    byID(t, listTaxCodes(t, srv.URL, admin, "").Items, func(c taxCode) string { return c.ID }, w.ppn.ID).Name,
	} {
		if got != name {
			t.Errorf("%s = %q, want the longer name", master, got)
		}
	}
	if got := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, invoice.ID)).Customer.Name; got != name {
		t.Errorf("customer on the invoice = %q, want the longer name", got)
	}

	// Deactivating changes the record, so the name has to be shortened with it.
	jasa := w.itemBody(w.jasa.Code)
	delete(jasa, "code")
	jasa["name"], jasa["is_active"], jasa["version"] = name, false, w.jasa.Version
	wantTooLong(t, "deactivate item", updateItem(t, srv.URL, admin, w.jasa.ID, jasa), "name", "100")
	account := changeOf(w.rent)
	account["name"], account["is_active"] = name, false
	wantTooLong(t, "deactivate account", updateAccount(t, srv.URL, admin, w.rent.ID, account), "name", "100")
	bpo := map[string]any{"name": name, "is_active": false, "version": w.bpo.Version}
	wantTooLong(t, "deactivate cost center", call(t, http.MethodPut, srv.URL+"/api/v1/cost-centers/"+w.bpo.ID, bpo, admin), "name", "100")
	ppn := map[string]any{"name": name, "is_active": false, "version": w.ppn.Version}
	wantTooLong(t, "deactivate tax code", updateTaxCode(t, srv.URL, admin, w.ppn.ID, ppn), "name", "100")
	sinar := map[string]any{
		"name": name, "billing_address": address, "payment_term_id": w.sinar.PaymentTerm.ID,
		"is_active": false, "version": w.sinar.Version,
	}
	res := updateCustomer(t, srv.URL, admin, w.sinar.ID, sinar)
	if got := res.invalidFields(t); !slices.Equal(got, []string{"billing_address", "name"}) {
		t.Fatalf("invalid fields = %v, want billing_address and name; body %s", got, res.body)
	}
	sinar["name"], sinar["billing_address"] = "PT Sinar Jaya", "Jakarta"
	if res := updateCustomer(t, srv.URL, admin, w.sinar.ID, sinar); res.status != http.StatusOK {
		t.Errorf("shortened customer: status %d; body %s", res.status, res.body)
	}
}
