package httpserver_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
)

type paymentTerm struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	NetDays         int     `json:"net_days"`
	DiscountPercent *string `json:"discount_percent"`
	DiscountDays    *int    `json:"discount_days"`
	IsActive        bool    `json:"is_active"`
	Version         int     `json:"version"`
	UpdatedBy       struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

// paymentTermRef is a Payment Term where a Customer or invoice option names it.
type paymentTermRef struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	NetDays         int     `json:"net_days"`
	DiscountPercent *string `json:"discount_percent"`
	DiscountDays    *int    `json:"discount_days"`
}

type paymentTermPage struct {
	Items []paymentTerm `json:"items"`
	Total int           `json:"total"`
}

func (r response) paymentTerm(t *testing.T) paymentTerm {
	t.Helper()
	var got paymentTerm
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode payment term %s: %v", r.body, err)
	}
	return got
}

// netTerm is the body of a Net N Payment Term without a discount.
func netTerm(name string, days int) map[string]any {
	return map[string]any{"name": name, "net_days": days}
}

// earlyPayTerm is the body of a Payment Term that takes percent off when paid within discountDays.
func earlyPayTerm(name string, days int, percent string, discountDays int) map[string]any {
	body := netTerm(name, days)
	body["discount_percent"], body["discount_days"] = percent, discountDays
	return body
}

// createPaymentTerm posts body and fails the test unless the Payment Term is created.
func createPaymentTerm(t *testing.T, s served, body map[string]any) paymentTerm {
	t.Helper()
	res := call(t, http.MethodPost, s.srv.URL+"/api/v1/payment-terms", body, s.admin)
	if res.status != http.StatusCreated {
		t.Fatalf("create payment term %v: status %d, want 201; body %s", body["name"], res.status, res.body)
	}
	return res.paymentTerm(t)
}

func listPaymentTerms(t *testing.T, s served, cookie *http.Cookie, query string) paymentTermPage {
	t.Helper()
	res := call(t, http.MethodGet, s.srv.URL+"/api/v1/payment-terms"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list payment terms%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page paymentTermPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode payment term page %s: %v", res.body, err)
	}
	return page
}

func paymentTermNames(items []paymentTerm) string {
	names := make([]string, 0, len(items))
	for _, p := range items {
		names = append(names, p.Name)
	}
	return strings.Join(names, ",")
}

func updatePaymentTerm(t *testing.T, s served, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, s.srv.URL+"/api/v1/payment-terms/"+id, body, cookie)
}

func TestAccountantCreatesNetTermsAndTermsWithAnEarlyPaymentDiscount(t *testing.T) {
	in := newInstance(t)

	net30 := createPaymentTerm(t, in, netTerm(" Net 30 ", 30))
	twoTen := createPaymentTerm(t, in, earlyPayTerm("2/10 Net 30", 30, "2", 10))

	if net30.Name != "Net 30" || net30.NetDays != 30 || net30.DiscountPercent != nil || net30.DiscountDays != nil ||
		!net30.IsActive || net30.Version != 1 || net30.UpdatedBy.Email != adminEmail {
		t.Errorf("net term = %+v, want trimmed, 30 days, no discount, active, version 1, by the admin", net30)
	}
	if twoTen.DiscountPercent == nil || *twoTen.DiscountPercent != "2" || twoTen.DiscountDays == nil || *twoTen.DiscountDays != 10 {
		t.Errorf("2/10 term discount = %v in %v days, want 2 in 10", twoTen.DiscountPercent, twoTen.DiscountDays)
	}
	if page := listPaymentTerms(t, in, in.admin, ""); paymentTermNames(page.Items) != "2/10 Net 30,Net 30" || page.Total != 2 {
		t.Errorf("list = %s (total %d), want 2/10 Net 30,Net 30 (total 2)", paymentTermNames(page.Items), page.Total)
	}
}

