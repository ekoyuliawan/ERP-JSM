package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

type balanceSheetRow struct {
	Kind              string                 `json:"kind"`
	Code              string                 `json:"code"`
	Label             string                 `json:"label"`
	Amount            *string                `json:"amount"`
	ComparativeAmount *string                `json:"comparative_amount"`
	Accounts          []profitAndLossAccount `json:"accounts"`
}

type balanceSheet struct {
	AsOf            string            `json:"as_of"`
	FiscalYearStart string            `json:"fiscal_year_start"`
	ComparativeAsOf *string           `json:"comparative_as_of"`
	HasUnmapped     bool              `json:"has_unmapped"`
	Rows            []balanceSheetRow `json:"rows"`
}

// lines renders the Neraca one line per row, a heading without figures, and the Accounts
// of a row indented below it.
func (b balanceSheet) lines() []string {
	var out []string
	for _, r := range b.Rows {
		parts := []string{r.Kind, r.Code, r.Label}
		if r.Amount != nil {
			parts = append(parts, amounts(*r.Amount, r.ComparativeAmount))
		}
		out = append(out, strings.Join(parts, " · "))
		for _, a := range r.Accounts {
			out = append(out, "  "+a.Account.Code+" "+a.Account.Name+" · "+amounts(a.Amount, a.ComparativeAmount))
		}
	}
	return out
}

func getBalanceSheet(t *testing.T, baseURL string, cookie *http.Cookie, query string) response {
	t.Helper()
	return getReport(t, baseURL, cookie, "balance-sheet?"+query)
}

func mustBalanceSheet(t *testing.T, baseURL string, cookie *http.Cookie, query string) balanceSheet {
	t.Helper()
	res := getBalanceSheet(t, baseURL, cookie, query)
	if res.status != http.StatusOK {
		t.Fatalf("balance sheet %s: status %d body %s, want 200", query, res.status, res.body)
	}
	return decodeInto[balanceSheet](t, res)
}

// balanceSheetBooks posts, in Fiscal Years 2025 to 2027, none of them closed (Rp):
//
//	2025-01-02 Kas D / Modal Disetor K 50.000.000
//	2025-03-01 Peralatan D / Utang Usaha K 12.000.000
//	2025-06-30 Piutang Usaha D / Pendapatan Jasa K 20.000.000
//	2025-09-30 Beban Gaji D / Kas K 8.000.000                 → laba 2025: 12.000.000
//	2026-02-01 Kas D / Pinjaman Bank K 30.000.000
//	2026-05-01 Kas D / Pendapatan Jasa K 15.000.000
//	2026-07-01 Beban Gaji D / Kas K 10.000.000
//	2026-11-30 Aset Lama (no Report Line) D / Kas K 1.000.000  → laba 2026: 5.000.000
//	2027-02-15 Kas D / Pendapatan Jasa K 4.000.000
//	2027-03-10 Beban Gaji D / Kas K 1.500.000,50
//	2027-04-01 Kas D / Pendapatan Jasa K 999 (after 31 Maret)
//
// Laba Ditahan 3201 never moves, so Saldo laba is only the profit not yet closed.
var (
	balanceSheetYears = apptest.FromYear(2025)
	// balanceSheetMappings opens Piutang Usaha to Manual Journals and leaves Laba Ditahan to be
	// mapped by the test.
	balanceSheetMappings = apptest.Unmapped(finance.AccountMappingARTrade, finance.AccountMappingRetainedEarnings)
)

