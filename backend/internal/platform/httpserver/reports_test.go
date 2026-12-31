package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type balance struct {
	Amount string `json:"amount"`
	Side   string `json:"side"`
}

func (b balance) String() string {
	if b.Side == "" {
		return b.Amount
	}
	return b.Amount + " " + b.Side
}

type generalLedgerLine struct {
	EntryDate    string  `json:"entry_date"`
	SourceType   string  `json:"source_type"`
	SourceID     string  `json:"source_id"`
	SourceNumber string  `json:"source_number"`
	EntryKind    string  `json:"entry_kind"`
	Description  string  `json:"description"`
	Memo         string  `json:"memo"`
	CostCenter   *ref    `json:"cost_center"`
	Side         string  `json:"side"`
	Amount       string  `json:"amount"`
	Balance      balance `json:"balance"`
}

type generalLedger struct {
	Account        ref                 `json:"account"`
	Currency       currency            `json:"currency"`
	CostCenter     *ref                `json:"cost_center"`
	DateFrom       string              `json:"date_from"`
	DateTo         string              `json:"date_to"`
	OpeningBalance balance             `json:"opening_balance"`
	ClosingBalance balance             `json:"closing_balance"`
	Items          []generalLedgerLine `json:"items"`
	Total          int                 `json:"total"`
	TotalDebit     string              `json:"total_debit"`
	TotalCredit    string              `json:"total_credit"`
}

// ledgerSummary renders lines as "2026-02-10 JV/2026/02/0001 Jasa Februari/- DEBIT 2500000.5 = 12500000.5 DEBIT; ".
func ledgerSummary(lines []generalLedgerLine) string {
	var b strings.Builder
	for _, l := range lines {
		memo := l.Memo
		if memo == "" {
			memo = "-"
		}
		fmt.Fprintf(&b, "%s %s %s/%s %s %s = %s; ", l.EntryDate, l.SourceNumber, l.Description, memo, l.Side, l.Amount, l.Balance)
	}
	return b.String()
}

type trialBalanceAmounts struct {
	OpeningDebit  string `json:"opening_debit"`
	OpeningCredit string `json:"opening_credit"`
	Debit         string `json:"debit"`
	Credit        string `json:"credit"`
	ClosingDebit  string `json:"closing_debit"`
	ClosingCredit string `json:"closing_credit"`
}

func (a trialBalanceAmounts) String() string {
	return fmt.Sprintf("%s/%s %s/%s %s/%s", a.OpeningDebit, a.OpeningCredit, a.Debit, a.Credit, a.ClosingDebit, a.ClosingCredit)
}

type trialBalanceRow struct {
	Account ref `json:"account"`
	trialBalanceAmounts
}

type trialBalance struct {
	Currency currency            `json:"currency"`
	DateFrom string              `json:"date_from"`
	DateTo   string              `json:"date_to"`
	Rows     []trialBalanceRow   `json:"rows"`
	Totals   trialBalanceAmounts `json:"totals"`
}

func (tb trialBalance) rows() []string {
	rows := make([]string, 0, len(tb.Rows))
	for _, r := range tb.Rows {
		rows = append(rows, r.Account.Code+" "+r.String())
	}
	return rows
}

// postedBooks is the shared world with 3101 Ekuitas Saldo Awal, an unused 1102 Bank, and
// five posted journals worked out by hand:
//
//	JV/2026/01/0001 2026-01-02 Saldo awal     Kas D 10.000.000      / Ekuitas K 10.000.000
//	JV/2026/02/0001 2026-02-10 Jasa Februari  Kas D 2.500.000,50    / Pendapatan K 2.500.000,50
//	JV/2026/03/0001 2026-03-05 Sewa Maret     Sewa (BPO) D 1.000.000 / Kas K 1.000.000
//	JV/2026/03/0002 2026-03-20 Gaji Maret     Gaji D 3.000.000      / Kas K 3.000.000
//	JV/2026/04/0001 2026-04-01 Jasa April     Kas D 750.000         / Pendapatan K 750.000
//
// plus a journal dated 2026-03-10 that is only submitted, so it is not in the ledger.
type postedBooks struct {
	world
	// assets is 1000 Aset, an Akun Header over bank.
	assets, equity, bank account
}

