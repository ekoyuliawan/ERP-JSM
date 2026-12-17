package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type profitAndLossAccount struct {
	Account           ref     `json:"account"`
	Amount            string  `json:"amount"`
	ComparativeAmount *string `json:"comparative_amount"`
}

type profitAndLossRow struct {
	Kind              string                 `json:"kind"`
	Code              string                 `json:"code"`
	Label             string                 `json:"label"`
	Amount            string                 `json:"amount"`
	ComparativeAmount *string                `json:"comparative_amount"`
	Accounts          []profitAndLossAccount `json:"accounts"`
}

type reportRange struct {
	DateFrom string `json:"date_from"`
	DateTo   string `json:"date_to"`
}

type profitAndLoss struct {
	DateFrom    string             `json:"date_from"`
	DateTo      string             `json:"date_to"`
	Comparative *reportRange       `json:"comparative"`
	CostCenter  *costCenterRefBody `json:"cost_center"`
	HasUnmapped bool               `json:"has_unmapped"`
	Rows        []profitAndLossRow `json:"rows"`
}

type costCenterRefBody struct {
	ID   string `json:"id"`
	Code string `json:"code"`
}

func amounts(amount string, comparative *string) string {
	if comparative == nil {
		return amount
	}
	return amount + " | " + *comparative
}

// lines renders the report one line per row, its Accounts indented below it.
func (p profitAndLoss) lines() []string {
	var out []string
	for _, r := range p.Rows {
		out = append(out, strings.Join([]string{r.Kind, r.Code, r.Label, amounts(r.Amount, r.ComparativeAmount)}, " · "))
		for _, a := range r.Accounts {
			out = append(out, "  "+a.Account.Code+" "+a.Account.Name+" · "+amounts(a.Amount, a.ComparativeAmount))
		}
	}
	return out
}

func mustProfitAndLoss(t *testing.T, baseURL string, cookie *http.Cookie, query string) profitAndLoss {
	t.Helper()
	res := getReport(t, baseURL, cookie, "profit-and-loss?"+query)
	if res.status != http.StatusOK {
		t.Fatalf("profit and loss %s: status %d body %s, want 200", query, res.status, res.body)
	}
	return decodeInto[profitAndLoss](t, res)
}

// profitAndLossBooks posts, in Fiscal Years 2025 and 2026 (Rp):
//
//	2025-02-15 Pendapatan Jasa K 8.000.000          2025-03-31 Beban Gaji D 3.000.000
//	2025-04-01 Pendapatan Jasa K 1 (after the comparative range)
//	2026-01-15 Pendapatan Jasa K 6.000.000 (BPO)    2026-01-20 Pendapatan Jasa K 4.000.000
//	2026-02-01 Beban Pokok Jasa D 2.500.000 (BPO)   2026-02-02 Beban Pokok Jasa D 1.500.000
//	2026-02-10 Beban Iklan D 500.000,25             2026-02-20 Beban Gaji D 2.000.000 (BPO)
//	2026-03-01 Pendapatan Bunga K 100.000           2026-03-05 Beban Bank D 50.000
//	2026-03-10 Pendapatan Lama (no Report Line) K 300.000
//	2026-03-31 Beban Pajak Penghasilan D 900.000    2026-04-02 Pendapatan Jasa K 777 (after the range)
//
// each against Kas. 6401 Beban Lain-lain and the unmapped 6999 Beban Lama never move.
func postProfitAndLossBooks(t *testing.T, c world) {
	t.Helper()
	pool, baseURL, cookie := c.Pool, c.srv.URL, c.admin
	interest := createAccount(t, baseURL, cookie, map[string]any{"code": "4901", "name": "Pendapatan Bunga", "account_type": "REVENUE", "is_postable": true, "report_line": "OTHER_INCOME"})
	oldRevenue := createAccount(t, baseURL, cookie, map[string]any{"code": "4999", "name": "Pendapatan Lama", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	cost := createAccount(t, baseURL, cookie, map[string]any{"code": "5101", "name": "Beban Pokok Jasa", "account_type": "EXPENSE", "is_postable": true, "report_line": "COST_OF_REVENUE"})
	ads := createAccount(t, baseURL, cookie, map[string]any{"code": "6301", "name": "Beban Iklan", "account_type": "EXPENSE", "is_postable": true, "report_line": "SELLING_EXPENSES"})
	createAccount(t, baseURL, cookie, map[string]any{"code": "6401", "name": "Beban Lain-lain", "account_type": "EXPENSE", "is_postable": true, "report_line": "OTHER_EXPENSES"})
	oldExpense := createAccount(t, baseURL, cookie, map[string]any{"code": "6999", "name": "Beban Lama", "account_type": "EXPENSE", "is_postable": true, "report_line": "OTHER_EXPENSES"})
	bank := createAccount(t, baseURL, cookie, map[string]any{"code": "7101", "name": "Beban Bank", "account_type": "EXPENSE", "is_postable": true, "report_line": "FINANCE_COSTS"})
	tax := createAccount(t, baseURL, cookie, map[string]any{"code": "8101", "name": "Beban Pajak Penghasilan", "account_type": "EXPENSE", "is_postable": true, "report_line": "INCOME_TAX_EXPENSE"})
	// Accounts from before Report Lines existed.
	for _, a := range []account{oldRevenue, oldExpense} {
		if _, err := pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", a.ID); err != nil {
			t.Fatalf("unmap %s: %v", a.Code, err)
		}
	}

	post := func(date string, l map[string]any, amount string) {
		side := "CREDIT"
		if l["side"] == "CREDIT" {
			side = "DEBIT"
		}
		draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody(date, "Transaksi "+date, l, line(c.cash, side, amount))))
		manualJournals.mustSubmitAndPost(t, baseURL, cookie, draft.ID, draft.Version)
	}
	post("2025-02-15", line(c.revenue, "CREDIT", "8000000"), "8000000")
	post("2025-03-31", line(c.salaries, "DEBIT", "3000000"), "3000000")
	post("2025-04-01", line(c.revenue, "CREDIT", "1"), "1")
	post("2026-01-15", withCostCenter(line(c.revenue, "CREDIT", "6000000"), c.bpo), "6000000")
	post("2026-01-20", line(c.revenue, "CREDIT", "4000000"), "4000000")
	post("2026-02-01", withCostCenter(line(cost, "DEBIT", "2500000"), c.bpo), "2500000")
	post("2026-02-02", line(cost, "DEBIT", "1500000"), "1500000")
	post("2026-02-10", line(ads, "DEBIT", "500000.25"), "500000.25")
	post("2026-02-20", withCostCenter(line(c.salaries, "DEBIT", "2000000"), c.bpo), "2000000")
	post("2026-03-01", line(interest, "CREDIT", "100000"), "100000")
	post("2026-03-05", line(bank, "DEBIT", "50000"), "50000")
	post("2026-03-10", line(oldRevenue, "CREDIT", "300000"), "300000")
	post("2026-03-31", line(tax, "DEBIT", "900000"), "900000")
	post("2026-04-02", line(c.revenue, "CREDIT", "777"), "777")
}

