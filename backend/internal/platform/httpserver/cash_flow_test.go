package httpserver_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type cashFlowRow struct {
	Kind              string                 `json:"kind"`
	Code              string                 `json:"code"`
	Label             string                 `json:"label"`
	Amount            *string                `json:"amount"`
	ComparativeAmount *string                `json:"comparative_amount"`
	Accounts          []profitAndLossAccount `json:"accounts"`
}

type cashFlow struct {
	DateFrom    string        `json:"date_from"`
	DateTo      string        `json:"date_to"`
	Comparative *reportRange  `json:"comparative"`
	HasUnmapped bool          `json:"has_unmapped"`
	Rows        []cashFlowRow `json:"rows"`
}

// lines renders the report one line per row, a heading without figures, and the Accounts of a
// row indented below it.
func (f cashFlow) lines() []string {
	var out []string
	for _, r := range f.Rows {
		fields := []string{r.Kind, r.Code, r.Label}
		if r.Amount != nil {
			fields = append(fields, amounts(*r.Amount, r.ComparativeAmount))
		}
		out = append(out, strings.Join(fields, " · "))
		for _, a := range r.Accounts {
			out = append(out, "  "+a.Account.Code+" "+a.Account.Name+" · "+amounts(a.Amount, a.ComparativeAmount))
		}
	}
	return out
}

// figure is the amount of the row code, or its comparative one; zero when there is no such row.
func (f cashFlow) figure(t *testing.T, code string, comparative bool) decimal.Decimal {
	t.Helper()
	for _, r := range f.Rows {
		if r.Code != code {
			continue
		}
		amount := r.Amount
		if comparative {
			amount = r.ComparativeAmount
		}
		return decimal.RequireFromString(*amount)
	}
	return decimal.Zero
}

// mustCashFlow reads the Laporan Arus Kas and holds it to what every one of them must say: its
// Saldo akhir kas is the Neraca's Kas dan setara kas on the last date, its rows add up to the
// change in cash, and that change added to the opening balance is the closing one.
func mustCashFlow(t *testing.T, baseURL string, cookie *http.Cookie, query string) cashFlow {
	t.Helper()
	res := getReport(t, baseURL, cookie, "cash-flow?"+query)
	if res.status != http.StatusOK {
		t.Fatalf("cash flow %s: status %d body %s, want 200", query, res.status, res.body)
	}
	report := decodeInto[cashFlow](t, res)
	columns := []struct {
		comparative bool
		asOf        string
	}{{false, report.DateTo}}
	if report.Comparative != nil {
		columns = append(columns, struct {
			comparative bool
			asOf        string
		}{true, report.Comparative.DateTo})
	}
	for _, c := range columns {
		neraca := decimal.Zero
		for _, r := range mustBalanceSheet(t, baseURL, cookie, "as_of="+c.asOf).Rows {
			if r.Code == "CASH_AND_CASH_EQUIVALENTS" {
				neraca = decimal.RequireFromString(*r.Amount)
			}
		}
		closing := report.figure(t, "CLOSING_CASH", c.comparative)
		if !closing.Equal(neraca) {
			t.Errorf("Saldo akhir kas on %s = %s, want the Neraca's Kas dan setara kas %s", c.asOf, closing, neraca)
		}
		sum := decimal.Zero
		for _, code := range []string{"NET_OPERATING", "NET_INVESTING", "NET_FINANCING", "UNMAPPED", "OPENING_BALANCE"} {
			sum = sum.Add(report.figure(t, code, c.comparative))
		}
		change := report.figure(t, "NET_CHANGE", c.comparative)
		if !sum.Equal(change) {
			t.Errorf("rows on %s add to %s, want the change in cash %s", c.asOf, sum, change)
		}
		if opening := report.figure(t, "OPENING_CASH", c.comparative); !opening.Add(change).Equal(closing) {
			t.Errorf("on %s opening %s plus change %s is not closing %s", c.asOf, opening, change, closing)
		}
	}
	return report
}

