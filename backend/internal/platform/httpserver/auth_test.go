package httpserver_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

const (
	adminEmail    = apptest.AdminEmail
	adminName     = apptest.AdminName
	adminPassword = apptest.AdminPassword
	sessionCookie = "erp_session"
)

type response struct {
	status int
	header http.Header
	body   []byte
}

func (r response) cookie(t *testing.T, name string) *http.Cookie {
	t.Helper()
	for _, c := range (&http.Response{Header: r.header}).Cookies() {
		if c.Name == name {
			return c
		}
	}
	t.Fatalf("response sets no %s cookie; headers %v", name, r.header)
	return nil
}

func (r response) problemCode(t *testing.T) string {
	t.Helper()
	if ct := r.header.Get("Content-Type"); ct != "application/problem+json" {
		t.Fatalf("content-type = %q, want application/problem+json; body %s", ct, r.body)
	}
	var problem struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(r.body, &problem); err != nil {
		t.Fatalf("decode problem %s: %v", r.body, err)
	}
	return problem.Code
}

func call(t *testing.T, method, url string, body any, cookies ...*http.Cookie) response {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(context.Background(), method, url, reader)
	if err != nil {
		t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", appOrigin)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return response{status: res.StatusCode, header: res.Header, body: raw}
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type me struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
	// FiscalYearStartMonth lets reports start their default range at the Fiscal Year.
	FiscalYearStartMonth int `json:"fiscal_year_start_month"`
	// UsesCostCenters tells a reviewer without cost_center.read whether a line without one is odd.
	UsesCostCenters bool `json:"uses_cost_centers"`
	// OpenSince tells whoever types a date from when the books are open; empty when no period is.
	OpenSince string `json:"open_since"`
	// Company heads printed reports for Users without company_settings.read.
	Company struct {
		LegalName           string  `json:"legal_name"`
		NPWP                string  `json:"npwp"`
		Address             string  `json:"address"`
		PaymentInstructions *string `json:"payment_instructions"`
		LogoVersion         *string `json:"logo_version"`
		SignatoryName       *string `json:"signatory_name"`
		SignatoryTitle      *string `json:"signatory_title"`
		SigningCity         *string `json:"signing_city"`
		Phone               *string `json:"phone"`
		Email               *string `json:"email"`
	} `json:"company"`
}

func login(t *testing.T, baseURL string) *http.Cookie {
	t.Helper()
	res := call(t, http.MethodPost, baseURL+"/api/v1/auth/login", loginRequest{Email: adminEmail, Password: adminPassword})
	if res.status != http.StatusOK {
		t.Fatalf("login status = %d, want 200; body %s", res.status, res.body)
	}
	return res.cookie(t, sessionCookie)
}

func TestProvisionedAdminCanLoginAndSeeTheirIdentity(t *testing.T) {
	in := newInstance(t)
	srv := in.srv

	res := call(t, http.MethodPost, srv.URL+"/api/v1/auth/login",
		loginRequest{Email: "ADMIN@jsm.co.id", Password: adminPassword})

	if res.status != http.StatusOK {
		t.Fatalf("login status = %d, want 200; body %s", res.status, res.body)
	}
	var loggedIn me
	if err := json.Unmarshal(res.body, &loggedIn); err != nil {
		t.Fatal(err)
	}
	if loggedIn.Email != adminEmail || loggedIn.Name != adminName || loggedIn.ID == "" {
		t.Fatalf("login body = %+v, want the admin's identity", loggedIn)
	}
	cookie := res.cookie(t, sessionCookie)
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/" {
		t.Fatalf("session cookie = %+v, want HttpOnly, Secure, SameSite=Strict, Path=/", cookie)
	}

	res = call(t, http.MethodGet, srv.URL+"/api/v1/me", nil, cookie)

	if res.status != http.StatusOK {
		t.Fatalf("/me status = %d, want 200; body %s", res.status, res.body)
	}
	var current me
	if err := json.Unmarshal(res.body, &current); err != nil {
		t.Fatal(err)
	}
	if current != loggedIn {
		t.Fatalf("/me = %+v, want %+v", current, loggedIn)
	}
	if current.FiscalYearStartMonth != 1 {
		t.Errorf("/me fiscal_year_start_month = %d, want 1, the default of a new Instance", current.FiscalYearStartMonth)
	}
	if current.Company.LegalName != "PT Jaya Sentosa Makmur" || current.Company.NPWP != "0123456789012345" {
		t.Errorf("/me company = %+v, want the provisioned legal name and NPWP", current.Company)
	}
}

func TestMeTellsEveryUserWhetherTheCompanyUsesCostCenters(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	grantUser(t, in.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"sales_invoice.read", "sales_invoice.post"}})
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	uses := func() bool {
		t.Helper()
		res := call(t, http.MethodGet, srv.URL+"/api/v1/me", nil, reviewer)
		if res.status != http.StatusOK {
			t.Fatalf("/me status = %d, want 200; body %s", res.status, res.body)
		}
		return decodeInto[me](t, res).UsesCostCenters
	}
	if uses() {
		t.Error("uses_cost_centers = true on a new Instance, which has no Cost Center")
	}

	telco := createCostCenter(t, srv.URL, in.admin, "TEL", "Telco")

	if !uses() {
		t.Error("uses_cost_centers = false with an active Cost Center")
	}

	res := updateCostCenter(t, srv.URL, in.admin, telco.ID, map[string]any{"name": "Telco", "is_active": false, "version": telco.Version})
	if res.status != http.StatusOK {
		t.Fatalf("deactivate: status %d, want 200; body %s", res.status, res.body)
	}

	if uses() {
		t.Error("uses_cost_centers = true with every Cost Center deactivated")
	}
}

