package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type fiscalPeriod struct {
	ID         string   `json:"id"`
	StartDate  string   `json:"start_date"`
	EndDate    string   `json:"end_date"`
	Status     string   `json:"status"`
	Version    int      `json:"version"`
	ClosedAt   string   `json:"closed_at"`
	ClosedBy   *userRef `json:"closed_by"`
	ReopenedAt string   `json:"reopened_at"`
	ReopenedBy *userRef `json:"reopened_by"`
}

type userRef struct {
	Email string `json:"email"`
}

type fiscalYear struct {
	ID                  string         `json:"id"`
	Name                string         `json:"name"`
	StartDate           string         `json:"start_date"`
	EndDate             string         `json:"end_date"`
	Periods             []fiscalPeriod `json:"periods"`
	ClosingEntryNumbers []string       `json:"closing_entry_numbers"`
}

type fiscalYearPage struct {
	Items              []fiscalYear `json:"items"`
	Total              int          `json:"total"`
	ClosablePeriodID   string       `json:"closable_period_id"`
	ReopenablePeriodID string       `json:"reopenable_period_id"`
	NextStartYear      *int         `json:"next_start_year"`
}

func decodeInto[T any](t *testing.T, r response) T {
	t.Helper()
	var got T
	if err := json.Unmarshal(r.body, &got); err != nil {
		t.Fatalf("decode %T from %s: %v", got, r.body, err)
	}
	return got
}

func postFiscalYear(t *testing.T, baseURL string, cookie *http.Cookie, startYear int) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/fiscal-years", map[string]any{"start_year": startYear}, cookie)
}

// createFiscalYear creates the Fiscal Year starting in startYear and fails the test unless
// it is created.
func createFiscalYear(t *testing.T, baseURL string, cookie *http.Cookie, startYear int) fiscalYear {
	t.Helper()
	res := postFiscalYear(t, baseURL, cookie, startYear)
	if res.status != http.StatusCreated {
		t.Fatalf("create fiscal year %d: status %d, want 201; body %s", startYear, res.status, res.body)
	}
	return decodeInto[fiscalYear](t, res)
}

func listFiscalYears(t *testing.T, baseURL string, cookie *http.Cookie, query string) fiscalYearPage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/fiscal-years"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list fiscal years%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	return decodeInto[fiscalYearPage](t, res)
}

func periodSpans(periods []fiscalPeriod) string {
	out := ""
	for _, p := range periods {
		out += fmt.Sprintf("%s..%s %s; ", p.StartDate, p.EndDate, p.Status)
	}
	return out
}

func TestCreatingAFiscalYearOpensTwelveMonthlyPeriods(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)

	year := createFiscalYear(t, srv.URL, admin, 2024)

	if year.Name != "TF 2024" || year.StartDate != "2024-01-01" || year.EndDate != "2024-12-31" {
		t.Errorf("year = %s %s..%s, want TF 2024 2024-01-01..2024-12-31", year.Name, year.StartDate, year.EndDate)
	}
	want := "2024-01-01..2024-01-31 OPEN; 2024-02-01..2024-02-29 OPEN; 2024-03-01..2024-03-31 OPEN; " +
		"2024-04-01..2024-04-30 OPEN; 2024-05-01..2024-05-31 OPEN; 2024-06-01..2024-06-30 OPEN; " +
		"2024-07-01..2024-07-31 OPEN; 2024-08-01..2024-08-31 OPEN; 2024-09-01..2024-09-30 OPEN; " +
		"2024-10-01..2024-10-31 OPEN; 2024-11-01..2024-11-30 OPEN; 2024-12-01..2024-12-31 OPEN; "
	if got := periodSpans(year.Periods); got != want {
		t.Errorf("periods = %s\nwant %s", got, want)
	}
	page := listFiscalYears(t, srv.URL, admin, "")
	if page.Total != 1 || len(page.Items) != 1 || periodSpans(page.Items[0].Periods) != want {
		t.Errorf("list = %+v, want the one Fiscal Year with its 12 periods", page)
	}
}

// setFiscalYearStartMonth saves month as the Fiscal Year start month and returns the
// response, keeping every other Company Setting as it is.
func setFiscalYearStartMonth(t *testing.T, baseURL string, cookie *http.Cookie, month int) response {
	t.Helper()
	current := readSettings(t, baseURL, cookie)
	change := companySettingsUpdate{
		LegalName:            current.LegalName,
		NPWP:                 current.NPWP,
		Address:              current.Address,
		FiscalYearStartMonth: month,
		Version:              current.Version,
	}
	if current.NITKU != nil {
		change.NITKU = *current.NITKU
	}
	return call(t, http.MethodPut, baseURL+"/api/v1/company-settings", change, cookie)
}