func newPostedBooks(t *testing.T) postedBooks {
	t.Helper()
	w := newWorld(t)
	baseURL, cookie := w.srv.URL, w.admin
	assets := w.createAssetsHeader(t)
	b := postedBooks{
		world:  w,
		assets: assets,
		equity: createAccount(t, baseURL, cookie, map[string]any{
			"code": "3101", "name": "Ekuitas Saldo Awal", "account_type": "EQUITY", "is_postable": true, "report_line": "OTHER_EQUITY",
		}),
		bank: createAccount(t, baseURL, cookie, map[string]any{
			"code": "1102", "name": "Bank", "account_type": "ASSET", "is_postable": true, "report_line": "CASH_AND_CASH_EQUIVALENTS", "parent_id": assets.ID,
		}),
	}
	post := func(date, description string, lines ...map[string]any) {
		draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody(date, description, lines...)))
		manualJournals.mustSubmitAndPost(t, baseURL, cookie, draft.ID, draft.Version)
	}
	post("2026-01-02", "Saldo awal", line(w.cash, "DEBIT", "10000000"), line(b.equity, "CREDIT", "10000000"))
	post("2026-02-10", "Jasa Februari", line(w.cash, "DEBIT", "2500000.50"), line(w.revenue, "CREDIT", "2500000.5"))
	rent := withCostCenter(line(w.rent, "DEBIT", "1000000"), w.bpo)
	rent["memo"] = "Sewa kantor"
	post("2026-03-05", "Sewa Maret", rent, line(w.cash, "CREDIT", "1000000"))
	post("2026-03-20", "Gaji Maret", line(w.salaries, "DEBIT", "3000000"), line(w.cash, "CREDIT", "3000000"))
	post("2026-04-01", "Jasa April", line(w.cash, "DEBIT", "750000"), line(w.revenue, "CREDIT", "750000"))
	unposted := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody("2026-03-10", "Belum diposting",
		line(w.cash, "DEBIT", "999"), line(w.revenue, "CREDIT", "999"))))
	manualJournals.mustTransition(t, baseURL, cookie, "submit", unposted.ID, unposted.Version)
	return b
}

func getReport(t *testing.T, baseURL string, cookie *http.Cookie, path string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+"/api/v1/reports/"+path, nil, cookie)
}

func mustGeneralLedger(t *testing.T, baseURL string, cookie *http.Cookie, query string) generalLedger {
	t.Helper()
	res := getReport(t, baseURL, cookie, "general-ledger?"+query)
	if res.status != http.StatusOK {
		t.Fatalf("general ledger %s: status %d body %s, want 200", query, res.status, res.body)
	}
	return decodeInto[generalLedger](t, res)
}

func mustTrialBalance(t *testing.T, baseURL string, cookie *http.Cookie, query string) trialBalance {
	t.Helper()
	res := getReport(t, baseURL, cookie, "trial-balance?"+query)
	if res.status != http.StatusOK {
		t.Fatalf("trial balance %s: status %d body %s, want 200", query, res.status, res.body)
	}
	return decodeInto[trialBalance](t, res)
}