func TestTheProfitAndLossIsByFunctionWithAComparativeYear(t *testing.T) {
	b := newWorld(t, apptest.FromYear(2025))
	srv, admin := b.srv, b.admin
	postProfitAndLossBooks(t, b)

	report := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-01-01&date_to=2026-03-31&compare=true")

	want := []string{
		"REPORT_LINE · REVENUE · Pendapatan · 10000000 | 8000000",
		"  4101 Pendapatan Jasa · 10000000 | 8000000",
		"REPORT_LINE · COST_OF_REVENUE · Beban pokok pendapatan · 4000000 | 0",
		"  5101 Beban Pokok Jasa · 4000000 | 0",
		"SUBTOTAL · GROSS_PROFIT · Laba (Rugi) Bruto · 6000000 | 8000000",
		"REPORT_LINE · SELLING_EXPENSES · Beban penjualan · 500000.25 | 0",
		"  6301 Beban Iklan · 500000.25 | 0",
		"REPORT_LINE · GENERAL_AND_ADMINISTRATIVE_EXPENSES · Beban umum dan administrasi · 2000000 | 3000000",
		"  6101 Beban Gaji · 2000000 | 3000000",
		"SUBTOTAL · OPERATING_PROFIT · Laba (Rugi) Usaha · 3499999.75 | 5000000",
		"REPORT_LINE · OTHER_INCOME · Pendapatan lain-lain · 100000 | 0",
		"  4901 Pendapatan Bunga · 100000 | 0",
		"REPORT_LINE · FINANCE_COSTS · Beban keuangan · 50000 | 0",
		"  7101 Beban Bank · 50000 | 0",
		"UNMAPPED · UNMAPPED_REVENUE · Pendapatan belum dipetakan · 300000 | 0",
		"  4999 Pendapatan Lama · 300000 | 0",
		"SUBTOTAL · PROFIT_BEFORE_TAX · Laba (Rugi) Sebelum Pajak · 3849999.75 | 5000000",
		"REPORT_LINE · INCOME_TAX_EXPENSE · Beban pajak penghasilan · 900000 | 0",
		"  8101 Beban Pajak Penghasilan · 900000 | 0",
		"SUBTOTAL · NET_PROFIT · Laba (Rugi) Bersih · 2949999.75 | 5000000",
	}
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("report =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if report.Comparative == nil || *report.Comparative != (reportRange{"2025-01-01", "2025-03-31"}) {
		t.Errorf("comparative = %+v, want 2025-01-01..2025-03-31", report.Comparative)
	}
	if !report.HasUnmapped {
		t.Error("has_unmapped = false, want true: 4999 has no Report Line")
	}
}