func checkCashFlowLines(t *testing.T, report cashFlow, want []string) {
	t.Helper()
	if got := report.lines(); !slices.Equal(got, want) {
		t.Errorf("Laporan Arus Kas =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// cashFlowBooks is a world with two funded Cash Accounts and the Accounts a cycle of cash needs.
type cashFlowBooks struct {
	world
	bank, mandiri                      cashAccount
	equipment, capital, loan, interest account
	fee                                account
}

func newCashFlowBooks(t *testing.T, opts ...apptest.Option) cashFlowBooks {
	t.Helper()
	w := newWorld(t, opts...)
	baseURL, cookie := w.srv.URL, w.admin
	leaf := func(code, name, accountType, line string) account {
		return createAccount(t, baseURL, cookie, map[string]any{"code": code, "name": name, "account_type": accountType, "is_postable": true, "report_line": line})
	}
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	return cashFlowBooks{
		world:     w,
		bank:      createCashAccount(t, w.served, bca("BCA", w.cash)),
		mandiri:   createCashAccount(t, w.served, bca("MDR", mandiriAsset)),
		equipment: leaf("1501", "Peralatan", "ASSET", "PROPERTY_AND_EQUIPMENT"),
		loan:      leaf("2501", "Pinjaman Bank", "LIABILITY", "LONG_TERM_LOANS"),
		capital:   leaf("3101", "Modal Disetor", "EQUITY", "SHARE_CAPITAL"),
		interest:  leaf("7101", "Beban Bunga", "EXPENSE", "FINANCE_COSTS"),
		fee:       leaf("6102", "Beban Administrasi Bank", "EXPENSE", "GENERAL_AND_ADMINISTRATIVE_EXPENSES"),
	}
}

// journal posts a Manual Journal of lines on date.
func (b cashFlowBooks) journal(t *testing.T, date string, lines ...map[string]any) manualJournal {
	t.Helper()
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, b.srv.URL, b.admin, journalBody(date, "Transaksi "+date, lines...)))
	return decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, b.srv.URL, b.admin, draft.ID, draft.Version))
}

// cash posts a Kas Masuk or Kas Keluar through bank on date, its lines each an Account and amount.
func (b cashFlowBooks) cash(t *testing.T, k cashKind, date string, lines ...map[string]any) {
	t.Helper()
	draft := decodeInto[cashMovement](t, k.client.mustCreate(t, b.srv.URL, b.admin, k.body(b.bank, date, "PT Pihak Lain", lines...)))
	k.client.mustSubmitAndPost(t, b.srv.URL, b.admin, draft.ID, draft.Version)
}

func (b cashFlowBooks) transfer(t *testing.T, body map[string]any) {
	t.Helper()
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, b.srv.URL, b.admin, body))
	cashTransfers.mustSubmitAndPost(t, b.srv.URL, b.admin, draft.ID, draft.Version)
}