func TestTheGeneralLedgerRunsAnAccountsBalanceAcrossPages(t *testing.T) {
	b := newPostedBooks(t)
	grantUser(t, b.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"journal_entry.read"}})
	srv := b.srv
	reader := loginAs(t, srv.URL, "akuntan@jsm.co.id")
	cash := "account_id=" + b.cash.ID + "&date_from=2026-02-01&date_to=2026-03-31"

	whole := mustGeneralLedger(t, srv.URL, reader, cash)

	if whole.Account.Code != "1101" || whole.Currency.Code != "IDR" || whole.DateFrom != "2026-02-01" || whole.DateTo != "2026-03-31" {
		t.Errorf("ledger = %s %s %s..%s, want 1101 in IDR for 2026-02-01..2026-03-31", whole.Account.Code, whole.Currency.Code, whole.DateFrom, whole.DateTo)
	}
	if got := whole.OpeningBalance.String(); got != "10000000 DEBIT" {
		t.Errorf("opening balance = %s, want 10000000 DEBIT", got)
	}
	want := "2026-02-10 JV/2026/02/0001 Jasa Februari/- DEBIT 2500000.5 = 12500000.5 DEBIT; " +
		"2026-03-05 JV/2026/03/0001 Sewa Maret/- CREDIT 1000000 = 11500000.5 DEBIT; " +
		"2026-03-20 JV/2026/03/0002 Gaji Maret/- CREDIT 3000000 = 8500000.5 DEBIT; "
	if got := ledgerSummary(whole.Items); got != want || whole.Total != 3 {
		t.Errorf("lines (total %d) =\n%s\nwant (total 3)\n%s", whole.Total, got, want)
	}
	if got := whole.ClosingBalance.String(); got != "8500000.5 DEBIT" {
		t.Errorf("closing balance = %s, want 8500000.5 DEBIT", got)
	}
	if got := whole.TotalDebit + " / " + whole.TotalCredit; got != "2500000.5 / 4000000" {
		t.Errorf("total Debit / Kredit = %s, want 2500000.5 / 4000000", got)
	}
	if l := whole.Items[0]; l.SourceType != "MANUAL_JOURNAL" || l.SourceID == "" || l.EntryKind != "ORIGINAL" {
		t.Errorf("first line source = %s %q %s, want an ORIGINAL entry of a MANUAL_JOURNAL", l.SourceType, l.SourceID, l.EntryKind)
	}

	// The running balance carries over from the page before.
	second := mustGeneralLedger(t, srv.URL, reader, cash+"&page=2&page_size=2")
	if got := ledgerSummary(second.Items); got != "2026-03-20 JV/2026/03/0002 Gaji Maret/- CREDIT 3000000 = 8500000.5 DEBIT; " || second.Total != 3 {
		t.Errorf("page 2 (total %d) = %s, want only the salary line at 8500000.5 DEBIT", second.Total, got)
	}
	if second.OpeningBalance.String() != "10000000 DEBIT" || second.ClosingBalance.String() != "8500000.5 DEBIT" {
		t.Errorf("page 2 opening %s closing %s, want those of the whole range", second.OpeningBalance, second.ClosingBalance)
	}
	if got := second.TotalDebit + " / " + second.TotalCredit; got != "2500000.5 / 4000000" {
		t.Errorf("page 2 total Debit / Kredit = %s, want those of the whole range", got)
	}

	// A Kredit-normal Account runs a Kredit balance from zero.
	revenue := mustGeneralLedger(t, srv.URL, reader, "account_id="+b.revenue.ID+"&date_from=2026-01-01&date_to=2026-12-31")
	if got := revenue.OpeningBalance.String() + " | " + ledgerSummary(revenue.Items); got != "0 | "+
		"2026-02-10 JV/2026/02/0001 Jasa Februari/- CREDIT 2500000.5 = 2500000.5 CREDIT; "+
		"2026-04-01 JV/2026/04/0001 Jasa April/- CREDIT 750000 = 3250000.5 CREDIT; " {
		t.Errorf("revenue ledger = %s", got)
	}

	// The Cost Center filter keeps only that Cost Center's lines, the opening balance too.
	rent := mustGeneralLedger(t, srv.URL, reader, "account_id="+b.rent.ID+"&date_from=2026-01-01&date_to=2026-12-31&cost_center_id="+b.bpo.ID)
	if got := ledgerSummary(rent.Items); got != "2026-03-05 JV/2026/03/0001 Sewa Maret/Sewa kantor DEBIT 1000000 = 1000000 DEBIT; " ||
		rent.CostCenter == nil || rent.CostCenter.Code != "BPO" || rent.Items[0].CostCenter == nil {
		t.Errorf("rent ledger for BPO = %s (cost center %v)", got, rent.CostCenter)
	}
	if got := rent.TotalDebit + " / " + rent.TotalCredit; got != "1000000 / 0" {
		t.Errorf("rent ledger totals for BPO = %s, want 1000000 / 0", got)
	}
	cashOfBPO := mustGeneralLedger(t, srv.URL, reader, cash+"&cost_center_id="+b.bpo.ID)
	if cashOfBPO.Total != 0 || cashOfBPO.OpeningBalance.String() != "0" || cashOfBPO.ClosingBalance.String() != "0" {
		t.Errorf("cash ledger for BPO = total %d, %s..%s, want nothing", cashOfBPO.Total, cashOfBPO.OpeningBalance, cashOfBPO.ClosingBalance)
	}
}