func TestMeTellsEveryUserFromWhenTheBooksAreOpen(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	// A User who may not read Fiscal Periods, yet types the dates they refuse.
	grantUser(t, in.Pool, "pengaju@jsm.co.id", map[string][]string{"Pengaju": {"sales_invoice.read", "sales_invoice.create"}})
	maker := loginAs(t, srv.URL, "pengaju@jsm.co.id")
	openSince := func() string {
		t.Helper()
		res := call(t, http.MethodGet, srv.URL+"/api/v1/me", nil, maker)
		if res.status != http.StatusOK {
			t.Fatalf("/me status = %d, want 200; body %s", res.status, res.body)
		}
		return decodeInto[me](t, res).OpenSince
	}
	if got := openSince(); got != "" {
		t.Errorf("open_since = %q with no Fiscal Year, want none", got)
	}

	year := createFiscalYear(t, srv.URL, in.admin, 2026)

	if got := openSince(); got != "2026-01-01" {
		t.Errorf("open_since = %q on a new Fiscal Year, want 2026-01-01", got)
	}

	closed := mustTransition(t, srv.URL, in.admin, "close", year.Periods[0])

	if got := openSince(); got != "2026-02-01" {
		t.Errorf("open_since = %q once January is closed, want 2026-02-01", got)
	}

	mustTransition(t, srv.URL, in.admin, "reopen", closed)

	if got := openSince(); got != "2026-01-01" {
		t.Errorf("open_since = %q once January is reopened, want 2026-01-01", got)
	}
}

func TestSessionCookieIsNotSecureWhenDisabledForPlainHTTP(t *testing.T) {
	t.Parallel()
	in := apptest.Provisioned(t)
	srv := newServerWithDeps(t, depsWith(in.Pool, in.Modules, false))

	if cookie := login(t, srv.URL); cookie.Secure {
		t.Fatalf("session cookie = %+v, want no Secure attribute when SecureCookies is off", cookie)
	}
}

func TestFailedLoginsAreIndistinguishable(t *testing.T) {
	in := newInstance(t)
	srv := in.srv

	unknownEmail := call(t, http.MethodPost, srv.URL+"/api/v1/auth/login",
		loginRequest{Email: "tidak-ada@jsm.co.id", Password: adminPassword})
	wrongPassword := call(t, http.MethodPost, srv.URL+"/api/v1/auth/login",
		loginRequest{Email: adminEmail, Password: "password-yang-salah"})

	for name, res := range map[string]response{"unknown email": unknownEmail, "wrong password": wrongPassword} {
		if res.status != http.StatusUnauthorized || res.problemCode(t) != "INVALID_CREDENTIALS" {
			t.Fatalf("%s: status %d body %s, want 401 INVALID_CREDENTIALS", name, res.status, res.body)
		}
		if len(res.header.Values("Set-Cookie")) != 0 {
			t.Fatalf("%s: a failed login must not set a cookie", name)
		}
	}
	if !bytes.Equal(unknownEmail.body, wrongPassword.body) {
		t.Fatalf("bodies differ:\nunknown email:  %s\nwrong password: %s", unknownEmail.body, wrongPassword.body)
	}
}

func TestLogoutRevokesTheSession(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	cookie := in.admin

	res := call(t, http.MethodPost, srv.URL+"/api/v1/auth/logout", nil, cookie)

	if res.status != http.StatusNoContent {
		t.Fatalf("logout status = %d, want 204; body %s", res.status, res.body)
	}
	if cleared := res.cookie(t, sessionCookie); cleared.MaxAge >= 0 || cleared.Value != "" {
		t.Fatalf("logout cookie = %+v, want it deleted", cleared)
	}

	res = call(t, http.MethodGet, srv.URL+"/api/v1/me", nil, cookie)

	if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Fatalf("/me with a logged-out cookie: status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
}

func TestAuthenticatedOperationsRejectRequestsWithoutAValidSession(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	forged := &http.Cookie{Name: sessionCookie, Value: "token-karangan"}

	cases := []struct {
		name    string
		method  string
		path    string
		cookies []*http.Cookie
	}{
		{"/me without a cookie", http.MethodGet, "/api/v1/me", nil},
		{"/me with a forged cookie", http.MethodGet, "/api/v1/me", []*http.Cookie{forged}},
		{"logout without a cookie", http.MethodPost, "/api/v1/auth/logout", nil},
	}
	for _, tc := range cases {
		res := call(t, tc.method, srv.URL+tc.path, nil, tc.cookies...)
		if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
			t.Errorf("%s: status %d body %s, want 401 UNAUTHENTICATED", tc.name, res.status, res.body)
		}
	}
}

func TestSessionTokenIsStoredOnlyAsItsHash(t *testing.T) {
	in := newInstance(t)
	pool, cookie := in.Pool, in.admin

	var stored []byte
	if err := pool.QueryRow(context.Background(), "SELECT token_hash FROM core_sessions").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	want := sha256.Sum256([]byte(cookie.Value))
	if !bytes.Equal(stored, want[:]) {
		t.Fatalf("stored token_hash is not the SHA-256 of the cookie token")
	}
	if bytes.Contains(stored, []byte(cookie.Value)) {
		t.Fatalf("the raw Session token must never be stored")
	}
}