// A cycle from go-live: the opening balance, a receipt of which the Customer withheld PPh 23, a
// payment to a Vendor, expenses, equipment, capital, a loan and two transfers, one with a fee.
// Every figure is worked out by hand.
func TestTheCashFlowStatementFollowsOneCycleByTheDirectMethod(t *testing.T) {
	b := newCashFlowBooks(t)
	srv, admin := b.srv, b.admin
	b.journal(t, "2026-01-02", line(b.world.cash, "DEBIT", "100000000"), line(b.openingEquity, "CREDIT", "100000000"))
	markWithholder(t, b.world, true)
	invoice := b.postedPlainInvoice(t, "2026-02-02", "10000000")
	b.postedReceipt(t, b.bank, "2026-02-10", "9800000", withPPh23(invoiceAllocation(invoice, "9800000"), "200000"))
	payer := paying{world: b.world, v: b.pkpVendor(t), bank: b.bank}
	bill := payer.bill(t, payer.v, "INV-1", "2026-02-12", "2026-03-12", "3000000")
	payer.postedPayment(t, vendorPaymentBody(payer.v, b.bank, "2026-02-20", vendorAllocation(bill.ID, "3000000")))
	b.cash(t, kasKeluar, "2026-03-05",
		kasKeluar.line(b.salaries, "1000000", "Gaji"), kasKeluar.line(b.interest, "250000", "Bunga pinjaman"))
	b.cash(t, kasKeluar, "2026-03-06", kasKeluar.line(b.equipment, "5000000", "Laptop"))
	b.cash(t, kasMasuk, "2026-03-07", kasMasuk.line(b.capital, "50000000", "Setoran modal"))
	b.cash(t, kasMasuk, "2026-03-08", kasMasuk.line(b.loan, "30000000", "Pencairan pinjaman"))
	b.transfer(t, withFee(transferBody(b.bank, b.mandiri, "2026-03-09", "20000000"), b.fee, "6500", "SOURCE"))
	b.transfer(t, transferBody(b.mandiri, b.bank, "2026-03-10", "5000000"))

	report := mustCashFlow(t, srv.URL, admin, "date_from=2026-01-01&date_to=2026-03-31")

	checkCashFlowLines(t, report, []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"LINE · FROM_CUSTOMERS · Penerimaan dari pelanggan · 9800000",
		"  1201 Piutang Usaha · 10000000",
		"  1301 PPh 23 Dibayar Dimuka · -200000",
		"LINE · TO_VENDORS · Pembayaran kepada vendor · -3000000",
		"  2001 Utang Usaha · -3000000",
		"LINE · OPERATING_EXPENSES · Pembayaran beban usaha dan karyawan · -1006500",
		"  6101 Beban Gaji · -1000000",
		"  6102 Beban Administrasi Bank · -6500",
		"LINE · INTEREST · Pembayaran bunga · -250000",
		"  7101 Beban Bunga · -250000",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · 5543500",
		"HEADING · INVESTING · Arus Kas dari Aktivitas Investasi",
		"LINE · FIXED_ASSETS · Aset tetap dan aset lain · -5000000",
		"  1501 Peralatan · -5000000",
		"SUBTOTAL · NET_INVESTING · Kas bersih dari aktivitas investasi · -5000000",
		"HEADING · FINANCING · Arus Kas dari Aktivitas Pendanaan",
		"LINE · LOANS · Pinjaman · 30000000",
		"  2501 Pinjaman Bank · 30000000",
		"LINE · CAPITAL · Setoran modal · 50000000",
		"  3101 Modal Disetor · 50000000",
		"SUBTOTAL · NET_FINANCING · Kas bersih dari aktivitas pendanaan · 80000000",
		"LINE · OPENING_BALANCE · Saldo awal (mulai memakai aplikasi) · 100000000",
		"  3901 Ekuitas Saldo Awal Go-Live · 100000000",
		"SUBTOTAL · NET_CHANGE · Kenaikan (penurunan) kas · 180543500",
		"SUBTOTAL · OPENING_CASH · Saldo awal kas · 0",
		"TOTAL · CLOSING_CASH · Saldo akhir kas · 180543500",
	})
	if report.HasUnmapped || report.Comparative != nil {
		t.Errorf("has_unmapped %v comparative %v, want neither", report.HasUnmapped, report.Comparative)
	}

	// The next range opens where this one closed.
	april := mustCashFlow(t, srv.URL, admin, "date_from=2026-04-01&date_to=2026-04-30")
	checkCashFlowLines(t, april, []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · 0",
		"HEADING · INVESTING · Arus Kas dari Aktivitas Investasi",
		"SUBTOTAL · NET_INVESTING · Kas bersih dari aktivitas investasi · 0",
		"HEADING · FINANCING · Arus Kas dari Aktivitas Pendanaan",
		"SUBTOTAL · NET_FINANCING · Kas bersih dari aktivitas pendanaan · 0",
		"SUBTOTAL · NET_CHANGE · Kenaikan (penurunan) kas · 0",
		"SUBTOTAL · OPENING_CASH · Saldo awal kas · 180543500",
		"TOTAL · CLOSING_CASH · Saldo akhir kas · 180543500",
	})
}