func TestTheTrialBalanceListsEveryLeafWithABalanceAndAlwaysBalances(t *testing.T) {
	b := newPostedBooks(t)
	grantUser(t, b.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"journal_entry.read"}})
	srv := b.srv
	reader := loginAs(t, srv.URL, "akuntan@jsm.co.id")

	march := mustTrialBalance(t, srv.URL, reader, "date_from=2026-03-01&date_to=2026-03-31")

	// Opening Debit/Kredit, then March's Debit/Kredit, then closing Debit/Kredit. 1102 Bank
	// has nothing yet and headers never hold a balance, so neither is listed.
	want := []string{
		"1101 12500000.5/0 0/4000000 8500000.5/0",
		"3101 0/10000000 0/0 0/10000000",
		"4101 0/2500000.5 0/0 0/2500000.5",
		"6101 0/0 3000000/0 3000000/0",
		"6201 0/0 1000000/0 1000000/0",
	}
	if got := march.rows(); !slices.Equal(got, want) {
		t.Errorf("March rows =\n%q\nwant\n%q", got, want)
	}
	if got := march.Totals.String(); got != "12500000.5/12500000.5 4000000/4000000 12500000.5/12500000.5" {
		t.Errorf("March totals = %s, want every Debit equal to its Kredit", got)
	}
	if march.Currency.Code != "IDR" || march.DateFrom != "2026-03-01" || march.DateTo != "2026-03-31" {
		t.Errorf("trial balance = %s for %s..%s", march.Currency.Code, march.DateFrom, march.DateTo)
	}

	// Without closing entries (Slice 1), Pendapatan and Beban carry on into the next year.
	nextYear := mustTrialBalance(t, srv.URL, reader, "date_from=2027-01-01&date_to=2027-01-31")
	want = []string{
		"1101 9250000.5/0 0/0 9250000.5/0",
		"3101 0/10000000 0/0 0/10000000",
		"4101 0/3250000.5 0/0 0/3250000.5",
		"6101 3000000/0 0/0 3000000/0",
		"6201 1000000/0 0/0 1000000/0",
	}
	if got := nextYear.rows(); !slices.Equal(got, want) {
		t.Errorf("January 2027 rows =\n%q\nwant\n%q", got, want)
	}
	if got := nextYear.Totals.String(); got != "13250000.5/13250000.5 0/0 13250000.5/13250000.5" {
		t.Errorf("January 2027 totals = %s", got)
	}
}

func TestReportsRejectARangeOrFilterTheyCannotReport(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	assets := w.createAssetsHeader(t)
	const unknown = "0190f1d2-0000-7000-8000-000000000000"
	march := "&date_from=2026-03-01&date_to=2026-03-31"

	cases := map[string]struct {
		path  string
		field string
	}{
		"ledger range ending before it starts":  {"general-ledger?account_id=" + w.cash.ID + "&date_from=2026-03-31&date_to=2026-03-01", "date_to"},
		"ledger of no Account":                  {"general-ledger?account_id=" + unknown + march, "account_id"},
		"ledger of a header Account":            {"general-ledger?account_id=" + assets.ID + march, "account_id"},
		"ledger of no Cost Center":              {"general-ledger?account_id=" + w.cash.ID + march + "&cost_center_id=" + unknown, "cost_center_id"},
		"trial balance ending before it starts": {"trial-balance?date_from=2026-03-31&date_to=2026-03-01", "date_to"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			res := getReport(t, srv.URL, admin, tc.path)
			if res.status != http.StatusUnprocessableEntity || !slices.Equal(res.invalidFields(t), []string{tc.field}) {
				t.Errorf("status %d body %s, want 422 on %s", res.status, res.body, tc.field)
			}
		})
	}
	if res := getReport(t, srv.URL, admin, "general-ledger?date_from=2026-03-01&date_to=2026-03-31"); res.status != http.StatusBadRequest {
		t.Errorf("ledger without account_id: status %d, want 400", res.status)
	}
}

