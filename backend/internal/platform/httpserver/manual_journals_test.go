package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

type ref struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

type currency struct {
	Code      string `json:"code"`
	MinorUnit int    `json:"minor_unit"`
}

type manualJournalLine struct {
	Account    ref    `json:"account"`
	Side       string `json:"side"`
	Amount     string `json:"amount"`
	CostCenter *ref   `json:"cost_center"`
	Memo       string `json:"memo"`
}

type manualJournal struct {
	ID                string              `json:"id"`
	DraftCode         string              `json:"draft_code"`
	Number            *string             `json:"number"`
	JournalDate       string              `json:"journal_date"`
	Description       string              `json:"description"`
	ExternalReference string              `json:"external_reference"`
	Status            string              `json:"status"`
	Currency          currency            `json:"currency"`
	ExchangeRate      string              `json:"exchange_rate"`
	Lines             []manualJournalLine `json:"lines"`
	TotalDebit        string              `json:"total_debit"`
	TotalCredit       string              `json:"total_credit"`
	Version           int                 `json:"version"`
	CreatedBy         userRef             `json:"created_by"`
	UpdatedBy         userRef             `json:"updated_by"`
}

// journalChart is the Chart of Accounts and Cost Center the Manual Journal tests post to.
type journalChart struct {
	chart
	revenue, salaries account
	bpo               costCenter
}

// newJournalChart adds 4101 Pendapatan Jasa and 6101 Beban Gaji (leaves) to smallChart, and
// Cost Center BPO.
func newJournalChart(t *testing.T, baseURL string, cookie *http.Cookie) journalChart {
	t.Helper()
	revenue := createAccount(t, baseURL, cookie, map[string]any{
		"code": "4101", "name": "Pendapatan Jasa", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE",
	})
	salaries := createAccount(t, baseURL, cookie, map[string]any{
		"code": "6101", "name": "Beban Gaji", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
	})
	return journalChart{
		chart:    smallChart(t, baseURL, cookie),
		revenue:  revenue,
		salaries: salaries,
		bpo:      createCostCenter(t, baseURL, cookie, "BPO", "Business Process Outsourcing"),
	}
}

func line(a account, side, amount string) map[string]any {
	return map[string]any{"account_id": a.ID, "side": side, "amount": amount}
}

func journalBody(date, description string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"journal_date": date, "description": description, "lines": lines}
}

func postManualJournal(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/manual-journals", body, cookie)
}

// createManualJournal posts body and fails the test unless the draft is created.
func createManualJournal(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) manualJournal {
	t.Helper()
	res := postManualJournal(t, baseURL, cookie, body)
	if res.status != http.StatusCreated {
		t.Fatalf("create manual journal: status %d, want 201; body %s", res.status, res.body)
	}
	return decodeInto[manualJournal](t, res)
}

func getManualJournal(t *testing.T, baseURL string, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+"/api/v1/manual-journals/"+id, nil, cookie)
}

// lineSummary renders lines as "1101 DEBIT 1500000 BPO memo; ..." so they compare at once.
func lineSummary(lines []manualJournalLine) string {
	out := ""
	for _, l := range lines {
		cc := "-"
		if l.CostCenter != nil {
			cc = l.CostCenter.Code
		}
		out += fmt.Sprintf("%s %s %s %s %s; ", l.Account.Code, l.Side, l.Amount, cc, l.Memo)
	}
	return out
}

func TestAnUnbalancedDraftIsSavedInTheBaseCurrencyWithATemporaryCode(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	salary := line(c.salaries, "DEBIT", "1500000.50")
	salary["cost_center_id"], salary["memo"] = c.bpo.ID, "Gaji Maret"
	body := journalBody("2026-03-31", "  Gaji bulan Maret  ", salary, line(c.cash, "CREDIT", "1000000"))
	body["external_reference"] = "SLIP-03"

	created := createManualJournal(t, srv.URL, admin, body)

	if created.DraftCode != "DRAFT-0001" || created.Status != "DRAFT" || created.Number != nil || created.Version != 1 {
		t.Errorf("created = %s %s number %v version %d, want DRAFT-0001 DRAFT without number, version 1",
			created.DraftCode, created.Status, created.Number, created.Version)
	}
	if created.JournalDate != "2026-03-31" || created.Description != "Gaji bulan Maret" || created.ExternalReference != "SLIP-03" {
		t.Errorf("header = %s %q %q, want 2026-03-31, trimmed description, SLIP-03", created.JournalDate, created.Description, created.ExternalReference)
	}
	if created.Currency != (currency{Code: "IDR", MinorUnit: 2}) || created.ExchangeRate != "1" {
		t.Errorf("currency = %+v rate %s, want IDR with 2 decimals at rate 1", created.Currency, created.ExchangeRate)
	}
	wantLines := "6101 DEBIT 1500000.5 BPO Gaji Maret; 1101 CREDIT 1000000 - ; "
	if got := lineSummary(created.Lines); got != wantLines {
		t.Errorf("lines = %s\nwant %s", got, wantLines)
	}
	if created.TotalDebit != "1500000.5" || created.TotalCredit != "1000000" {
		t.Errorf("totals = %s / %s, want 1500000.5 / 1000000 (unbalanced is fine in a draft)", created.TotalDebit, created.TotalCredit)
	}
	if created.CreatedBy.Email != adminEmail || created.UpdatedBy.Email != adminEmail {
		t.Errorf("created by %s, updated by %s, want the administrator", created.CreatedBy.Email, created.UpdatedBy.Email)
	}

	res := getManualJournal(t, srv.URL, admin, created.ID)
	if res.status != http.StatusOK {
		t.Fatalf("get: status %d body %s", res.status, res.body)
	}
	if got := decodeInto[manualJournal](t, res); lineSummary(got.Lines) != wantLines || got.DraftCode != "DRAFT-0001" {
		t.Errorf("read back = %+v, want the same draft", got)
	}
	if second := createManualJournal(t, srv.URL, admin, journalBody("2026-04-01", "Kosong")); second.DraftCode != "DRAFT-0002" {
		t.Errorf("second draft code = %s, want DRAFT-0002", second.DraftCode)
	}
}