func TestPaymentTermsKeepTheirNameUniqueAndTheirNumbersWithinRange(t *testing.T) {
	in := newInstance(t)
	createPaymentTerm(t, in, netTerm("Net 30", 30))

	cases := []struct {
		name string
		body map[string]any
		want []string
	}{
		{"a name taken in other letters", netTerm("NET 30", 14), []string{"name"}},
		{"a blank name", netTerm("  ", 14), []string{"name"}},
		{"days beyond a year", netTerm("Net 366", 366), []string{"net_days"}},
		{"negative days", netTerm("Net -1", -1), []string{"net_days"}},
		{"a percent of zero", earlyPayTerm("A", 30, "0", 10), []string{"discount_percent"}},
		{"a percent of 100", earlyPayTerm("B", 30, "100", 10), []string{"discount_percent"}},
		{"a negative percent", earlyPayTerm("C", 30, "-1", 10), []string{"discount_percent"}},
		{"a percent without days", map[string]any{"name": "D", "net_days": 30, "discount_percent": "2"}, []string{"discount_days"}},
		{"days without a percent", map[string]any{"name": "E", "net_days": 30, "discount_days": 10}, []string{"discount_percent"}},
		{"discount days beyond the net days", earlyPayTerm("F", 30, "2", 31), []string{"discount_days"}},
		{"negative discount days", earlyPayTerm("G", 30, "2", -1), []string{"discount_days"}},
	}
	for _, tc := range cases {
		res := call(t, http.MethodPost, in.srv.URL+"/api/v1/payment-terms", tc.body, in.admin)
		if got := res.invalidFields(t); !slices.Equal(got, tc.want) {
			t.Errorf("%s: invalid fields = %v, want %v", tc.name, got, tc.want)
		}
	}
	// Discount days may equal the net days, and may be zero: paid on the invoice date.
	createPaymentTerm(t, in, earlyPayTerm("1/0 Net 0", 0, "1", 0))
	createPaymentTerm(t, in, earlyPayTerm("3/30 Net 30", 30, "3.5", 30))
	if page := listPaymentTerms(t, in, in.admin, ""); page.Total != 3 {
		t.Errorf("total after the rejected terms = %d, want 3", page.Total)
	}
}