// A Void shows on its own date, on the line of the document it reverses.
func TestTheCashFlowStatementShowsAVoidInTheMonthOfItsReversal(t *testing.T) {
	b := newCashFlowBooks(t)
	srv, admin := b.srv, b.admin
	invoice := b.postedPlainInvoice(t, "2026-02-02", "4000000")
	receipt := b.postedReceipt(t, b.bank, "2026-02-10", "4000000", invoiceAllocation(invoice, "4000000"))
	customerPayments.mustVoid(t, srv.URL, admin, receipt.ID, receipt.Version, "2026-03-05", "Salah terima")

	february := mustCashFlow(t, srv.URL, admin, "date_from=2026-02-01&date_to=2026-02-28")
	march := mustCashFlow(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-03-31")

	for _, c := range []struct {
		name                       string
		report                     cashFlow
		received, opening, closing string
	}{
		{"February", february, "4000000", "0", "4000000"},
		{"March", march, "-4000000", "4000000", "0"},
	} {
		got := []string{
			c.report.figure(t, "FROM_CUSTOMERS", false).String(),
			c.report.figure(t, "OPENING_CASH", false).String(),
			c.report.figure(t, "CLOSING_CASH", false).String(),
		}
		if want := []string{c.received, c.opening, c.closing}; !slices.Equal(got, want) {
			t.Errorf("%s received, opening, closing = %v, want %v", c.name, got, want)
		}
	}
}

// A Pengembalian Dana Pelanggan is money back to a Customer, so it lessens what they paid in.
func TestTheCashFlowStatementCountsACustomerRefundAgainstWhatCustomersPaid(t *testing.T) {
	b := newCashFlowBooks(t)
	invoice := b.postedPlainInvoice(t, "2026-02-02", "4000000")
	b.postedReceipt(t, b.bank, "2026-02-10", "5000000", invoiceAllocation(invoice, "4000000"))
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, b.srv.URL, b.admin, refundBody(b.sinar, b.bank, "2026-02-20", "1000000")))
	customerRefunds.mustSubmitAndPost(t, b.srv.URL, b.admin, draft.ID, draft.Version)

	report := mustCashFlow(t, b.srv.URL, b.admin, "date_from=2026-02-01&date_to=2026-02-28")

	want := []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"LINE · FROM_CUSTOMERS · Penerimaan dari pelanggan · 4000000",
		"  1201 Piutang Usaha · 4000000",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · 4000000",
	}
	if got := report.lines()[:len(want)]; !slices.Equal(got, want) {
		t.Errorf("operating =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// One journal may pay for things of two activities: each counterpart line goes its own way. An
// Account without a Report Line is shown apart, and says so.
func TestTheCashFlowStatementSplitsOneJournalAndShowsAccountsWithoutAReportLineApart(t *testing.T) {
	b := newCashFlowBooks(t)
	unmapped := createAccount(t, b.srv.URL, b.admin, map[string]any{
		"code": "1999", "name": "Aset Lama", "account_type": "ASSET", "is_postable": true, "report_line": "OTHER_CURRENT_ASSETS",
	})
	if _, err := b.Pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", unmapped.ID); err != nil {
		t.Fatalf("unmap 1999: %v", err)
	}
	b.journal(t, "2026-01-02", line(b.world.cash, "DEBIT", "10000000"), line(b.capital, "CREDIT", "10000000"))
	b.journal(t, "2026-03-05",
		line(b.equipment, "DEBIT", "2000000"), withCostCenter(line(b.rent, "DEBIT", "1000000"), b.bpo),
		line(unmapped, "DEBIT", "500000.25"), line(b.world.cash, "CREDIT", "3500000.25"))

	report := mustCashFlow(t, b.srv.URL, b.admin, "date_from=2026-03-01&date_to=2026-03-31")

	checkCashFlowLines(t, report, []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"LINE · OPERATING_EXPENSES · Pembayaran beban usaha dan karyawan · -1000000",
		"  6201 Beban Sewa · -1000000",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · -1000000",
		"HEADING · INVESTING · Arus Kas dari Aktivitas Investasi",
		"LINE · FIXED_ASSETS · Aset tetap dan aset lain · -2000000",
		"  1501 Peralatan · -2000000",
		"SUBTOTAL · NET_INVESTING · Kas bersih dari aktivitas investasi · -2000000",
		"HEADING · FINANCING · Arus Kas dari Aktivitas Pendanaan",
		"SUBTOTAL · NET_FINANCING · Kas bersih dari aktivitas pendanaan · 0",
		"UNMAPPED · UNMAPPED · Belum dipetakan · -500000.25",
		"  1999 Aset Lama · -500000.25",
		"SUBTOTAL · NET_CHANGE · Kenaikan (penurunan) kas · -3500000.25",
		"SUBTOTAL · OPENING_CASH · Saldo awal kas · 10000000",
		"TOTAL · CLOSING_CASH · Saldo akhir kas · 6499999.75",
	})
	if !report.HasUnmapped {
		t.Error("has_unmapped = false, want true")
	}
}

