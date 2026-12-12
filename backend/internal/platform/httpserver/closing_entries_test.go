package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// closingBooks is TF 2026 and TF 2027 with 3201 Laba Ditahan, which retained maps when
// mapped, and the Accounts below. Each test posts its own journals against Kas.
type closingBooks struct {
	journalChart
	rent, retained account
}

func newClosingBooks(t *testing.T, baseURL string, cookie *http.Cookie, mapped bool) closingBooks {
	t.Helper()
	createFiscalYear(t, baseURL, cookie, 2026)
	createFiscalYear(t, baseURL, cookie, 2027)
	c := newJournalChart(t, baseURL, cookie)
	leaf := func(code, name, accountType, line string) account {
		return createAccount(t, baseURL, cookie, map[string]any{
			"code": code, "name": name, "account_type": accountType, "is_postable": true, "report_line": line,
		})
	}
	b := closingBooks{
		journalChart: c,
		rent:         leaf("6201", "Beban Sewa", "EXPENSE", "GENERAL_AND_ADMINISTRATIVE_EXPENSES"),
		retained:     leaf("3201", "Laba Ditahan", "EQUITY", "RETAINED_EARNINGS"),
	}
	if mapped {
		b.mapRetained(t, baseURL, cookie)
	}
	return b
}

func (b closingBooks) mapRetained(t *testing.T, baseURL string, cookie *http.Cookie) {
	t.Helper()
	if res := mapAccount(t, baseURL, cookie, "RETAINED_EARNINGS", b.retained.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map Laba Ditahan: status %d body %s", res.status, res.body)
	}
}

// post posts a journal on date moving amount between Kas and l, l on the side it names.
func (b closingBooks) post(t *testing.T, baseURL string, cookie *http.Cookie, date string, l map[string]any, amount string) {
	t.Helper()
	side := "CREDIT"
	if l["side"] == "CREDIT" {
		side = "DEBIT"
	}
	draft := createManualJournal(t, baseURL, cookie, journalBody(date, "Transaksi "+date, l, line(b.cash, side, amount)))
	mustPostJournal(t, baseURL, cookie, mustTransitionJournal(t, baseURL, cookie, "submit", draft).manualJournal)
}

// yearOf is the listed Fiscal Year named name.
func yearOf(t *testing.T, baseURL string, cookie *http.Cookie, name string) fiscalYear {
	t.Helper()
	for _, y := range listFiscalYears(t, baseURL, cookie, "").Items {
		if y.Name == name {
			return y
		}
	}
	t.Fatalf("no fiscal year %s", name)
	return fiscalYear{}
}

// closeUpToDecember closes January to November of TF 2026 and returns December, still open.
func closeUpToDecember(t *testing.T, baseURL string, cookie *http.Cookie) fiscalPeriod {
	t.Helper()
	periods := yearOf(t, baseURL, cookie, "TF 2026").Periods
	for _, p := range periods[:11] {
		mustTransition(t, baseURL, cookie, "close", p)
	}
	return periods[11]
}

// december is December of TF 2026 as listed now.
func december(t *testing.T, baseURL string, cookie *http.Cookie) fiscalPeriod {
	t.Helper()
	return yearOf(t, baseURL, cookie, "TF 2026").Periods[11]
}

// ledgerOn renders the lines of account dated day, of one Cost Center when costCenterID is
// not empty.
func ledgerOn(t *testing.T, baseURL string, cookie *http.Cookie, a account, day, costCenterID string) string {
	t.Helper()
	query := "account_id=" + a.ID + "&date_from=" + day + "&date_to=" + day
	if costCenterID != "" {
		query += "&cost_center_id=" + costCenterID
	}
	return ledgerSummary(mustGeneralLedger(t, baseURL, cookie, query).Items)
}