func postBalanceSheetBooks(t *testing.T, c world) {
	t.Helper()
	pool, baseURL, cookie := c.Pool, c.srv.URL, c.admin
	createFiscalYear(t, baseURL, cookie, 2027)
	receivables := c.receivables
	equipment := createAccount(t, baseURL, cookie, map[string]any{"code": "1501", "name": "Peralatan", "account_type": "ASSET", "is_postable": true, "report_line": "PROPERTY_AND_EQUIPMENT"})
	oldAsset := createAccount(t, baseURL, cookie, map[string]any{"code": "1999", "name": "Aset Lama", "account_type": "ASSET", "is_postable": true, "report_line": "OTHER_CURRENT_ASSETS"})
	payables := createAccount(t, baseURL, cookie, map[string]any{"code": "2201", "name": "Utang Usaha", "account_type": "LIABILITY", "is_postable": true, "report_line": "TRADE_PAYABLES"})
	loan := createAccount(t, baseURL, cookie, map[string]any{"code": "2501", "name": "Pinjaman Bank", "account_type": "LIABILITY", "is_postable": true, "report_line": "LONG_TERM_LOANS"})
	createAccount(t, baseURL, cookie, map[string]any{"code": "2601", "name": "Liabilitas Imbalan Kerja", "account_type": "LIABILITY", "is_postable": true, "report_line": "EMPLOYEE_BENEFIT_LIABILITIES"})
	capital := createAccount(t, baseURL, cookie, map[string]any{"code": "3101", "name": "Modal Disetor", "account_type": "EQUITY", "is_postable": true, "report_line": "SHARE_CAPITAL"})
	if _, err := pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", oldAsset.ID); err != nil {
		t.Fatalf("unmap 1999: %v", err)
	}

	post := func(date string, debit, credit account, amount string) {
		draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody(date, "Transaksi "+date,
			line(debit, "DEBIT", amount), line(credit, "CREDIT", amount))))
		manualJournals.mustSubmitAndPost(t, baseURL, cookie, draft.ID, draft.Version)
	}
	post("2025-01-02", c.cash, capital, "50000000")
	post("2025-03-01", equipment, payables, "12000000")
	post("2025-06-30", receivables, c.revenue, "20000000")
	post("2025-09-30", c.salaries, c.cash, "8000000")
	post("2026-02-01", c.cash, loan, "30000000")
	post("2026-05-01", c.cash, c.revenue, "15000000")
	post("2026-07-01", c.salaries, c.cash, "10000000")
	post("2026-11-30", oldAsset, c.cash, "1000000")
	post("2027-02-15", c.cash, c.revenue, "4000000")
	post("2027-03-10", c.salaries, c.cash, "1500000.5")
	post("2027-04-01", c.cash, c.revenue, "999")
}

func TestTheBalanceSheetCarriesProfitNotYetClosedAndBalances(t *testing.T) {
	books := newWorld(t, balanceSheetYears, balanceSheetMappings)
	srv, admin := books.srv, books.admin
	postBalanceSheetBooks(t, books)
	if res := mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", books.retained.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map Laba Ditahan: status %d body %s", res.status, res.body)
	}

	// March 2027 while neither 2025 nor 2026 is closed, against the end of 2026.
	report := mustBalanceSheet(t, srv.URL, admin, "as_of=2027-03-31&compare=true")

	want := []string{
		"HEADING · CURRENT_ASSET · Aset Lancar",
		"REPORT_LINE · CASH_AND_CASH_EQUIVALENTS · Kas dan setara kas · 78499999.5 | 76000000",
		"  1101 Kas · 78499999.5 | 76000000",
		"REPORT_LINE · TRADE_RECEIVABLES · Piutang usaha · 20000000 | 20000000",
		"  1201 Piutang Usaha · 20000000 | 20000000",
		"SUBTOTAL · TOTAL_CURRENT_ASSETS · Jumlah Aset Lancar · 98499999.5 | 96000000",
		"HEADING · NON_CURRENT_ASSET · Aset Tidak Lancar",
		"REPORT_LINE · PROPERTY_AND_EQUIPMENT · Aset tetap · 12000000 | 12000000",
		"  1501 Peralatan · 12000000 | 12000000",
		"SUBTOTAL · TOTAL_NON_CURRENT_ASSETS · Jumlah Aset Tidak Lancar · 12000000 | 12000000",
		"UNMAPPED · UNMAPPED_ASSET · Aset belum dipetakan · 1000000 | 1000000",
		"  1999 Aset Lama · 1000000 | 1000000",
		"TOTAL · TOTAL_ASSETS · Total Aset · 111499999.5 | 109000000",
		"HEADING · CURRENT_LIABILITY · Liabilitas Jangka Pendek",
		"REPORT_LINE · TRADE_PAYABLES · Utang usaha · 12000000 | 12000000",
		"  2201 Utang Usaha · 12000000 | 12000000",
		"SUBTOTAL · TOTAL_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Pendek · 12000000 | 12000000",
		"HEADING · NON_CURRENT_LIABILITY · Liabilitas Jangka Panjang",
		"REPORT_LINE · LONG_TERM_LOANS · Pinjaman jangka panjang · 30000000 | 30000000",
		"  2501 Pinjaman Bank · 30000000 | 30000000",
		"SUBTOTAL · TOTAL_NON_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Panjang · 30000000 | 30000000",
		"HEADING · EQUITY · Ekuitas",
		"REPORT_LINE · SHARE_CAPITAL · Modal saham · 50000000 | 50000000",
		"  3101 Modal Disetor · 50000000 | 50000000",
		// The profit of 2025 and 2026 at the end of March 2027, of 2025 at the end of 2026,
		// sits where the Jurnal Penutup will put it.
		"REPORT_LINE · RETAINED_EARNINGS · Saldo laba · 17000000 | 12000000",
		"  3201 Laba Ditahan · 17000000 | 12000000",
		"CURRENT_YEAR_PROFIT · CURRENT_YEAR_PROFIT · Laba Tahun Berjalan · 2499999.5 | 5000000",
		"SUBTOTAL · TOTAL_EQUITY · Jumlah Ekuitas · 69499999.5 | 67000000",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 111499999.5 | 109000000",
	}
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("balance sheet =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if report.AsOf != "2027-03-31" || report.FiscalYearStart != "2027-01-01" ||
		report.ComparativeAsOf == nil || *report.ComparativeAsOf != "2026-12-31" || !report.HasUnmapped {
		t.Errorf("as of %s from %s, comparative %v, unmapped %v; want 2027-03-31 from 2027-01-01, comparative 2026-12-31, unmapped",
			report.AsOf, report.FiscalYearStart, report.ComparativeAsOf, report.HasUnmapped)
	}
}