func TestADraftIsRejectedPerFieldAndLineForWhatNoJournalMayHold(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	unknownCostCenter := line(c.salaries, "DEBIT", "5")
	unknownCostCenter["cost_center_id"] = "0190f1d2-0000-7000-8000-000000000001"
	body := journalBody("", "   ",
		line(c.cash, "DEBIT", "0"),
		line(c.cash, "DEBIT", "10.005"), // IDR has 2 decimals (ISO 4217)
		map[string]any{"account_id": "0190f1d2-0000-7000-8000-000000000002", "side": "DEBIT", "amount": "1"},
		line(c.cash, "LEFT", "1"),
		unknownCostCenter,
		line(c.cash, "DEBIT", "-3"),
		line(c.cash, "CREDIT", "10000000000000000"), // NUMERIC(20,4) holds 16 integer digits
	)
	delete(body, "journal_date")

	got := postManualJournal(t, srv.URL, admin, body).invalidFields(t)

	want := []string{
		"description", "journal_date", "lines.0.amount", "lines.1.amount", "lines.2.account_id",
		"lines.3.side", "lines.4.cost_center_id", "lines.5.amount", "lines.6.amount",
	}
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v\nwant %v", got, want)
	}
	if page := listManualJournals(t, srv.URL, admin, ""); page.Total != 0 {
		t.Errorf("%d journals saved, want none", page.Total)
	}
}

func TestADraftMayHoldWhatOnlySubmitRejects(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)

	// A header Account, one line only, and sen written with trailing zeros: the Posting
	// Engine's rules (leaf Account, balance, at least two lines) wait for submit.
	created := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Bertahap", line(c.assets, "DEBIT", "10.5000")))

	if got := lineSummary(created.Lines); got != "1000 DEBIT 10.5 - ; " {
		t.Errorf("lines = %s, want the header Account line kept", got)
	}
}

// listManualJournals gets query (e.g. "?status=DRAFT") and fails the test unless it answers 200.
func listManualJournals(t *testing.T, baseURL string, cookie *http.Cookie, query string) manualJournalPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/manual-journals"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list manual journals%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	return decodeInto[manualJournalPage](t, res)
}

type manualJournalPage struct {
	Items []manualJournal `json:"items"`
	Total int             `json:"total"`
}

// journalDates renders a page as "date code debit/credit; ...".
func journalDates(items []manualJournal) string {
	out := ""
	for _, j := range items {
		out += fmt.Sprintf("%s %s %s/%s; ", j.JournalDate, j.DraftCode, j.TotalDebit, j.TotalCredit)
	}
	return out
}