func TestPaymentTermsAreChangedDeactivatedAndFiltered(t *testing.T) {
	in := newInstance(t)
	net30 := createPaymentTerm(t, in, netTerm("Net 30", 30))
	createPaymentTerm(t, in, netTerm("Net 45", 45))

	// Nothing refers to it yet, so even its numbers may change.
	res := updatePaymentTerm(t, in, in.admin, net30.ID, map[string]any{
		"name": "Net 14", "net_days": 14, "is_active": false, "version": net30.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	if got := res.paymentTerm(t); got.Name != "Net 14" || got.NetDays != 14 || got.IsActive || got.Version != net30.Version+1 {
		t.Errorf("updated = %+v, want Net 14, 14 days, inactive, next version", got)
	}
	stale := updatePaymentTerm(t, in, in.admin, net30.ID, map[string]any{
		"name": "Net 14", "net_days": 14, "is_active": true, "version": net30.Version,
	})
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	missing := updatePaymentTerm(t, in, in.admin, "0198c5a8-0000-7000-8000-000000000000", map[string]any{
		"name": "X", "net_days": 1, "is_active": true, "version": 1,
	})
	if missing.status != http.StatusNotFound {
		t.Errorf("update of an unknown term: status %d, want 404", missing.status)
	}
	taken := updatePaymentTerm(t, in, in.admin, net30.ID, map[string]any{
		"name": "net 45", "net_days": 14, "is_active": true, "version": net30.Version + 1,
	})
	if got := taken.invalidFields(t); !slices.Equal(got, []string{"name"}) {
		t.Errorf("rename to a taken name: invalid fields = %v, want [name]", got)
	}

	for query, want := range map[string]string{
		"?is_active=true":                   "Net 45",
		"?is_active=false":                  "Net 14",
		"?search=" + url.QueryEscape("45"):  "Net 45",
		"?search=" + url.QueryEscape("net"): "Net 14,Net 45",
	} {
		if got := paymentTermNames(listPaymentTerms(t, in, in.admin, query).Items); got != want {
			t.Errorf("list%s = %s, want %s", query, got, want)
		}
	}
}

func TestPaymentTermsNeedTheirPermissions(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"payment_term.read"}})
	grantUser(t, in.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	created := createPaymentTerm(t, in, netTerm("Net 30", 30))
	reader := loginAs(t, in.srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, in.srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without payment_term.read", call(t, http.MethodGet, in.srv.URL+"/api/v1/payment-terms", nil, warehouse), http.StatusForbidden},
		{"create without payment_term.create", call(t, http.MethodPost, in.srv.URL+"/api/v1/payment-terms", netTerm("Net 60", 60), reader), http.StatusForbidden},
		{"update without payment_term.update", updatePaymentTerm(t, in, reader, created.ID, map[string]any{
			"name": "X", "net_days": 1, "is_active": true, "version": created.Version,
		}), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, in.srv.URL+"/api/v1/payment-terms", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if got := paymentTermNames(listPaymentTerms(t, in, reader, "").Items); got != "Net 30" {
		t.Errorf("reader sees %s, want Net 30", got)
	}
}

func TestAPaymentTermKeepsItsNumbersOnceACustomerRefersToIt(t *testing.T) {
	in := newInstance(t)
	twoTen := createPaymentTerm(t, in, earlyPayTerm("2/10 Net 30", 30, "2", 10))
	spare := createPaymentTerm(t, in, netTerm("Net 45", 45))
	createCustomer(t, in.srv.URL, in.admin, map[string]any{
		"code": "SJ", "name": "PT Sinar Jaya", "billing_address": "Jakarta", "payment_term_id": twoTen.ID,
	})
	same := func(changes map[string]any) map[string]any {
		body := map[string]any{
			"name": twoTen.Name, "net_days": 30, "discount_percent": "2", "discount_days": 10,
			"is_active": true, "version": twoTen.Version,
		}
		for k, v := range changes {
			body[k] = v
		}
		return body
	}

	for name, tc := range map[string]struct {
		changes map[string]any
		want    []string
	}{
		"other net days":       {map[string]any{"net_days": 45}, []string{"net_days"}},
		"another percent":      {map[string]any{"discount_percent": "3"}, []string{"discount_percent"}},
		"other discount days":  {map[string]any{"discount_days": 7}, []string{"discount_days"}},
		"the discount dropped": {map[string]any{"discount_percent": nil, "discount_days": nil}, []string{"discount_days", "discount_percent"}},
	} {
		res := updatePaymentTerm(t, in, in.admin, twoTen.ID, same(tc.changes))
		if got := res.invalidFields(t); !slices.Equal(got, tc.want) {
			t.Errorf("%s: invalid fields = %v, want %v", name, got, tc.want)
		}
		// Whoever refers to it, Customer today and Vendor later, the message names neither.
		for _, field := range tc.want {
			if got := res.fieldMessage(t, field); got != "tidak dapat diubah: sudah dipakai, buat Termin pembayaran baru" {
				t.Errorf("%s: message of %s = %q", name, field, got)
			}
		}
	}
	// The same numbers in another spelling are no change, and the name and status still change.
	res := updatePaymentTerm(t, in, in.admin, twoTen.ID, same(map[string]any{"name": "2/10 n/30", "discount_percent": "2.000000", "is_active": false}))
	if res.status != http.StatusOK {
		t.Fatalf("rename and deactivate: status %d body %s, want 200", res.status, res.body)
	}
	if got := res.paymentTerm(t); got.Name != "2/10 n/30" || got.IsActive || got.NetDays != 30 || got.DiscountPercent == nil || *got.DiscountPercent != "2" {
		t.Errorf("after rename = %+v, want the new name, inactive, the same numbers", got)
	}
	// A term nobody refers to may still have its numbers changed.
	if res := updatePaymentTerm(t, in, in.admin, spare.ID, map[string]any{"name": "Net 60", "net_days": 60, "is_active": true, "version": spare.Version}); res.status != http.StatusOK {
		t.Errorf("change of an unused term: status %d body %s, want 200", res.status, res.body)
	}
}

func TestACustomerTakesAnActivePaymentTermOrKeepsItsOwn(t *testing.T) {
	in := newInstance(t)
	net30 := createPaymentTerm(t, in, netTerm("Net 30", 30))
	old := createPaymentTerm(t, in, netTerm("Net 14", 14))
	customer := createCustomer(t, in.srv.URL, in.admin, map[string]any{
		"code": "SJ", "name": "PT Sinar Jaya", "billing_address": "Jakarta", "payment_term_id": old.ID,
	})
	if res := updatePaymentTerm(t, in, in.admin, old.ID, map[string]any{"name": old.Name, "net_days": 14, "is_active": false, "version": old.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 14: status %d body %s", res.status, res.body)
	}

	// Its term has since been deactivated, which does not stop the Customer being changed.
	keep := updateCustomer(t, in.srv.URL, in.admin, customer.ID, customerChange(customer, map[string]any{"name": "PT Sinar Jaya Abadi"}))
	if keep.status != http.StatusOK || keep.customer(t).PaymentTerm.Name != "Net 14" {
		t.Errorf("change keeping the deactivated term: status %d body %s, want 200 on Net 14", keep.status, keep.body)
	}
	moved := updateCustomer(t, in.srv.URL, in.admin, customer.ID, customerChange(keep.customer(t), map[string]any{"payment_term_id": net30.ID}))
	if moved.status != http.StatusOK || moved.customer(t).PaymentTerm.Name != "Net 30" {
		t.Errorf("move to an active term: status %d body %s, want 200 on Net 30", moved.status, moved.body)
	}
	back := updateCustomer(t, in.srv.URL, in.admin, customer.ID, customerChange(moved.customer(t), map[string]any{"payment_term_id": old.ID}))
	if got := back.invalidFields(t); !slices.Equal(got, []string{"payment_term_id"}) {
		t.Errorf("move to a deactivated term: invalid fields = %v, want [payment_term_id]", got)
	}
}

func TestACustomerFormOffersOnlyActivePaymentTermsToThoseWhoMayReadCustomers(t *testing.T) {
	in := newInstance(t)
	createPaymentTerm(t, in, earlyPayTerm("2/10 Net 30", 30, "2", 10))
	old := createPaymentTerm(t, in, netTerm("Net 14", 14))
	if res := updatePaymentTerm(t, in, in.admin, old.ID, map[string]any{"name": old.Name, "net_days": 14, "is_active": false, "version": old.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 14: status %d body %s", res.status, res.body)
	}
	createPaymentTerm(t, in, netTerm("Net 7", 7))
	grantUser(t, in.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"customer.read"}})
	grantUser(t, in.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})

	res := call(t, http.MethodGet, in.srv.URL+"/api/v1/customers/form-options", nil, loginAs(t, in.srv.URL, "pembaca@jsm.co.id"))
	var options struct {
		PaymentTerms []paymentTermRef `json:"payment_terms"`
	}
	if err := json.Unmarshal(res.body, &options); err != nil || res.status != http.StatusOK {
		t.Fatalf("form options: status %d body %s err %v", res.status, res.body, err)
	}
	names := make([]string, 0, len(options.PaymentTerms))
	for _, term := range options.PaymentTerms {
		names = append(names, term.Name)
	}
	if got := strings.Join(names, ","); got != "2/10 Net 30,Net 7" {
		t.Errorf("offered terms = %s, want 2/10 Net 30,Net 7: not the deactivated Net 14", got)
	}
	if first := options.PaymentTerms[0]; first.NetDays != 30 || first.DiscountPercent == nil || *first.DiscountPercent != "2" || first.DiscountDays == nil || *first.DiscountDays != 10 {
		t.Errorf("first term = %+v, want 2 percent within 10 days of Net 30", first)
	}
	if res := call(t, http.MethodGet, in.srv.URL+"/api/v1/customers/form-options", nil, loginAs(t, in.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("form options without customer.read: status %d, want 403", res.status)
	}
}
