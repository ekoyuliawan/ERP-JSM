package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type cashAccount struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Kind           string `json:"kind"`
	BankName       string `json:"bank_name"`
	AccountNumber  string `json:"account_number"`
	AccountHolder  string `json:"account_holder"`
	Account        ref    `json:"account"`
	AllowOverdraft bool   `json:"allow_overdraft"`
	IsActive       bool   `json:"is_active"`
	Balance        string `json:"balance"`
	Version        int    `json:"version"`
	UpdatedBy      struct {
		Email string `json:"email"`
	} `json:"updated_by"`
}

type cashAccountPage struct {
	Items    []cashAccount `json:"items"`
	Total    int           `json:"total"`
	Currency struct {
		Code      string `json:"code"`
		MinorUnit int    `json:"minor_unit"`
	} `json:"currency"`
}

func (r response) cashAccount(t *testing.T) cashAccount {
	t.Helper()
	var got cashAccount
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode cash account %s: %v", r.body, err)
	}
	return got
}

// bca is the body of a Bank Cash Account on account.
func bca(code string, a account) map[string]any {
	return map[string]any{
		"code": code, "name": "Bank BCA Operasional", "kind": "BANK", "account_id": a.ID,
		"bank_name": "Bank Central Asia", "account_number": "1234567890", "account_holder": "PT Jasa Mitra",
	}
}

// pettyCash is the body of a Cash Cash Account on account.
func pettyCash(code string, a account) map[string]any {
	return map[string]any{"code": code, "name": "Kas Kecil", "kind": "CASH", "account_id": a.ID}
}

// createCashAccount posts body and fails the test unless the Cash Account is created.
func createCashAccount(t *testing.T, s served, body map[string]any) cashAccount {
	t.Helper()
	res := call(t, http.MethodPost, s.srv.URL+"/api/v1/cash-accounts", body, s.admin)
	if res.status != http.StatusCreated {
		t.Fatalf("create cash account %v: status %d, want 201; body %s", body["code"], res.status, res.body)
	}
	return res.cashAccount(t)
}

func listCashAccounts(t *testing.T, s served, cookie *http.Cookie, query string) cashAccountPage {
	t.Helper()
	res := call(t, http.MethodGet, s.srv.URL+"/api/v1/cash-accounts"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list cash accounts%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	var page cashAccountPage
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode page %s: %v", res.body, err)
	}
	return page
}

func cashAccountCodes(items []cashAccount) string {
	out := make([]string, 0, len(items))
	for _, c := range items {
		out = append(out, c.Code)
	}
	return strings.Join(out, ",")
}

// createBankAsset adds 1102 Bank BCA, a second asset Akun Detail beside the world's 1101 Kas.
func (w world) createBankAsset(t *testing.T, code, name string) account {
	t.Helper()
	return createAccount(t, w.srv.URL, w.admin, map[string]any{
		"code": code, "name": name, "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS",
	})
}

func TestAccountantRegistersCashAndBankAccountsAndListsThemByCode(t *testing.T) {
	w := newWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")

	body := bca(" BCA ", bank)
	body["name"] = " Bank BCA Operasional "
	created := createCashAccount(t, w.served, body)
	petty := createCashAccount(t, w.served, pettyCash("kas", w.cash))

	if created.Code != "BCA" || created.Name != "Bank BCA Operasional" || created.Kind != "BANK" || !created.IsActive ||
		created.AllowOverdraft || created.Version != 1 {
		t.Errorf("created = %+v, want trimmed, a Bank, active, without overdraft, version 1", created)
	}
	if created.BankName != "Bank Central Asia" || created.AccountNumber != "1234567890" || created.AccountHolder != "PT Jasa Mitra" {
		t.Errorf("created bank details = %q %q %q, want the bank, number and holder sent", created.BankName, created.AccountNumber, created.AccountHolder)
	}
	if created.Account.ID != bank.ID || created.Account.Code != "1102" || created.UpdatedBy.Email != adminEmail {
		t.Errorf("created account = %+v by %q, want 1102 by the administrator", created.Account, created.UpdatedBy.Email)
	}
	if petty.Kind != "CASH" || petty.BankName != "" || petty.AccountNumber != "" || petty.AccountHolder != "" {
		t.Errorf("petty cash = %+v, want a Cash kind without bank details", petty)
	}
	if page := listCashAccounts(t, w.served, w.admin, ""); cashAccountCodes(page.Items) != "BCA,kas" || page.Total != 2 {
		t.Errorf("list = %s (total %d), want BCA,kas (total 2)", cashAccountCodes(page.Items), page.Total)
	}
}