func TestTheCashFlowStatementComparesTheSameRangeAYearEarlier(t *testing.T) {
	b := newCashFlowBooks(t, apptest.FromYear(2025))
	b.journal(t, "2025-01-02", line(b.world.cash, "DEBIT", "10000000"), line(b.capital, "CREDIT", "10000000"))
	b.journal(t, "2025-03-10", line(b.world.cash, "DEBIT", "2000000"), line(b.revenue, "CREDIT", "2000000"))
	b.journal(t, "2026-03-10", line(b.equipment, "DEBIT", "1000000"), line(b.world.cash, "CREDIT", "1000000"))

	report := mustCashFlow(t, b.srv.URL, b.admin, "date_from=2026-03-01&date_to=2026-03-31&compare=true")

	if c := report.Comparative; c == nil || c.DateFrom != "2025-03-01" || c.DateTo != "2025-03-31" {
		t.Fatalf("comparative = %+v, want March 2025", report.Comparative)
	}
	checkCashFlowLines(t, report, []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"LINE · FROM_CUSTOMERS · Penerimaan dari pelanggan · 0 | 2000000",
		"  4101 Pendapatan Jasa · 0 | 2000000",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · 0 | 2000000",
		"HEADING · INVESTING · Arus Kas dari Aktivitas Investasi",
		"LINE · FIXED_ASSETS · Aset tetap dan aset lain · -1000000 | 0",
		"  1501 Peralatan · -1000000 | 0",
		"SUBTOTAL · NET_INVESTING · Kas bersih dari aktivitas investasi · -1000000 | 0",
		"HEADING · FINANCING · Arus Kas dari Aktivitas Pendanaan",
		"SUBTOTAL · NET_FINANCING · Kas bersih dari aktivitas pendanaan · 0 | 0",
		"SUBTOTAL · NET_CHANGE · Kenaikan (penurunan) kas · -1000000 | 2000000",
		"SUBTOTAL · OPENING_CASH · Saldo awal kas · 12000000 | 10000000",
		"TOTAL · CLOSING_CASH · Saldo akhir kas · 11000000 | 12000000",
	})
}