func TestANonCalendarFiscalYearStartsInTheConfiguredMonthWhichThenLocks(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	if s := readSettings(t, srv.URL, admin); s.FiscalYearStartMonth != 1 || s.FiscalYearStartMonthLocked {
		t.Fatalf("provisioned start month = %d (locked %v), want January, unlocked", s.FiscalYearStartMonth, s.FiscalYearStartMonthLocked)
	}
	if res := setFiscalYearStartMonth(t, srv.URL, admin, 7); res.status != http.StatusOK {
		t.Fatalf("set start month July: status %d body %s", res.status, res.body)
	}

	year := createFiscalYear(t, srv.URL, admin, 2025)

	if year.Name != "TF 2025/2026" || year.StartDate != "2025-07-01" || year.EndDate != "2026-06-30" {
		t.Errorf("year = %s %s..%s, want TF 2025/2026 2025-07-01..2026-06-30", year.Name, year.StartDate, year.EndDate)
	}
	if first, last := year.Periods[0], year.Periods[11]; first.StartDate != "2025-07-01" || last.EndDate != "2026-06-30" {
		t.Errorf("periods run %s..%s, want 2025-07-01..2026-06-30", first.StartDate, last.EndDate)
	}
	settings := readSettings(t, srv.URL, admin)
	if settings.FiscalYearStartMonth != 7 || !settings.FiscalYearStartMonthLocked {
		t.Errorf("start month = %d (locked %v), want July, locked", settings.FiscalYearStartMonth, settings.FiscalYearStartMonthLocked)
	}
	res := setFiscalYearStartMonth(t, srv.URL, admin, 1)
	if got := res.invalidFields(t); !slices.Equal(got, []string{"fiscal_year_start_month"}) {
		t.Errorf("moving a locked start month: invalid fields %v, want [fiscal_year_start_month]; body %s", got, res.body)
	}
	if res := setFiscalYearStartMonth(t, srv.URL, admin, 7); res.status != http.StatusOK {
		t.Errorf("saving the locked start month unchanged: status %d body %s, want 200", res.status, res.body)
	}
}

func TestFiscalYearsFollowOneAnotherWithoutGapsAndListNewestFirst(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	createFiscalYear(t, srv.URL, admin, 2024)

	for _, startYear := range []int{2026, 2023, 2024, 1899, 9999} {
		res := postFiscalYear(t, srv.URL, admin, startYear)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"start_year"}) {
			t.Errorf("start year %d: invalid fields %v, want [start_year]; body %s", startYear, got, res.body)
		}
	}
	createFiscalYear(t, srv.URL, admin, 2025)

	page := listFiscalYears(t, srv.URL, admin, "")
	if page.Total != 2 || len(page.Items) != 2 || page.Items[0].Name != "TF 2025" || page.Items[1].Name != "TF 2024" {
		t.Errorf("list = %+v, want TF 2025 then TF 2024", page)
	}
	second := listFiscalYears(t, srv.URL, admin, "?page=2&page_size=1")
	if second.Total != 2 || len(second.Items) != 1 || second.Items[0].Name != "TF 2024" {
		t.Errorf("page 2 of 1 = %+v, want TF 2024 of 2", second)
	}
	if res := call(t, http.MethodGet, srv.URL+"/api/v1/fiscal-years?page_size=201", nil, admin); res.status != http.StatusUnprocessableEntity {
		t.Errorf("page_size 201: status %d, want 422", res.status)
	}
}

func transitionPeriod(t *testing.T, baseURL string, cookie *http.Cookie, verb string, p fiscalPeriod) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/fiscal-periods/"+p.ID+"/"+verb, map[string]any{"version": p.Version}, cookie)
}

// mustTransition closes or reopens p and returns it as changed.
func mustTransition(t *testing.T, baseURL string, cookie *http.Cookie, verb string, p fiscalPeriod) fiscalPeriod {
	t.Helper()
	res := transitionPeriod(t, baseURL, cookie, verb, p)
	if res.status != http.StatusOK {
		t.Fatalf("%s %s: status %d, want 200; body %s", verb, p.StartDate, res.status, res.body)
	}
	return decodeInto[fiscalPeriod](t, res)
}