func TestTheGeneralLedgerOffersEveryLeafAndCostCenterToFilterBy(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"journal_entry.read"}})
	srv := w.srv
	admin := w.admin
	w.createAssetsHeader(t)
	// An inactive leaf still has a ledger worth reading.
	body := changeOf(w.salaries)
	body["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, w.salaries.ID, body); res.status != http.StatusOK {
		t.Fatalf("deactivate 6101: status %d body %s", res.status, res.body)
	}

	res := getReport(t, srv.URL, loginAs(t, srv.URL, "akuntan@jsm.co.id"), "general-ledger/options")
	if res.status != http.StatusOK {
		t.Fatalf("options: status %d body %s", res.status, res.body)
	}
	options := decodeInto[struct {
		Accounts    []ref `json:"accounts"`
		CostCenters []ref `json:"cost_centers"`
	}](t, res)
	var codes []string
	for _, a := range options.Accounts {
		codes = append(codes, a.Code)
	}
	if !slices.Equal(codes, worldLeafCodes) {
		t.Errorf("accounts = %v, want the leaves %v", codes, worldLeafCodes)
	}
	if len(options.CostCenters) != 1 || options.CostCenters[0].Code != "BPO" {
		t.Errorf("cost centers = %v, want BPO", options.CostCenters)
	}
}

func TestReportsNeedJournalEntryRead(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"manual_journal.read", "account.read"}})
	srv := w.srv
	accountant := loginAs(t, srv.URL, "akuntan@jsm.co.id")

	for _, path := range []string{
		"general-ledger?account_id=" + w.cash.ID + "&date_from=2026-03-01&date_to=2026-03-31",
		"general-ledger/options",
		"trial-balance?date_from=2026-03-01&date_to=2026-03-31",
		"general-ledger/export?account_id=" + w.cash.ID + "&date_from=2026-03-01&date_to=2026-03-31",
		"trial-balance/export?date_from=2026-03-01&date_to=2026-03-31",
	} {
		if res := getReport(t, srv.URL, accountant, path); res.status != http.StatusForbidden || res.problemCode(t) != "PERMISSION_DENIED" {
			t.Errorf("%s without journal_entry.read: status %d body %s, want 403", path, res.status, res.body)
		}
	}
}