// The catalog and the statement cannot drift apart: an Account on any Report Line but cash, moved
// against cash, shows on exactly one line, never Belum dipetakan.
func TestEveryReportLineHasExactlyOneCashFlowLine(t *testing.T) {
	b := newCashFlowBooks(t)
	want := map[string]string{
		"TRADE_RECEIVABLES": "FROM_CUSTOMERS", "REVENUE": "FROM_CUSTOMERS", "UNEARNED_REVENUE": "FROM_CUSTOMERS",
		"TRADE_PAYABLES": "TO_VENDORS", "COST_OF_REVENUE": "TO_VENDORS", "INVENTORIES": "TO_VENDORS",
		"EMPLOYEE_BENEFIT_LIABILITIES": "OPERATING_EXPENSES", "SELLING_EXPENSES": "OPERATING_EXPENSES",
		"GENERAL_AND_ADMINISTRATIVE_EXPENSES": "OPERATING_EXPENSES", "ACCRUED_EXPENSES": "OPERATING_EXPENSES", "PREPAID_EXPENSES": "OPERATING_EXPENSES",
		"TAXES_PAYABLE": "TAXES", "PREPAID_TAXES": "TAXES", "INCOME_TAX_EXPENSE": "TAXES", "DEFERRED_TAX_ASSETS": "TAXES", "DEFERRED_TAX_LIABILITIES": "TAXES",
		"FINANCE_COSTS": "INTEREST",
		"OTHER_INCOME":  "OTHER_OPERATING", "OTHER_EXPENSES": "OTHER_OPERATING", "OTHER_RECEIVABLES": "OTHER_OPERATING",
		"OTHER_CURRENT_ASSETS": "OTHER_OPERATING", "OTHER_PAYABLES": "OTHER_OPERATING", "OTHER_CURRENT_LIABILITIES": "OTHER_OPERATING",
		"PROPERTY_AND_EQUIPMENT": "FIXED_ASSETS", "INTANGIBLE_ASSETS": "FIXED_ASSETS", "INVESTMENT_PROPERTY": "FIXED_ASSETS",
		"LONG_TERM_INVESTMENTS": "LONG_TERM_INVESTMENTS", "OTHER_NON_CURRENT_ASSETS": "LONG_TERM_INVESTMENTS",
		"SHORT_TERM_LOANS": "LOANS", "LONG_TERM_LOANS": "LOANS", "OTHER_NON_CURRENT_LIABILITIES": "LOANS",
		"SHARE_CAPITAL": "CAPITAL", "ADDITIONAL_PAID_IN_CAPITAL": "CAPITAL", "OTHER_EQUITY": "CAPITAL",
		"RETAINED_EARNINGS": "DIVIDENDS",
	}
	lines := listReportLines(t, b.srv.URL, b.admin)
	codeOf := map[string]string{}
	var journal []map[string]any
	n := 0
	for i, l := range lines {
		if l.Code == "CASH_AND_CASH_EQUIVALENTS" {
			continue
		}
		code := fmt.Sprintf("8%03d", i)
		a := createAccount(t, b.srv.URL, b.admin, map[string]any{"code": code, "name": l.Label, "account_type": l.AccountType, "is_postable": true, "report_line": l.Code})
		codeOf[code] = l.Code
		journal = append(journal, line(a, "CREDIT", "1"))
		n++
	}
	if len(want) != n {
		t.Fatalf("the catalog has %d Report Lines besides cash, the statement places %d", n, len(want))
	}
	b.journal(t, "2026-03-05", append(journal, line(b.world.cash, "DEBIT", strconv.Itoa(n)))...)

	report := mustCashFlow(t, b.srv.URL, b.admin, "date_from=2026-03-01&date_to=2026-03-31")

	got := map[string][]string{}
	for _, row := range report.Rows {
		for _, a := range row.Accounts {
			got[codeOf[a.Account.Code]] = append(got[codeOf[a.Account.Code]], row.Code)
		}
	}
	for reportLine, row := range want {
		if !slices.Equal(got[reportLine], []string{row}) {
			t.Errorf("Report Line %s shows on %v, want only %s", reportLine, got[reportLine], row)
		}
	}
}

func TestTheCashFlowStatementNeedsItsPermissionAndAValidRange(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "staf@jsm.co.id", map[string][]string{"Tanpa Laporan": {"journal_entry.read"}})
	staff := loginAs(t, w.srv.URL, "staf@jsm.co.id")
	for _, path := range []string{"cash-flow", "cash-flow/export"} {
		res := getReport(t, w.srv.URL, staff, path+"?date_from=2026-01-01&date_to=2026-01-31")
		if res.status != http.StatusForbidden {
			t.Errorf("%s without financial_report.read: status %d, want 403", path, res.status)
		}
		res = getReport(t, w.srv.URL, w.admin, path+"?date_from=2026-02-01&date_to=2026-01-31")
		if res.status != http.StatusUnprocessableEntity {
			t.Errorf("%s with a range ending before it starts: status %d body %s, want 422", path, res.status, res.body)
		}
	}
}