func TestTheListIsPagedLatestDateFirstAndFiltersByStatusAndDate(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	createManualJournal(t, srv.URL, admin, journalBody("2026-01-15", "Januari", line(c.cash, "DEBIT", "100"), line(c.revenue, "CREDIT", "100")))
	createManualJournal(t, srv.URL, admin, journalBody("2026-03-01", "Maret", line(c.salaries, "DEBIT", "250.75")))
	createManualJournal(t, srv.URL, admin, journalBody("2026-02-10", "Februari"))

	if got := journalDates(listManualJournals(t, srv.URL, admin, "").Items); got !=
		"2026-03-01 DRAFT-0002 250.75/0; 2026-02-10 DRAFT-0003 0/0; 2026-01-15 DRAFT-0001 100/100; " {
		t.Errorf("list = %s, want latest journal date first with each draft's totals", got)
	}
	cases := []struct {
		query, want string
		total       int
	}{
		{"?page=2&page_size=2", "2026-01-15 DRAFT-0001 100/100; ", 3},
		{"?date_from=2026-02-01&date_to=2026-03-01", "2026-03-01 DRAFT-0002 250.75/0; 2026-02-10 DRAFT-0003 0/0; ", 2},
		{"?date_to=2026-01-15", "2026-01-15 DRAFT-0001 100/100; ", 1},
		{"?status=DRAFT&date_from=2026-03-01", "2026-03-01 DRAFT-0002 250.75/0; ", 1},
		{"?status=POSTED", "", 0},
	}
	for _, tc := range cases {
		page := listManualJournals(t, srv.URL, admin, tc.query)
		if got := journalDates(page.Items); got != tc.want || page.Total != tc.total {
			t.Errorf("%s = %s (total %d), want %s (total %d)", tc.query, got, page.Total, tc.want, tc.total)
		}
	}
	res := call(t, http.MethodGet, srv.URL+"/api/v1/manual-journals?date_from=2026-02-01&date_to=2026-01-31", nil, admin)
	if got := res.invalidFields(t); !slices.Equal(got, []string{"date_to"}) {
		t.Errorf("date_to before date_from: invalid fields %v, want [date_to]", got)
	}
}

func putManualJournal(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, body map[string]any) response {
	t.Helper()
	body["version"] = version
	return call(t, http.MethodPut, baseURL+"/api/v1/manual-journals/"+id, body, cookie)
}

func TestEditingADraftReplacesItsHeaderAndEveryLineWithTheCurrentVersion(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"manual_journal.create", "manual_journal.read"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Gaji",
		line(c.salaries, "DEBIT", "100"), line(c.cash, "CREDIT", "90"), line(c.cash, "CREDIT", "10")))

	edit := journalBody("2026-04-01", "Gaji April", line(c.salaries, "DEBIT", "120"), line(c.cash, "CREDIT", "120"))
	edit["external_reference"] = "SLIP-04"
	res := putManualJournal(t, srv.URL, loginAs(t, srv.URL, "akuntan@jsm.co.id"), draft.ID, 1, edit)

	if res.status != http.StatusOK {
		t.Fatalf("edit: status %d body %s", res.status, res.body)
	}
	got := decodeInto[manualJournal](t, res)
	if got.Version != 2 || got.JournalDate != "2026-04-01" || got.Description != "Gaji April" || got.ExternalReference != "SLIP-04" ||
		got.DraftCode != draft.DraftCode || got.UpdatedBy.Email != "akuntan@jsm.co.id" || got.CreatedBy.Email != adminEmail {
		t.Errorf("edited = %+v, want version 2, the new header, same draft code, updated by akuntan", got)
	}
	if want := "6101 DEBIT 120 - ; 1101 CREDIT 120 - ; "; lineSummary(got.Lines) != want {
		t.Errorf("lines = %s, want exactly the new lines %s", lineSummary(got.Lines), want)
	}

	stale := putManualJournal(t, srv.URL, admin, draft.ID, 1, journalBody("2026-05-01", "Basi"))
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale edit: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	if kept := decodeInto[manualJournal](t, getManualJournal(t, srv.URL, admin, draft.ID)); kept.Description != "Gaji April" || len(kept.Lines) != 2 {
		t.Errorf("after the stale edit = %+v, want the second save kept", kept)
	}
	if res := putManualJournal(t, srv.URL, admin, draft.ID, 0, journalBody("2026-05-01", "Tanpa version")); !slices.Equal(res.invalidFields(t), []string{"version"}) {
		t.Errorf("edit without version: %s, want 422 on version", res.body)
	}
	if res := putManualJournal(t, srv.URL, admin, "0190f1d2-0000-7000-8000-000000000009", 1, journalBody("2026-05-01", "Tidak ada")); res.status != http.StatusNotFound {
		t.Errorf("edit of no journal: status %d, want 404", res.status)
	}
}

func deleteManualJournal(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) response {
	t.Helper()
	return call(t, http.MethodDelete, fmt.Sprintf("%s/api/v1/manual-journals/%s?version=%d", baseURL, id, version), nil, cookie)
}

