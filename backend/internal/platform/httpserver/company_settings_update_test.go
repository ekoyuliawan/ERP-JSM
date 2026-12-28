package httpserver_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

type companySettingsUpdate struct {
	LegalName            string `json:"legal_name"`
	NPWP                 string `json:"npwp"`
	NITKU                string `json:"nitku,omitempty"`
	Address              string `json:"address"`
	PaymentInstructions  string `json:"payment_instructions,omitempty"`
	SignatoryName        string `json:"signatory_name,omitempty"`
	SignatoryTitle       string `json:"signatory_title,omitempty"`
	SigningCity          string `json:"signing_city,omitempty"`
	Phone                string `json:"phone,omitempty"`
	Email                string `json:"email,omitempty"`
	FiscalYearStartMonth int    `json:"fiscal_year_start_month"`
	Version              int    `json:"version"`
}

func validUpdate(version int) companySettingsUpdate {
	return companySettingsUpdate{
		LegalName:            "PT Jaya Sentosa Makmur Tbk",
		NPWP:                 "0987654321098765",
		NITKU:                "0987654321098765000002",
		Address:              "Jl. Industri No. 7, Bekasi",
		FiscalYearStartMonth: 1,
		Version:              version,
	}
}

func readSettings(t *testing.T, baseURL string, cookie *http.Cookie) companySettings {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/company-settings", nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("GET company-settings: status %d, want 200; body %s", res.status, res.body)
	}
	return res.settings(t)
}

func (r response) settings(t *testing.T) companySettings {
	t.Helper()
	var got companySettings
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode company settings %s: %v", r.body, err)
	}
	return got
}

func TestUpdatingWithTheCurrentVersionSavesAndRecordsWhoChangedIt(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin

	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", validUpdate(1), cookie)

	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", res.status, res.body)
	}
	saved := readSettings(t, srv.URL, cookie)
	if saved.LegalName != "PT Jaya Sentosa Makmur Tbk" || saved.NPWP != "0987654321098765" ||
		saved.NITKU == nil || *saved.NITKU != "0987654321098765000002" || saved.Address != "Jl. Industri No. 7, Bekasi" {
		t.Errorf("saved settings = %+v, want the submitted values", saved)
	}
	if saved.Version != 2 {
		t.Errorf("version = %d, want 2", saved.Version)
	}
	if saved.UpdatedBy == nil || saved.UpdatedBy.Email != adminEmail || saved.UpdatedBy.Name != adminName {
		t.Errorf("updated_by = %+v, want %s", saved.UpdatedBy, adminEmail)
	}
	if returned := res.settings(t); returned.Version != 2 || returned.Address != saved.Address {
		t.Errorf("PUT answered %s, want the saved settings", res.body)
	}
}

func TestUpdatingWithAStaleVersionIsAConflictAndChangesNothing(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin
	if res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", validUpdate(1), cookie); res.status != http.StatusOK {
		t.Fatalf("first update: status %d; body %s", res.status, res.body)
	}
	before := readSettings(t, srv.URL, cookie)

	stale := validUpdate(1)
	stale.Address = "Alamat dari tab yang basi"
	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", stale, cookie)

	if res.status != http.StatusConflict || res.problemCode(t) != "COMPANY_SETTINGS_VERSION_CONFLICT" {
		t.Fatalf("status %d body %s, want 409 COMPANY_SETTINGS_VERSION_CONFLICT", res.status, res.body)
	}
	if after := readSettings(t, srv.URL, cookie); after.Address != before.Address || after.Version != before.Version {
		t.Errorf("a rejected update changed the settings: %+v → %+v", before, after)
	}
}

func TestInvalidInputIsRejectedWithAnErrorPerField(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin
	invalid := companySettingsUpdate{LegalName: "  ", NPWP: "01.234.567", NITKU: "123", Address: "Bekasi", FiscalYearStartMonth: 13, Version: 1}

	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", invalid, cookie)

	if res.status != http.StatusUnprocessableEntity || res.problemCode(t) != "VALIDATION_FAILED" {
		t.Fatalf("status %d body %s, want 422 VALIDATION_FAILED", res.status, res.body)
	}
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	var fields []string
	for _, e := range problem.Errors {
		if e.Message == "" {
			t.Errorf("field %s has no message", e.Field)
		}
		fields = append(fields, e.Field)
	}
	slices.Sort(fields)
	if want := []string{"fiscal_year_start_month", "legal_name", "nitku", "npwp"}; !slices.Equal(fields, want) {
		t.Errorf("fields = %v, want %v", fields, want)
	}
	if readSettings(t, srv.URL, cookie).Version != 1 {
		t.Error("an invalid update changed the settings")
	}
}

func TestAChangeWithoutVersionIsAValidationErrorNotAConflict(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin
	body := map[string]any{"legal_name": "PT Jaya Sentosa Makmur", "npwp": "0123456789012345", "address": ""}

	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", body, cookie)

	if res.status != http.StatusUnprocessableEntity || res.problemCode(t) != "VALIDATION_FAILED" ||
		!bytes.Contains(res.body, []byte(`"field":"version"`)) {
		t.Fatalf("status %d body %s, want 422 VALIDATION_FAILED naming version", res.status, res.body)
	}
}

func TestBaseCurrencyCannotBeChangedThroughTheAPI(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin
	body := map[string]any{
		"legal_name": "PT Jaya Sentosa Makmur", "npwp": "0123456789012345", "address": "",
		"fiscal_year_start_month": 1, "version": 1, "base_currency_code": "USD",
	}

	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", body, cookie)

	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200 with base_currency_code ignored; body %s", res.status, res.body)
	}
	if got := readSettings(t, srv.URL, cookie).BaseCurrencyCode; got != "IDR" {
		t.Errorf("base currency = %s, want IDR", got)
	}
}

func TestClearingNITKUStoresNoNITKU(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin
	update := validUpdate(1)
	update.NITKU = ""

	if res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", update, cookie); res.status != http.StatusOK {
		t.Fatalf("status %d; body %s", res.status, res.body)
	}
	if got := readSettings(t, srv.URL, cookie).NITKU; got != nil {
		t.Errorf("nitku = %q, want none", *got)
	}
}

func TestUpdatingRequiresTheUpdatePermission(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "keuangan@jsm.co.id", map[string][]string{"Pembaca": {"company_settings.read"}})
	srv := in.srv

	res := call(t, http.MethodPut, srv.URL+"/api/v1/company-settings", validUpdate(1), loginAs(t, srv.URL, "keuangan@jsm.co.id"))

	if res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
		t.Fatalf("read-only User: status %d body %s, want 403 PERMISSION_DENIED", res.status, res.body)
	}
}