// A voided document's Journal Entry and its Jurnal Pembalik both stay in the ledger: the
// reports show each on its own date and, across both, a balance of zero.
func TestAVoidedDocumentAndItsReversalCancelOutInTheReports(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	rent := postedRent(t, srv.URL, admin, w)
	services := postedServices(t, srv.URL, admin, w)
	manualJournals.mustVoid(t, srv.URL, admin, rent.ID, rent.Version, "2026-04-02", "Salah Akun")
	salesInvoices.mustVoid(t, srv.URL, admin, services.ID, services.Version, "2026-04-02", "Salah harga")

	tb := mustTrialBalance(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30")
	wantRows := []string{
		"1101 0/0 1500000.5/1500000.5 0/0",
		"1201 0/0 13320000/13320000 0/0",
		"2101 0/0 1320000/1320000 0/0",
		"4101 0/0 12000000/12000000 0/0",
		"6201 0/0 1500000.5/1500000.5 0/0",
	}
	if !slices.Equal(tb.rows(), wantRows) || tb.Totals.String() != "0/0 29640001/29640001 0/0" {
		t.Errorf("trial balance = %v totals %s, want %v totals 0/0 29640001/29640001 0/0", tb.rows(), tb.Totals, wantRows)
	}
	ledger := mustGeneralLedger(t, srv.URL, admin, "account_id="+w.rent.ID+"&date_from=2026-03-01&date_to=2026-04-30")
	var kinds []string
	for _, l := range ledger.Items {
		kinds = append(kinds, l.EntryDate+" "+l.EntryKind+" "+l.SourceNumber+" "+l.Side)
	}
	if want := "2026-03-31 ORIGINAL JV/2026/03/0001 DEBIT; 2026-04-02 REVERSAL JV/2026/03/0001 CREDIT"; strings.Join(kinds, "; ") != want || ledger.ClosingBalance.String() != "0" {
		t.Errorf("rent ledger = %v closing %s, want %s closing 0", kinds, ledger.ClosingBalance, want)
	}
}

// A posted Sales Invoice is Pendapatan in the Laba Rugi and Piutang Usaha and PPN Keluaran in the
// Neraca; its void, dated in the next month, takes them out again from then on.
func TestASalesInvoiceReachesTheStatementsAndItsVoidTakesItOut(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	services := postedServices(t, srv.URL, admin, w)

	march := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-03-31")
	wantMarch := []string{
		"REPORT_LINE · REVENUE · Pendapatan · 12000000",
		"  4101 Pendapatan Jasa · 12000000",
		"SUBTOTAL · GROSS_PROFIT · Laba (Rugi) Bruto · 12000000",
		"SUBTOTAL · OPERATING_PROFIT · Laba (Rugi) Usaha · 12000000",
		"SUBTOTAL · PROFIT_BEFORE_TAX · Laba (Rugi) Sebelum Pajak · 12000000",
		"SUBTOTAL · NET_PROFIT · Laba (Rugi) Bersih · 12000000",
	}
	if got := march.lines(); !slices.Equal(got, wantMarch) {
		t.Errorf("profit and loss of March =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(wantMarch, "\n"))
	}
	posted := mustBalanceSheet(t, srv.URL, admin, "as_of=2026-03-31")
	wantPosted := []string{
		"HEADING · CURRENT_ASSET · Aset Lancar",
		"REPORT_LINE · TRADE_RECEIVABLES · Piutang usaha · 13320000",
		"  1201 Piutang Usaha · 13320000",
		"SUBTOTAL · TOTAL_CURRENT_ASSETS · Jumlah Aset Lancar · 13320000",
		"HEADING · NON_CURRENT_ASSET · Aset Tidak Lancar",
		"SUBTOTAL · TOTAL_NON_CURRENT_ASSETS · Jumlah Aset Tidak Lancar · 0",
		"TOTAL · TOTAL_ASSETS · Total Aset · 13320000",
		"HEADING · CURRENT_LIABILITY · Liabilitas Jangka Pendek",
		"REPORT_LINE · TAXES_PAYABLE · Utang pajak · 1320000",
		"  2101 PPN Keluaran · 1320000",
		"SUBTOTAL · TOTAL_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Pendek · 1320000",
		"HEADING · NON_CURRENT_LIABILITY · Liabilitas Jangka Panjang",
		"SUBTOTAL · TOTAL_NON_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Panjang · 0",
		"HEADING · EQUITY · Ekuitas",
		"CURRENT_YEAR_PROFIT · CURRENT_YEAR_PROFIT · Laba Tahun Berjalan · 12000000",
		"SUBTOTAL · TOTAL_EQUITY · Jumlah Ekuitas · 12000000",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 13320000",
	}
	if got := posted.lines(); !slices.Equal(got, wantPosted) {
		t.Errorf("balance sheet of the posted invoice =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(wantPosted, "\n"))
	}

	salesInvoices.mustVoid(t, srv.URL, admin, services.ID, services.Version, "2026-04-02", "Salah harga")

	marchAndApril := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30")
	wantVoided := []string{
		"SUBTOTAL · GROSS_PROFIT · Laba (Rugi) Bruto · 0",
		"SUBTOTAL · OPERATING_PROFIT · Laba (Rugi) Usaha · 0",
		"SUBTOTAL · PROFIT_BEFORE_TAX · Laba (Rugi) Sebelum Pajak · 0",
		"SUBTOTAL · NET_PROFIT · Laba (Rugi) Bersih · 0",
	}
	if got := marchAndApril.lines(); !slices.Equal(got, wantVoided) {
		t.Errorf("profit and loss of March and April =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(wantVoided, "\n"))
	}
	voided := mustBalanceSheet(t, srv.URL, admin, "as_of=2026-04-30")
	wantEmpty := []string{
		"HEADING · CURRENT_ASSET · Aset Lancar",
		"SUBTOTAL · TOTAL_CURRENT_ASSETS · Jumlah Aset Lancar · 0",
		"HEADING · NON_CURRENT_ASSET · Aset Tidak Lancar",
		"SUBTOTAL · TOTAL_NON_CURRENT_ASSETS · Jumlah Aset Tidak Lancar · 0",
		"TOTAL · TOTAL_ASSETS · Total Aset · 0",
		"HEADING · CURRENT_LIABILITY · Liabilitas Jangka Pendek",
		"SUBTOTAL · TOTAL_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Pendek · 0",
		"HEADING · NON_CURRENT_LIABILITY · Liabilitas Jangka Panjang",
		"SUBTOTAL · TOTAL_NON_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Panjang · 0",
		"HEADING · EQUITY · Ekuitas",
		"CURRENT_YEAR_PROFIT · CURRENT_YEAR_PROFIT · Laba Tahun Berjalan · 0",
		"SUBTOTAL · TOTAL_EQUITY · Jumlah Ekuitas · 0",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 0",
	}
	if got := voided.lines(); !slices.Equal(got, wantEmpty) {
		t.Errorf("balance sheet after the void =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(wantEmpty, "\n"))
	}
}