func TestTheBalanceSheetOfTheFirstFiscalYearHasNoComparative(t *testing.T) {
	books := newWorld(t, balanceSheetYears, balanceSheetMappings)
	srv, admin := books.srv, books.admin
	postBalanceSheetBooks(t, books)
	mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", books.retained.ID, 0)

	report := mustBalanceSheet(t, srv.URL, admin, "as_of=2025-06-30&compare=true")

	// Saldo laba is zero, so it is left out; the year's profit is all Laba Tahun Berjalan.
	want := []string{
		"HEADING · CURRENT_ASSET · Aset Lancar",
		"REPORT_LINE · CASH_AND_CASH_EQUIVALENTS · Kas dan setara kas · 50000000",
		"  1101 Kas · 50000000",
		"REPORT_LINE · TRADE_RECEIVABLES · Piutang usaha · 20000000",
		"  1201 Piutang Usaha · 20000000",
		"SUBTOTAL · TOTAL_CURRENT_ASSETS · Jumlah Aset Lancar · 70000000",
		"HEADING · NON_CURRENT_ASSET · Aset Tidak Lancar",
		"REPORT_LINE · PROPERTY_AND_EQUIPMENT · Aset tetap · 12000000",
		"  1501 Peralatan · 12000000",
		"SUBTOTAL · TOTAL_NON_CURRENT_ASSETS · Jumlah Aset Tidak Lancar · 12000000",
		"TOTAL · TOTAL_ASSETS · Total Aset · 82000000",
		"HEADING · CURRENT_LIABILITY · Liabilitas Jangka Pendek",
		"REPORT_LINE · TRADE_PAYABLES · Utang usaha · 12000000",
		"  2201 Utang Usaha · 12000000",
		"SUBTOTAL · TOTAL_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Pendek · 12000000",
		"HEADING · NON_CURRENT_LIABILITY · Liabilitas Jangka Panjang",
		"SUBTOTAL · TOTAL_NON_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Panjang · 0",
		"HEADING · EQUITY · Ekuitas",
		"REPORT_LINE · SHARE_CAPITAL · Modal saham · 50000000",
		"  3101 Modal Disetor · 50000000",
		"CURRENT_YEAR_PROFIT · CURRENT_YEAR_PROFIT · Laba Tahun Berjalan · 20000000",
		"SUBTOTAL · TOTAL_EQUITY · Jumlah Ekuitas · 70000000",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 82000000",
	}
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("balance sheet =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if report.FiscalYearStart != "2025-01-01" || report.ComparativeAsOf != nil || report.HasUnmapped {
		t.Errorf("from %s, comparative %v, unmapped %v; want from 2025-01-01, no comparative, nothing unmapped",
			report.FiscalYearStart, report.ComparativeAsOf, report.HasUnmapped)
	}
}

func TestTheBalanceSheetRejectsWhatItCannotReport(t *testing.T) {
	books := newWorld(t, balanceSheetYears, balanceSheetMappings)
	grantUser(t, books.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"journal_entry.read"}})
	srv, admin := books.srv, books.admin
	postBalanceSheetBooks(t, books)

	unmapped := getBalanceSheet(t, srv.URL, admin, "as_of=2027-03-31")
	if unmapped.status != http.StatusConflict || unmapped.problemCode(t) != "ACCOUNT_MAPPING_MISSING" ||
		!strings.Contains(string(unmapped.body), "RETAINED_EARNINGS") {
		t.Errorf("without Laba Ditahan: status %d body %s, want 409 ACCOUNT_MAPPING_MISSING naming RETAINED_EARNINGS",
			unmapped.status, unmapped.body)
	}

	mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", books.retained.ID, 0)
	outside := getBalanceSheet(t, srv.URL, admin, "as_of=2024-12-31")
	if !slices.Equal(outside.invalidFields(t), []string{"as_of"}) {
		t.Errorf("before every Fiscal Year: status %d body %s, want 422 on as_of", outside.status, outside.body)
	}

	if res := getBalanceSheet(t, srv.URL, loginAs(t, srv.URL, "akuntan@jsm.co.id"), "as_of=2027-03-31"); res.status != http.StatusForbidden {
		t.Errorf("journal_entry.read only: status %d, want 403", res.status)
	}
}
