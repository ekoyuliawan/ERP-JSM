package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

func readMe(t *testing.T, baseURL string, cookie *http.Cookie) me {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/me", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("GET me: status %d, want 200; body %s", res.status, res.body)
	}
	var got me
	if err := json.Unmarshal(res.body, &got); err != nil {
		t.Fatalf("decode me %s: %v", res.body, err)
	}
	return got
}

func TestPaymentInstructionsAreSavedAndHeadEveryUsersPrintedInvoices(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "penjualan@jsm.co.id", map[string][]string{"Penjualan": {"sales_invoice.read"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	instructions := "Transfer ke BCA 123-456-7890\na.n. PT Jaya Sentosa Makmur Tbk"
	update := validUpdate(1)
	update.PaymentInstructions = "  " + instructions + "\n"

	if res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", update, admin); res.status != http.StatusOK {
		t.Fatalf("save payment instructions: status %d body %s", res.status, res.body)
	}

	saved := readSettings(t, srv.URL, admin)
	if saved.PaymentInstructions == nil || *saved.PaymentInstructions != instructions || saved.Version != 2 {
		t.Errorf("saved = %v version %d, want %q version 2", saved.PaymentInstructions, saved.Version, instructions)
	}
	// A seller without company_settings.read still prints the kop and the instructions.
	company := readMe(t, srv.URL, loginAs(t, srv.URL, "penjualan@jsm.co.id")).Company
	if company.LegalName != "PT Jaya Sentosa Makmur Tbk" || company.Address != "Jl. Industri No. 7, Bekasi" ||
		company.PaymentInstructions == nil || *company.PaymentInstructions != instructions {
		t.Errorf("me company = %+v, want the saved legal name, address and instructions", company)
	}

	// Left empty, the invoice prints none.
	cleared := validUpdate(2)
	if res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", cleared, admin); res.status != http.StatusOK {
		t.Fatalf("clear payment instructions: status %d body %s", res.status, res.body)
	}
	if got := readSettings(t, srv.URL, admin).PaymentInstructions; got != nil {
		t.Errorf("payment instructions after clearing = %q, want none", *got)
	}
	if got := readMe(t, srv.URL, admin).Company.PaymentInstructions; got != nil {
		t.Errorf("me payment instructions after clearing = %q, want none", *got)
	}
}

func TestPaymentInstructionsHoldAtMostAThousandCharacters(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	atLimit := validUpdate(1)
	atLimit.PaymentInstructions = strings.Repeat("é", 1000)
	if res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", atLimit, admin); res.status != http.StatusOK {
		t.Fatalf("1.000 characters: status %d body %s, want 200", res.status, res.body)
	}

	tooLong := validUpdate(2)
	tooLong.PaymentInstructions = strings.Repeat("é", 1001)
	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", tooLong, admin)

	if got := res.invalidFields(t); !slices.Equal(got, []string{"payment_instructions"}) {
		t.Errorf("1.001 characters: invalid fields %v, want [payment_instructions]; body %s", got, res.body)
	}
	if readSettings(t, srv.URL, admin).Version != 2 {
		t.Error("a rejected update changed the settings")
	}
}