func TestPeriodsCloseInOrderAndOnlyTheLastClosedOneReopens(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	y2024 := createFiscalYear(t, srv.URL, admin, 2024).Periods
	y2025 := createFiscalYear(t, srv.URL, admin, 2025).Periods
	jan, feb := y2024[0], y2024[1]

	outOfOrder := []struct {
		name string
		res  response
	}{
		{"close February before January", transitionPeriod(t, srv.URL, admin, "close", feb)},
		{"close the next year first", transitionPeriod(t, srv.URL, admin, "close", y2025[0])},
		{"reopen a period never closed", transitionPeriod(t, srv.URL, admin, "reopen", jan)},
	}
	for _, tc := range outOfOrder {
		if tc.res.status != http.StatusConflict || tc.res.problemCode(t) != "FISCAL_PERIOD_OUT_OF_ORDER" {
			t.Errorf("%s: status %d body %s, want 409 FISCAL_PERIOD_OUT_OF_ORDER", tc.name, tc.res.status, tc.res.body)
		}
	}

	jan = mustTransition(t, srv.URL, admin, "close", jan)
	if jan.Status != "CLOSED" || jan.Version != 2 || jan.ClosedBy == nil || jan.ClosedBy.Email != adminEmail || jan.ClosedAt == "" {
		t.Errorf("closed January = %+v, want CLOSED, version 2, closed by the administrator", jan)
	}
	feb = mustTransition(t, srv.URL, admin, "close", feb)
	if res := transitionPeriod(t, srv.URL, admin, "close", jan); res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_OUT_OF_ORDER" {
		t.Errorf("close January again: status %d body %s, want 409 FISCAL_PERIOD_OUT_OF_ORDER", res.status, res.body)
	}
	if res := transitionPeriod(t, srv.URL, admin, "reopen", jan); res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_OUT_OF_ORDER" {
		t.Errorf("reopen January before February: status %d body %s, want 409 FISCAL_PERIOD_OUT_OF_ORDER", res.status, res.body)
	}

	feb = mustTransition(t, srv.URL, admin, "reopen", feb)
	if feb.Status != "OPEN" || feb.ReopenedBy == nil || feb.ReopenedBy.Email != adminEmail || feb.ReopenedAt == "" || feb.ClosedBy == nil {
		t.Errorf("reopened February = %+v, want OPEN, reopened by the administrator, last close still shown", feb)
	}
	mustTransition(t, srv.URL, admin, "reopen", jan)

	listed := listFiscalYears(t, srv.URL, admin, "").Items[1].Periods
	if listed[0].Status != "OPEN" || listed[0].ReopenedBy == nil || listed[1].ClosedBy == nil {
		t.Errorf("listed TF 2024 = %s, want January and February reopened with their history", periodSpans(listed[:2]))
	}
}

func TestEveryPageSaysWhichPeriodsMayChangeAndWhereTheNextYearStarts(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	if empty := listFiscalYears(t, srv.URL, admin, ""); empty.ClosablePeriodID != "" || empty.ReopenablePeriodID != "" || empty.NextStartYear != nil {
		t.Errorf("without Fiscal Years = %+v, want nothing to close or reopen and no next start year", empty)
	}
	if res := setFiscalYearStartMonth(t, srv.URL, admin, 4); res.status != http.StatusOK {
		t.Fatalf("set start month April: status %d body %s", res.status, res.body)
	}
	oldest := createFiscalYear(t, srv.URL, admin, 2024).Periods
	createFiscalYear(t, srv.URL, admin, 2025)

	// The newest year alone is on the first page; the periods that may change are older.
	page := listFiscalYears(t, srv.URL, admin, "?page=1&page_size=1")
	if page.ClosablePeriodID != oldest[0].ID || page.ReopenablePeriodID != "" {
		t.Errorf("before any close: closable %q reopenable %q, want %q and none", page.ClosablePeriodID, page.ReopenablePeriodID, oldest[0].ID)
	}
	if page.NextStartYear == nil || *page.NextStartYear != 2026 {
		t.Errorf("next start year = %v, want 2026 (TF 2025/2026 ends March 2026)", page.NextStartYear)
	}

	mustTransition(t, srv.URL, admin, "close", oldest[0])
	page = listFiscalYears(t, srv.URL, admin, "?page=2&page_size=1")
	if page.ClosablePeriodID != oldest[1].ID || page.ReopenablePeriodID != oldest[0].ID {
		t.Errorf("after closing April 2024: closable %q reopenable %q, want %q and %q",
			page.ClosablePeriodID, page.ReopenablePeriodID, oldest[1].ID, oldest[0].ID)
	}
	if page.NextStartYear == nil || *page.NextStartYear != 2026 {
		t.Errorf("next start year on page 2 = %v, want 2026", page.NextStartYear)
	}
}