func TestClosingDecemberPostsAJurnalPenutupThatMovesTheYearsProfitToLabaDitahan(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	b := newClosingBooks(t, srv.URL, admin, true)
	b.post(t, srv.URL, admin, "2026-03-10", withCostCenter(line(b.revenue, "CREDIT", "10000000"), b.bpo), "10000000")
	b.post(t, srv.URL, admin, "2026-04-10", line(b.revenue, "CREDIT", "2000000"), "2000000")
	b.post(t, srv.URL, admin, "2026-06-30", withCostCenter(line(b.salaries, "DEBIT", "7000000"), b.bpo), "7000000")
	b.post(t, srv.URL, admin, "2026-09-30", line(b.rent, "DEBIT", "1000000.25"), "1000000.25")
	// Since then 6201 and BPO were retired, and 4101 now wants a Cost Center on every line.
	rent := changeOf(b.rent)
	rent["is_active"] = false
	revenue := changeOf(b.revenue)
	revenue["is_cost_center_required"] = true
	for _, change := range []struct {
		id   string
		body map[string]any
	}{{b.rent.ID, rent}, {b.revenue.ID, revenue}} {
		if res := updateAccount(t, srv.URL, admin, change.id, change.body); res.status != http.StatusOK {
			t.Fatalf("update account: status %d body %s", res.status, res.body)
		}
	}
	if res := updateCostCenter(t, srv.URL, admin, b.bpo.ID, map[string]any{"name": b.bpo.Name, "is_active": false, "version": b.bpo.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate BPO: status %d body %s", res.status, res.body)
	}
	dec := closeUpToDecember(t, srv.URL, admin)
	balanceSheetBefore := mustBalanceSheet(t, srv.URL, admin, "as_of=2026-12-31").lines()
	profitAndLossBefore := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-01-01&date_to=2027-01-31").lines()

	if got := mustTransition(t, srv.URL, admin, "close", dec); got.Status != "CLOSED" {
		t.Fatalf("December is %s, want CLOSED", got.Status)
	}

	if got := yearOf(t, srv.URL, admin, "TF 2026").ClosingEntryNumbers; !slices.Equal(got, []string{"JP/2026/01"}) {
		t.Errorf("TF 2026 closing entries = %v, want [JP/2026/01]", got)
	}
	// One line per Account and Cost Center with a balance, on the other side.
	for _, tc := range []struct {
		name         string
		account      account
		costCenterID string
		want         string
	}{
		{"4101 BPO", b.revenue, b.bpo.ID, "2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- DEBIT 10000000 = 0; "},
		{"4101", b.revenue, "", "2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- DEBIT 10000000 = 2000000 CREDIT; " +
			"2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- DEBIT 2000000 = 0; "},
		{"6101 BPO", b.salaries, b.bpo.ID, "2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- CREDIT 7000000 = 0; "},
		{"6201", b.rent, "", "2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- CREDIT 1000000.25 = 0; "},
		// The profit, 3.999.999,75, without a Cost Center.
		{"3201", b.retained, "", "2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- CREDIT 3999999.75 = 3999999.75 CREDIT; "},
	} {
		if got := ledgerOn(t, srv.URL, admin, tc.account, "2026-12-31", tc.costCenterID); got != tc.want {
			t.Errorf("%s on 31 Desember = %q, want %q", tc.name, got, tc.want)
		}
	}
	// 2027 opens with nothing on Revenue and Expense.
	tb := mustTrialBalance(t, srv.URL, admin, "date_from=2027-01-01&date_to=2027-01-31")
	if got, want := tb.rows(), []string{
		"1101 3999999.75/0 0/0 3999999.75/0",
		"3201 0/3999999.75 0/0 0/3999999.75",
	}; !slices.Equal(got, want) {
		t.Errorf("trial balance January 2027 = %v, want %v", got, want)
	}
	// The Jurnal Penutup only moves balances: the Neraca is unchanged, and the Laba Rugi
	// never shows it.
	if got := mustBalanceSheet(t, srv.URL, admin, "as_of=2026-12-31").lines(); !slices.Equal(got, balanceSheetBefore) {
		t.Errorf("balance sheet after closing =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(balanceSheetBefore, "\n"))
	}
	if got := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-01-01&date_to=2027-01-31").lines(); !slices.Equal(got, profitAndLossBefore) {
		t.Errorf("profit and loss after closing =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(profitAndLossBefore, "\n"))
	}
}

func TestALossIsClosedToTheDebitOfLabaDitahan(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	b := newClosingBooks(t, srv.URL, admin, true)
	b.post(t, srv.URL, admin, "2026-05-02", line(b.revenue, "CREDIT", "1000000"), "1000000")
	b.post(t, srv.URL, admin, "2026-05-03", line(b.salaries, "DEBIT", "3000000"), "3000000")

	mustTransition(t, srv.URL, admin, "close", closeUpToDecember(t, srv.URL, admin))

	if got, want := ledgerOn(t, srv.URL, admin, b.retained, "2026-12-31", ""),
		"2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- DEBIT 2000000 = 2000000 DEBIT; "; got != want {
		t.Errorf("3201 on 31 Desember = %q, want %q", got, want)
	}
}

func TestDecemberDoesNotCloseWithoutLabaDitahanAndNothingChanges(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	b := newClosingBooks(t, srv.URL, admin, false)
	b.post(t, srv.URL, admin, "2026-05-02", line(b.revenue, "CREDIT", "1000000"), "1000000")
	dec := closeUpToDecember(t, srv.URL, admin)

	res := transitionPeriod(t, srv.URL, admin, "close", dec)

	if res.status != http.StatusConflict || res.problemCode(t) != "ACCOUNT_MAPPING_MISSING" {
		t.Fatalf("close without Laba Ditahan: status %d body %s, want 409 ACCOUNT_MAPPING_MISSING", res.status, res.body)
	}
	if got := december(t, srv.URL, admin); got.Status != "OPEN" || got.Version != dec.Version {
		t.Errorf("December is %s at version %d, want OPEN at %d", got.Status, got.Version, dec.Version)
	}
	// No number was used: the first Jurnal Penutup is still JP/2026/01.
	b.mapRetained(t, srv.URL, admin)
	mustTransition(t, srv.URL, admin, "close", dec)
	if got := yearOf(t, srv.URL, admin, "TF 2026").ClosingEntryNumbers; !slices.Equal(got, []string{"JP/2026/01"}) {
		t.Errorf("TF 2026 closing entries = %v, want [JP/2026/01]", got)
	}
}

func TestClosingDecemberAgainClosesOnlyWhatWasPostedSince(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	b := newClosingBooks(t, srv.URL, admin, true)
	b.post(t, srv.URL, admin, "2026-05-02", line(b.revenue, "CREDIT", "1000000"), "1000000")
	dec := mustTransition(t, srv.URL, admin, "close", closeUpToDecember(t, srv.URL, admin))

	// Reopened and closed with nothing new: no Jurnal Penutup.
	dec = mustTransition(t, srv.URL, admin, "close", mustTransition(t, srv.URL, admin, "reopen", dec))
	if got := yearOf(t, srv.URL, admin, "TF 2026").ClosingEntryNumbers; !slices.Equal(got, []string{"JP/2026/01"}) {
		t.Errorf("after closing again with nothing new: %v, want [JP/2026/01]", got)
	}

	mustTransition(t, srv.URL, admin, "reopen", dec)
	b.post(t, srv.URL, admin, "2026-12-15", line(b.revenue, "CREDIT", "500000"), "500000")
	mustTransition(t, srv.URL, admin, "close", december(t, srv.URL, admin))

	if got := yearOf(t, srv.URL, admin, "TF 2026").ClosingEntryNumbers; !slices.Equal(got, []string{"JP/2026/01", "JP/2026/02"}) {
		t.Errorf("after closing again: %v, want [JP/2026/01 JP/2026/02]", got)
	}
	if got, want := ledgerOn(t, srv.URL, admin, b.revenue, "2026-12-31", ""),
		"2026-12-31 JP/2026/01 Jurnal Penutup TF 2026/- DEBIT 1000000 = 500000 CREDIT; "+
			"2026-12-31 JP/2026/02 Jurnal Penutup TF 2026/- DEBIT 500000 = 0; "; got != want {
		t.Errorf("4101 on 31 Desember = %q, want %q", got, want)
	}
}

func TestAYearWithoutRevenueOrExpenseHasNoJurnalPenutup(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	b := newClosingBooks(t, srv.URL, admin, true)
	// A balance that came and went is nothing to close either.
	b.post(t, srv.URL, admin, "2026-05-02", line(b.revenue, "CREDIT", "1000000"), "1000000")
	b.post(t, srv.URL, admin, "2026-05-03", line(b.revenue, "DEBIT", "1000000"), "1000000")

	mustTransition(t, srv.URL, admin, "close", closeUpToDecember(t, srv.URL, admin))

	if got := yearOf(t, srv.URL, admin, "TF 2026").ClosingEntryNumbers; len(got) != 0 {
		t.Errorf("TF 2026 closing entries = %v, want none", got)
	}
}