func TestACashAccountIsRefusedForWhatItsCodeAccountAndBankDetailsDemand(t *testing.T) {
	w := newWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	spare := w.createBankAsset(t, "1103", "Bank Mandiri")
	inactive := w.createBankAsset(t, "1104", "Bank Lama")
	res := call(t, http.MethodPut, w.srv.URL+"/api/v1/accounts/"+inactive.ID,
		map[string]any{
			"code": "1104", "name": "Bank Lama", "account_type": "ASSET", "is_postable": true, "is_active": false,
			"report_line": "CASH_AND_CASH_EQUIVALENTS", "version": inactive.Version,
		}, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("deactivate 1104: status %d body %s", res.status, res.body)
	}
	header := w.createAssetsHeader(t)
	createCashAccount(t, w.served, bca("BCA", bank))

	with := func(changes map[string]any) map[string]any {
		body := bca("BARU", spare)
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
		{"code taken, ignoring case", with(map[string]any{"code": "bca"}), []string{"code"}},
		{"an Account of another type", with(map[string]any{"account_id": w.revenue.ID}), []string{"account_id"}},
		{"an Akun Header", with(map[string]any{"account_id": header.ID}), []string{"account_id"}},
		{"an inactive Account", with(map[string]any{"account_id": inactive.ID}), []string{"account_id"}},
		{"an Account of another Cash Account", with(map[string]any{"account_id": bank.ID}), []string{"account_id"}},
		{"an Account mapped in Pemetaan Akun", with(map[string]any{"account_id": w.receivables.ID}), []string{"account_id"}},
		{"an unknown Account", with(map[string]any{"account_id": "00000000-0000-7000-8000-000000000000"}), []string{"account_id"}},
		{
			"a Bank without bank details", with(map[string]any{"bank_name": " ", "account_number": "", "account_holder": ""}),
			[]string{"account_holder", "account_number", "bank_name"},
		},
		{"an account number with more than digits", with(map[string]any{"account_number": "1234-567"}), []string{"account_number"}},
		{"a kind that is neither Cash nor Bank", with(map[string]any{"kind": "GIRO"}), []string{"kind"}},
		{"bank details on a Cash kind", with(map[string]any{"kind": "CASH"}), []string{"account_holder", "account_number", "bank_name"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := call(t, http.MethodPost, w.srv.URL+"/api/v1/cash-accounts", tc.body, w.admin)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if got := listCashAccounts(t, w.served, w.admin, "").Total; got != 1 {
		t.Errorf("total after rejected creates = %d, want 1", got)
	}
}

func updateCashAccount(t *testing.T, s served, cookie *http.Cookie, id string, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPut, s.srv.URL+"/api/v1/cash-accounts/"+id, body, cookie)
}

func TestChangingACashAccountKeepsItsCodeAndNeverDeletesIt(t *testing.T) {
	w := newWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	other := w.createBankAsset(t, "1103", "Bank Mandiri")
	taken := w.createBankAsset(t, "1104", "Bank Lain")
	created := createCashAccount(t, w.served, bca("BCA", bank))
	createCashAccount(t, w.served, pettyCash("KAS", taken))

	res := updateCashAccount(t, w.served, w.admin, created.ID, map[string]any{
		"name": " Kas Kantor ", "kind": "CASH", "account_id": other.ID, "allow_overdraft": true, "is_active": false, "version": created.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	got := res.cashAccount(t)
	if got.Code != "BCA" || got.Name != "Kas Kantor" || got.Kind != "CASH" || got.Account.ID != other.ID ||
		!got.AllowOverdraft || got.IsActive || got.Version != created.Version+1 {
		t.Errorf("updated = %+v, want the code kept, renamed, now Cash on 1103 with overdraft, inactive, next version", got)
	}
	if got.BankName != "" || got.AccountNumber != "" || got.AccountHolder != "" {
		t.Errorf("bank details after becoming Cash = %q %q %q, want none", got.BankName, got.AccountNumber, got.AccountHolder)
	}
	for query, want := range map[string]string{"?is_active=true": "KAS", "?is_active=false": "BCA"} {
		if page := listCashAccounts(t, w.served, w.admin, query); cashAccountCodes(page.Items) != want {
			t.Errorf("%s = %s, want %q", query, cashAccountCodes(page.Items), want)
		}
	}

	stale := updateCashAccount(t, w.served, w.admin, created.ID, map[string]any{
		"name": "Basi", "kind": "CASH", "account_id": other.ID, "allow_overdraft": false, "is_active": true, "version": created.Version,
	})
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	missing := updateCashAccount(t, w.served, w.admin, "00000000-0000-7000-8000-000000000000", map[string]any{
		"name": "X", "kind": "CASH", "account_id": other.ID, "allow_overdraft": false, "is_active": true, "version": 1,
	})
	if missing.status != http.StatusNotFound {
		t.Errorf("unknown cash account: status %d, want 404", missing.status)
	}
	if res := call(t, http.MethodDelete, w.srv.URL+"/api/v1/cash-accounts/"+created.ID, nil, w.admin); res.status != http.StatusMethodNotAllowed && res.status != http.StatusNotFound {
		t.Errorf("delete: status %d, want 405 or 404: a Cash Account is never deleted", res.status)
	}
}

func TestAnUpdateReportsACodeSentAndEveryOtherMistakeAtOnce(t *testing.T) {
	w := newWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	taken := w.createBankAsset(t, "1103", "Bank Lain")
	created := createCashAccount(t, w.served, bca("BCA", bank))
	createCashAccount(t, w.served, pettyCash("KAS", taken))

	res := updateCashAccount(t, w.served, w.admin, created.ID, map[string]any{
		"code": "BARU", "name": " ", "kind": "BANK", "account_id": taken.ID, "bank_name": "BCA", "account_number": "12A", "account_holder": "",
		"allow_overdraft": false, "is_active": true, "version": 0,
	})
	want := []string{"account_holder", "account_number", "code", "name", "version"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v; body %s", got, want, res.body)
	}

	res = updateCashAccount(t, w.served, w.admin, created.ID, map[string]any{
		"name": "BCA", "kind": "BANK", "account_id": taken.ID, "bank_name": "BCA", "account_number": "123", "account_holder": "PT",
		"allow_overdraft": false, "is_active": true, "version": created.Version,
	})
	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Errorf("moving onto another Cash Account's Account: invalid fields = %v, want [account_id]; body %s", got, res.body)
	}
	res = updateCashAccount(t, w.served, w.admin, created.ID, map[string]any{
		"name": "BCA", "kind": "BANK", "account_id": w.receivables.ID, "bank_name": "BCA", "account_number": "123", "account_holder": "PT",
		"allow_overdraft": false, "is_active": true, "version": created.Version,
	})
	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Errorf("moving onto a mapped Account: invalid fields = %v, want [account_id]; body %s", got, res.body)
	}
	if page := listCashAccounts(t, w.served, w.admin, ""); page.Items[0].Version != created.Version || page.Items[0].Account.ID != bank.ID {
		t.Errorf("after the rejected updates = %+v, want it unchanged", page.Items[0])
	}
}

func TestCashAccountsNeedTheirPermissionsAndOfferOnlyAccountsTheyMayTake(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_account.read"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	w.createBankAsset(t, "1103", "Bank Mandiri")
	created := createCashAccount(t, w.served, bca("BCA", bank))
	reader := loginAs(t, w.srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, w.srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without cash_account.read", call(t, http.MethodGet, w.srv.URL+"/api/v1/cash-accounts", nil, warehouse), http.StatusForbidden},
		{"options without cash_account.read", call(t, http.MethodGet, w.srv.URL+"/api/v1/cash-accounts/form-options", nil, warehouse), http.StatusForbidden},
		{"create without cash_account.create", call(t, http.MethodPost, w.srv.URL+"/api/v1/cash-accounts", pettyCash("KAS", w.cash), reader), http.StatusForbidden},
		{"update without cash_account.update", updateCashAccount(t, w.served, reader, created.ID, map[string]any{
			"name": "X", "kind": "CASH", "account_id": bank.ID, "allow_overdraft": true, "is_active": true, "version": created.Version,
		}), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, w.srv.URL+"/api/v1/cash-accounts", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listCashAccounts(t, w.served, reader, ""); cashAccountCodes(page.Items) != "BCA" {
		t.Errorf("reader sees %s, want BCA", cashAccountCodes(page.Items))
	}

	// 1101 Kas is free; 1102 is BCA's; 1201 and 2101 and 3201 are mapped or not Aset; 1103 is free.
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/cash-accounts/form-options", nil, reader)
	var options struct {
		Accounts []ref `json:"accounts"`
	}
	if err := json.Unmarshal(res.body, &options); err != nil || res.status != http.StatusOK {
		t.Fatalf("form options: status %d body %s err %v", res.status, res.body, err)
	}
	codes := make([]string, 0, len(options.Accounts))
	for _, a := range options.Accounts {
		codes = append(codes, a.Code)
	}
	if got := strings.Join(codes, ","); got != "1101,1103" {
		t.Errorf("offered accounts = %s, want 1101,1103: not 1102 (owned), not 1201 (mapped), no other type", got)
	}
}

func TestAListedCashAccountShowsTodaysBalanceOfItsAccountInJakarta(t *testing.T) {
	// 03:00 on 1 July in Jakarta, still 30 June in UTC.
	now := time.Date(2026, time.June, 30, 20, 0, 0, 0, time.UTC)
	w := newWorld(t, apptest.WithClock(func() time.Time { return now }))
	created := createCashAccount(t, w.served, pettyCash("KAS", w.cash))
	if created.Balance != "0" {
		t.Errorf("balance without lines = %q, want 0", created.Balance)
	}

	postedRent(t, w.srv.URL, w.admin, w)
	for date, amount := range map[string]string{"2026-07-01": "10", "2026-07-02": "1000"} {
		draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody(date, "Setoran "+date,
			line(w.cash, "DEBIT", amount), line(w.revenue, "CREDIT", amount))))
		manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)
	}

	// -1.500.000,50 of rent paid in March, +10 deposited today in Jakarta; tomorrow's 1000 is not in yet.
	page := listCashAccounts(t, w.served, w.admin, "")
	if page.Currency.Code != "IDR" || page.Currency.MinorUnit != 2 {
		t.Errorf("currency = %+v, want IDR with 2 decimals, the unit the balances are read in", page.Currency)
	}
	if got := page.Items[0]; got.Balance != "-1499990.5" || got.Account.ID != w.cash.ID {
		t.Errorf("listed = balance %q on %s, want -1499990.5 on 1101", got.Balance, got.Account.Code)
	}
}

func TestAnAccountOfACashAccountCannotBeMappedInPemetaanAkun(t *testing.T) {
	w := newWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	createCashAccount(t, w.served, bca("BCA", bank))
	receivables := mappingOf(t, listAccountMappings(t, w.srv.URL, w.admin), "AR_TRADE")

	res := mapAccount(t, w.srv.URL, w.admin, "AR_TRADE", bank.ID, receivables.Version)
	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Errorf("mapping 1102: invalid fields = %v, want [account_id]; body %s", got, res.body)
	}
	for _, c := range receivables.Candidates {
		if c.ID == bank.ID {
			t.Errorf("AR_TRADE offers %s, an Account of a Cash Account", c.Code)
		}
	}
	for _, c := range mappingOf(t, listAccountMappings(t, w.srv.URL, w.admin), "AR_TRADE").Candidates {
		if c.ID == bank.ID {
			t.Errorf("AR_TRADE candidates still hold %s, an Account of a Cash Account", c.Code)
		}
	}
}