func TestChangingAPeriodNeedsItsCurrentVersionAndAnExistingPeriod(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	jan := createFiscalYear(t, srv.URL, admin, 2024).Periods[0]
	closed := mustTransition(t, srv.URL, admin, "close", jan)

	if res := transitionPeriod(t, srv.URL, admin, "reopen", jan); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("reopen with the version before closing: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	noVersion := call(t, http.MethodPost, srv.URL+"/api/v1/fiscal-periods/"+jan.ID+"/reopen", map[string]any{}, admin)
	if got := noVersion.invalidFields(t); !slices.Equal(got, []string{"version"}) {
		t.Errorf("reopen without version: invalid fields %v, want [version]; body %s", got, noVersion.body)
	}
	unknown := fiscalPeriod{ID: "0190a3c5-0000-7000-8000-000000000000", Version: 1}
	if res := transitionPeriod(t, srv.URL, admin, "close", unknown); res.status != http.StatusNotFound {
		t.Errorf("close an unknown period: status %d, want 404", res.status)
	}
	if still := listFiscalYears(t, srv.URL, admin, "").Items[0].Periods[0]; still.Status != "CLOSED" || still.Version != closed.Version {
		t.Errorf("January after rejected changes = %+v, want CLOSED at version %d", still, closed.Version)
	}
}

func TestFiscalPeriodsRequireTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"fiscal_period.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	jan := createFiscalYear(t, srv.URL, login(t, srv.URL), 2024).Periods[0]
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without fiscal_period.read", call(t, http.MethodGet, srv.URL+"/api/v1/fiscal-years", nil, warehouse), http.StatusForbidden},
		{"create without fiscal_period.create", postFiscalYear(t, srv.URL, reader, 2025), http.StatusForbidden},
		{"close without fiscal_period.update", transitionPeriod(t, srv.URL, reader, "close", jan), http.StatusForbidden},
		{"reopen without fiscal_period.update", transitionPeriod(t, srv.URL, reader, "reopen", jan), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/fiscal-years", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if page := listFiscalYears(t, srv.URL, reader, ""); page.Total != 1 || page.Items[0].Periods[0].Status != "OPEN" {
		t.Errorf("reader sees %+v, want TF 2024 with January still OPEN", page)
	}
}

// A period cannot close over a Jurnal Umum still waiting to be posted in it: the reviewer
// could then neither post it nor see why. Drafts do not wait on anyone, so they do not hold
// a close back, and neither does a pending journal of another period.
func TestAPeriodDoesNotCloseWhileAJournalDatedInItAwaitsPosting(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	jan, feb := w.year.Periods[0], w.year.Periods[1]
	pending := submittedDraft(t, srv.URL, admin, w, "2026-01-31")
	createManualJournal(t, srv.URL, admin, journalBody("2026-01-15", "Draf Januari",
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	submittedDraft(t, srv.URL, admin, w, "2026-02-01")

	res := transitionPeriod(t, srv.URL, admin, "close", jan)
	if res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_HAS_PENDING_DOCUMENTS" {
		t.Fatalf("close January over a submitted journal: status %d body %s, want 409 FISCAL_PERIOD_HAS_PENDING_DOCUMENTS", res.status, res.body)
	}
	if detail := decodeInto[struct{ Detail string }](t, res).Detail; !strings.Contains(detail, "1 Jurnal Umum") {
		t.Errorf("detail = %q, want it to count the 1 Jurnal Umum awaiting posting", detail)
	}
	if got := listFiscalYears(t, srv.URL, admin, "").Items[0].Periods[0]; got.Status != "OPEN" || got.Version != jan.Version {
		t.Errorf("January after the refused close = %s v%d, want still OPEN at v%d", got.Status, got.Version, jan.Version)
	}

	mustTransitionJournal(t, srv.URL, admin, "return-to-draft", pending)
	if jan = mustTransition(t, srv.URL, admin, "close", jan); jan.Status != "CLOSED" {
		t.Errorf("January once its journal is back to draft = %s, want CLOSED", jan.Status)
	}
	if res := transitionPeriod(t, srv.URL, admin, "close", feb); res.status != http.StatusConflict {
		t.Errorf("close February over its submitted journal: status %d, want 409", res.status)
	}
}