func TestDeletingADraftRemovesItWithItsLinesGivenTheCurrentVersion(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Salah", line(c.cash, "DEBIT", "1")))
	kept := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Benar"))
	if res := putManualJournal(t, srv.URL, admin, draft.ID, 1, journalBody("2026-03-31", "Salah lagi", line(c.cash, "DEBIT", "2"))); res.status != http.StatusOK {
		t.Fatalf("edit: status %d body %s", res.status, res.body)
	}

	if res := deleteManualJournal(t, srv.URL, admin, draft.ID, 1); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale delete: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	if res := deleteManualJournal(t, srv.URL, admin, draft.ID, 2); res.status != http.StatusNoContent {
		t.Fatalf("delete: status %d body %s, want 204", res.status, res.body)
	}

	if res := getManualJournal(t, srv.URL, admin, draft.ID); res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
		t.Errorf("deleted draft: status %d body %s, want 404 NOT_FOUND", res.status, res.body)
	}
	if page := listManualJournals(t, srv.URL, admin, ""); page.Total != 1 || page.Items[0].ID != kept.ID {
		t.Errorf("list = %s, want only the kept draft", journalDates(page.Items))
	}
	if res := deleteManualJournal(t, srv.URL, admin, draft.ID, 2); res.status != http.StatusNotFound {
		t.Errorf("delete again: status %d, want 404", res.status)
	}
	if res := call(t, http.MethodDelete, srv.URL+"/api/v1/manual-journals/"+kept.ID, nil, admin); res.status != http.StatusBadRequest {
		t.Errorf("delete without version: status %d, want 400", res.status)
	}
}

type formOptions struct {
	Currency    currency `json:"currency"`
	Accounts    []ref    `json:"accounts"`
	CostCenters []ref    `json:"cost_centers"`
}

func refCodes(refs []ref) string {
	out := ""
	for _, r := range refs {
		out += r.Code + " "
	}
	return out
}

func TestTheFormOffersOnlyActiveLeafAccountsAndActiveCostCenters(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	telco := createCostCenter(t, srv.URL, admin, "TELCO", "Telekomunikasi")
	retired := changeOf(c.revenue)
	retired["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, c.revenue.ID, retired); res.status != http.StatusOK {
		t.Fatalf("deactivate 4101: status %d body %s", res.status, res.body)
	}
	if res := updateCostCenter(t, srv.URL, admin, telco.ID, map[string]any{"name": telco.Name, "is_active": false, "version": telco.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate TELCO: status %d body %s", res.status, res.body)
	}

	res := call(t, http.MethodGet, srv.URL+"/api/v1/manual-journals/form-options", nil, admin)

	if res.status != http.StatusOK {
		t.Fatalf("form options: status %d body %s", res.status, res.body)
	}
	got := decodeInto[formOptions](t, res)
	if got.Currency != (currency{Code: "IDR", MinorUnit: 2}) {
		t.Errorf("currency = %+v, want IDR with 2 decimals", got.Currency)
	}
	if codes := refCodes(got.Accounts); codes != "1101 6101 " {
		t.Errorf("accounts = %s, want the active leaves 1101 6101 (no headers, not inactive 4101)", codes)
	}
	if codes := refCodes(got.CostCenters); codes != "BPO " || got.CostCenters[0].Name != "Business Process Outsourcing" {
		t.Errorf("cost centers = %+v, want only active BPO", got.CostCenters)
	}
}

func TestManualJournalsRequireTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"manual_journal.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Gaji", line(c.cash, "DEBIT", "1")))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without manual_journal.read", call(t, http.MethodGet, srv.URL+"/api/v1/manual-journals", nil, warehouse), http.StatusForbidden},
		{"detail without manual_journal.read", getManualJournal(t, srv.URL, warehouse, draft.ID), http.StatusForbidden},
		{"create without manual_journal.create", postManualJournal(t, srv.URL, reader, journalBody("2026-03-31", "X")), http.StatusForbidden},
		{"edit without manual_journal.create", putManualJournal(t, srv.URL, reader, draft.ID, 1, journalBody("2026-03-31", "X")), http.StatusForbidden},
		{"delete without manual_journal.create", deleteManualJournal(t, srv.URL, reader, draft.ID, 1), http.StatusForbidden},
		{"submit without manual_journal.submit", transitionJournal(t, srv.URL, reader, "submit", draft), http.StatusForbidden},
		{"return to draft without manual_journal.submit or .post", transitionJournal(t, srv.URL, reader, "return-to-draft", draft), http.StatusForbidden},
		{"post without manual_journal.post", transitionJournal(t, srv.URL, reader, "post", draft), http.StatusForbidden},
		{"void without manual_journal.void", voidJournal(t, srv.URL, reader, draft, "2026-04-01", "Batal"), http.StatusForbidden},
		{"form options without manual_journal.create", call(t, http.MethodGet, srv.URL+"/api/v1/manual-journals/form-options", nil, reader), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/manual-journals", nil), http.StatusUnauthorized},
		{"detail by a reader", getManualJournal(t, srv.URL, reader, draft.ID), http.StatusOK},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listManualJournals(t, srv.URL, reader, ""); page.Total != 1 || page.Items[0].Description != "Gaji" {
		t.Errorf("reader sees %s, want the untouched draft", journalDates(page.Items))
	}
}