func TestTheProfitAndLossOfOneCostCenterCountsOnlyItsLines(t *testing.T) {
	b := newWorld(t, apptest.FromYear(2025))
	srv, admin := b.srv, b.admin
	postProfitAndLossBooks(t, b)

	report := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-01-01&date_to=2026-03-31&cost_center_id="+b.bpo.ID)

	want := []string{
		"REPORT_LINE · REVENUE · Pendapatan · 6000000",
		"  4101 Pendapatan Jasa · 6000000",
		"REPORT_LINE · COST_OF_REVENUE · Beban pokok pendapatan · 2500000",
		"  5101 Beban Pokok Jasa · 2500000",
		"SUBTOTAL · GROSS_PROFIT · Laba (Rugi) Bruto · 3500000",
		"REPORT_LINE · GENERAL_AND_ADMINISTRATIVE_EXPENSES · Beban umum dan administrasi · 2000000",
		"  6101 Beban Gaji · 2000000",
		"SUBTOTAL · OPERATING_PROFIT · Laba (Rugi) Usaha · 1500000",
		"SUBTOTAL · PROFIT_BEFORE_TAX · Laba (Rugi) Sebelum Pajak · 1500000",
		"SUBTOTAL · NET_PROFIT · Laba (Rugi) Bersih · 1500000",
	}
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("report =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if report.CostCenter == nil || report.CostCenter.Code != "BPO" || report.Comparative != nil || report.HasUnmapped {
		t.Errorf("cost center %+v, comparative %+v, has_unmapped %v; want BPO, none, false",
			report.CostCenter, report.Comparative, report.HasUnmapped)
	}
}

func TestTheComparativeRangeIsOneYearEarlierWithLeapDaysClamped(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	admin := in.admin

	cases := []struct{ query, from, to string }{
		{"date_from=2024-02-29&date_to=2024-02-29", "2023-02-28", "2023-02-28"},
		{"date_from=2025-03-01&date_to=2028-02-29", "2024-03-01", "2027-02-28"},
		{"date_from=2026-12-31&date_to=2027-01-01", "2025-12-31", "2026-01-01"},
	}
	for _, c := range cases {
		report := mustProfitAndLoss(t, srv.URL, admin, c.query+"&compare=true")
		if report.Comparative == nil || *report.Comparative != (reportRange{c.from, c.to}) {
			t.Errorf("%s: comparative = %+v, want %s..%s", c.query, report.Comparative, c.from, c.to)
		}
		// Every subtotal is sent even when nothing moved.
		if got := len(report.Rows); got != 4 {
			t.Errorf("%s: %d rows, want the 4 subtotals only", c.query, got)
		}
	}
}

func TestTheProfitAndLossRejectsWhatItCannotReport(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "pembukuan@jsm.co.id", map[string][]string{"Pembukuan": {"journal_entry.read"}})
	grantUser(t, pool, "direktur@jsm.co.id", map[string][]string{"Direksi": {"financial_report.read"}})
	srv := in.srv
	admin := in.admin
	bookkeeper := loginAs(t, srv.URL, "pembukuan@jsm.co.id")
	director := loginAs(t, srv.URL, "direktur@jsm.co.id")

	if got := getReport(t, srv.URL, admin, "profit-and-loss?date_from=2026-03-31&date_to=2026-03-01").invalidFields(t); !slices.Equal(got, []string{"date_to"}) {
		t.Errorf("reversed range: invalid fields %v, want [date_to]", got)
	}
	unknown := "profit-and-loss?date_from=2026-01-01&date_to=2026-03-31&cost_center_id=0190f5b2-0000-7000-8000-000000000000"
	if got := getReport(t, srv.URL, admin, unknown).invalidFields(t); !slices.Equal(got, []string{"cost_center_id"}) {
		t.Errorf("unknown Cost Center: invalid fields %v, want [cost_center_id]", got)
	}
	// journal_entry.read opens the ledger, not the company's financial statements.
	if res := getReport(t, srv.URL, bookkeeper, "profit-and-loss?date_from=2026-01-01&date_to=2026-03-31"); res.status != http.StatusForbidden {
		t.Errorf("without financial_report.read: status %d, want 403", res.status)
	}
	// The Cost Centers to filter the report by come with the report's own Permission.
	if res := getReport(t, srv.URL, director, "general-ledger/options"); res.status != http.StatusOK {
		t.Errorf("filter options with financial_report.read: status %d, want 200", res.status)
	}
}

func TestAReportLineWhoseAccountsCancelOutIsNotReported(t *testing.T) {
	c := newWorld(t)
	srv := c.srv
	admin := c.admin
	returns := createAccount(t, srv.URL, admin, map[string]any{
		"code": "4102", "name": "Retur Pendapatan", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE",
	})
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-02-01", "Jasa lalu diretur",
		line(c.revenue, "CREDIT", "500000"), line(returns, "DEBIT", "500000"))))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, draft.ID, draft.Version)

	report := mustProfitAndLoss(t, srv.URL, admin, "date_from=2026-01-01&date_to=2026-03-31")

	want := []string{
		"SUBTOTAL · GROSS_PROFIT · Laba (Rugi) Bruto · 0",
		"SUBTOTAL · OPERATING_PROFIT · Laba (Rugi) Usaha · 0",
		"SUBTOTAL · PROFIT_BEFORE_TAX · Laba (Rugi) Sebelum Pajak · 0",
		"SUBTOTAL · NET_PROFIT · Laba (Rugi) Bersih · 0",
	}
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("report =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}