func TestTheCashFlowExportCarriesTheScreensFigures(t *testing.T) {
	b := newCashFlowBooks(t)
	srv, admin := b.srv, b.admin
	b.journal(t, "2026-01-02", line(b.world.cash, "DEBIT", "10000000"), line(b.openingEquity, "CREDIT", "10000000"))
	b.cash(t, kasKeluar, "2026-02-05", kasKeluar.line(b.salaries, "1500000.5", "Gaji"))
	b.cash(t, kasMasuk, "2026-02-07", kasMasuk.line(b.capital, "5000000", "Setoran modal"))

	book := mustExport(t, srv.URL, admin, "cash-flow/export?date_from=2026-02-01&date_to=2026-02-28")

	book.checkPrintLayout(t, "portrait")
	if book.filename != "Laporan-Arus-Kas_2026-02-01_2026-02-28.xlsx" {
		t.Errorf("filename = %q", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur", "NPWP 0123456789012345", "Laporan Arus Kas", "1 Februari 2026 s.d. 28 Februari 2026", "(Dinyatakan dalam Rupiah)",
	}, adminName)
	want := []string{
		"Pos / Akun | 1 Februari 2026 s.d. 28 Februari 2026",
		"Arus Kas dari Aktivitas Operasi",
		"Pembayaran beban usaha dan karyawan | (1,500,000.50)",
		"  6101 Beban Gaji | (1,500,000.50)",
		"Kas bersih dari aktivitas operasi | (1,500,000.50)",
		"Arus Kas dari Aktivitas Investasi",
		"Kas bersih dari aktivitas investasi | 0.00",
		"Arus Kas dari Aktivitas Pendanaan",
		"Setoran modal | 5,000,000.00",
		"  3101 Modal Disetor | 5,000,000.00",
		"Kas bersih dari aktivitas pendanaan | 5,000,000.00",
		"Kenaikan (penurunan) kas | 3,499,999.50",
		"Saldo awal kas | 10,000,000.00",
		"Saldo akhir kas | 13,499,999.50",
	}
	if got := book.outline(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// The opening balances of a whole chart may be keyed as one Jurnal Umum. Its equipment and loan
// were there before the books began: none of it was bought or borrowed for cash.
func TestTheCashFlowStatementCountsAJurnalUmumOfOpeningBalancesAsOpeningBalanceOnly(t *testing.T) {
	b := newCashFlowBooks(t)
	b.journal(t, "2026-01-02",
		line(b.world.cash, "DEBIT", "1000000"), line(b.equipment, "DEBIT", "5000000"),
		line(b.loan, "CREDIT", "2000000"), line(b.openingEquity, "CREDIT", "4000000"))

	report := mustCashFlow(t, b.srv.URL, b.admin, "date_from=2026-01-01&date_to=2026-01-31")

	checkCashFlowLines(t, report, []string{
		"HEADING · OPERATING · Arus Kas dari Aktivitas Operasi",
		"SUBTOTAL · NET_OPERATING · Kas bersih dari aktivitas operasi · 0",
		"HEADING · INVESTING · Arus Kas dari Aktivitas Investasi",
		"SUBTOTAL · NET_INVESTING · Kas bersih dari aktivitas investasi · 0",
		"HEADING · FINANCING · Arus Kas dari Aktivitas Pendanaan",
		"SUBTOTAL · NET_FINANCING · Kas bersih dari aktivitas pendanaan · 0",
		"LINE · OPENING_BALANCE · Saldo awal (mulai memakai aplikasi) · 1000000",
		"  1501 Peralatan · -5000000",
		"  2501 Pinjaman Bank · 2000000",
		"  3901 Ekuitas Saldo Awal Go-Live · 4000000",
		"SUBTOTAL · NET_CHANGE · Kenaikan (penurunan) kas · 1000000",
		"SUBTOTAL · OPENING_CASH · Saldo awal kas · 0",
		"TOTAL · CLOSING_CASH · Saldo akhir kas · 1000000",
	})
}
