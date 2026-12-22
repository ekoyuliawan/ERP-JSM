package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

// rowsOf renders the rows of the Neraca whose code is one of codes, every row without codes, in report order,
// one line per row and the Accounts of each indented below it.
func (b balanceSheet) rowsOf(codes ...string) []string {
	var out []string
	for _, r := range b.Rows {
		if len(codes) > 0 && !slices.Contains(codes, r.Code) {
			continue
		}
		line := r.Kind + " · " + r.Code + " · " + r.Label
		if r.Amount != nil {
			line += " · " + amounts(*r.Amount, r.ComparativeAmount)
		}
		out = append(out, line)
		for _, a := range r.Accounts {
			out = append(out, "  "+a.Account.Code+" "+a.Account.Name+" · "+amounts(a.Amount, a.ComparativeAmount))
		}
	}
	return out
}

// total is the amount, and comparative amount, of the row with code, as "amount | comparative".
func (b balanceSheet) total(t *testing.T, code string) string {
	t.Helper()
	for _, r := range b.Rows {
		if r.Code == code && r.Amount != nil {
			return amounts(*r.Amount, r.ComparativeAmount)
		}
	}
	t.Fatalf("no row %s in the balance sheet", code)
	return ""
}

// requireBalanced fails unless Total Aset equals Total Liabilitas dan Ekuitas in every column.
func (b balanceSheet) requireBalanced(t *testing.T) {
	t.Helper()
	if assets, other := b.total(t, "TOTAL_ASSETS"), b.total(t, "TOTAL_LIABILITIES_AND_EQUITY"); assets != other {
		t.Errorf("Total Aset = %s, Total Liabilitas dan Ekuitas = %s, want them equal", assets, other)
	}
}

// creditOnlyBooks posts Customer SINAR's invoice of 300.000 on 2026-03-01, paid with 500.000 on 2026-04-01:
// 200.000 is Kredit Pelanggan and AR_TRADE stands at 200.000 on the Kredit side.
func (w world) creditOnlyBooks(t *testing.T) {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-01", "300000")
	w.postedOverpayment(t, bank, "2026-04-01", invoice, "500000", "300000")
}

func TestTheBalanceSheetPresentsKreditPelangganAsALiabilityAndPiutangUsahaWithoutIt(t *testing.T) {
	w := newWorld(t, apptest.FromYear(2025))
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	bayu := createCustomer(t, w.srv.URL, w.admin, customerBody("BAYU"))
	// 2025: BAYU owes 100.000; SINAR pays 400.000 for its 300.000 invoice and holds 100.000 of Kredit Pelanggan.
	// The ledger stands at 100.000 + 300.000 - 400.000 = 0 on 1201 although BAYU owes.
	w.invoiceOfDueOn(t, bayu, "2025-07-10", "100000")
	paid := w.invoiceDueOn(t, "2025-10-01", "300000")
	w.postedOverpayment(t, bank, "2025-10-05", paid, "400000", "300000")
	// 2026: an invoice of 40.000 settled by the credit alone leaves 60.000 of it.
	later := w.invoiceDueOn(t, "2026-03-03", "40000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-02-10", "0", withCredit(invoiceAllocation(later, "0"), "40000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)

	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31&compare=true")

	want := []string{
		"REPORT_LINE · TRADE_RECEIVABLES · Piutang usaha · 100000 | 100000",
		"  1201 Piutang Usaha · 100000 | 100000",
		"TOTAL · TOTAL_ASSETS · Total Aset · 500000 | 500000",
		"CUSTOMER_CREDIT · CUSTOMER_CREDIT · Kredit pelanggan · 60000 | 100000",
		"SUBTOTAL · TOTAL_CURRENT_LIABILITIES · Jumlah Liabilitas Jangka Pendek · 60000 | 100000",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 500000 | 500000",
	}
	got := report.rowsOf("TRADE_RECEIVABLES", "TOTAL_ASSETS", "CUSTOMER_CREDIT", "TOTAL_CURRENT_LIABILITIES", "TOTAL_LIABILITIES_AND_EQUITY")
	if !slices.Equal(got, want) {
		t.Errorf("balance sheet rows =\n%v\nwant\n%v", got, want)
	}
	// The credit sits in Liabilitas Jangka Pendek, after its Report Lines.
	codes := make([]string, 0, len(report.Rows))
	for _, r := range report.Rows {
		codes = append(codes, r.Code)
	}
	if credit, heading, subtotal := slices.Index(codes, "CUSTOMER_CREDIT"), slices.Index(codes, "CURRENT_LIABILITY"), slices.Index(codes, "TOTAL_CURRENT_LIABILITIES"); heading >= credit || credit >= subtotal {
		t.Errorf("rows %v: want Kredit pelanggan between the Liabilitas Jangka Pendek heading and its subtotal", codes)
	}
	report.requireBalanced(t)
}

func TestTheBalanceSheetOfACustomerHoldingOnlyKreditPelangganShowsNoPiutangUsaha(t *testing.T) {
	w := newWorld(t)
	w.creditOnlyBooks(t)

	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-04-30")

	want := []string{
		"TOTAL · TOTAL_ASSETS · Total Aset · 500000",
		"CUSTOMER_CREDIT · CUSTOMER_CREDIT · Kredit pelanggan · 200000",
		"TOTAL · TOTAL_LIABILITIES_AND_EQUITY · Total Liabilitas dan Ekuitas · 500000",
	}
	if got := report.rowsOf("TRADE_RECEIVABLES", "TOTAL_ASSETS", "CUSTOMER_CREDIT", "TOTAL_LIABILITIES_AND_EQUITY"); !slices.Equal(got, want) {
		t.Errorf("balance sheet rows =\n%v\nwant\n%v: no Piutang usaha row, as AR_TRADE shown is 0", got, want)
	}
	report.requireBalanced(t)
}

func TestTheBalanceSheetShowsNoKreditPelangganRowWhenNoCustomerHoldsAny(t *testing.T) {
	w := newWorld(t)
	w.postedPlainInvoice(t, "2026-03-01", "300000")

	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31")

	if got := report.rowsOf("CUSTOMER_CREDIT"); len(got) != 0 {
		t.Errorf("rows = %v, want no Kredit pelanggan row", got)
	}
	want := []string{"REPORT_LINE · TRADE_RECEIVABLES · Piutang usaha · 300000", "  1201 Piutang Usaha · 300000"}
	if got := report.rowsOf("TRADE_RECEIVABLES"); !slices.Equal(got, want) {
		t.Errorf("Piutang usaha = %v, want %v", got, want)
	}
	report.requireBalanced(t)
}

func TestTheBalanceSheetShowsReceivablesOfAnAccountWithoutAReportLineAmongTheUnmappedAssets(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	bayu := createCustomer(t, w.srv.URL, w.admin, customerBody("BAYU"))
	// BAYU owes 100.000 and SINAR holds 100.000 of credit: 1201 stands at 0 and sits on no Report Line.
	w.invoiceOfDueOn(t, bayu, "2026-04-10", "100000")
	invoice := w.invoiceDueOn(t, "2026-04-20", "300000")
	w.postedOverpayment(t, bank, "2026-04-25", invoice, "400000", "300000")
	if _, err := w.Pool.Exec(context.Background(), "UPDATE fin_accounts SET report_line = NULL WHERE id = $1", w.receivables.ID); err != nil {
		t.Fatalf("unmap 1201: %v", err)
	}

	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-04-30")

	want := []string{
		"UNMAPPED · UNMAPPED_ASSET · Aset belum dipetakan · 100000",
		"  1201 Piutang Usaha · 100000",
		"CUSTOMER_CREDIT · CUSTOMER_CREDIT · Kredit pelanggan · 100000",
	}
	if got := report.rowsOf("UNMAPPED_ASSET", "CUSTOMER_CREDIT"); !slices.Equal(got, want) {
		t.Errorf("balance sheet rows =\n%v\nwant\n%v", got, want)
	}
	if !report.HasUnmapped {
		t.Error("has_unmapped = false, want true: the receivables sit on no Report Line")
	}
	report.requireBalanced(t)
}

// mismatchProblem is the problem that answers a Neraca whose receivables per Customer are not AR_TRADE.
type mismatchProblem struct {
	Code     string `json:"code"`
	Detail   string `json:"detail"`
	Mismatch struct {
		AsOf        string `json:"as_of"`
		Receivables string `json:"receivables"`
		Ledger      string `json:"ledger"`
		Currency    struct {
			Code      string `json:"code"`
			MinorUnit int    `json:"minor_unit"`
		} `json:"currency"`
	} `json:"receivable_mismatch"`
}

// requireMismatch fails unless res refuses with RECEIVABLE_SUBLEDGER_MISMATCH, saying what differs on asOf.
func requireMismatch(t *testing.T, res response, asOf, receivables, ledger string) {
	t.Helper()
	if res.status != http.StatusConflict || res.problemCode(t) != "RECEIVABLE_SUBLEDGER_MISMATCH" {
		t.Fatalf("status %d body %s, want 409 RECEIVABLE_SUBLEDGER_MISMATCH", res.status, res.body)
	}
	got := decodeInto[mismatchProblem](t, res)
	detail := "piutang per Pelanggan " + receivables + " tidak sama dengan saldo Piutang Usaha " + ledger + " per " + asOf
	if got.Detail != detail {
		t.Errorf("detail = %q, want %q", got.Detail, detail)
	}
	m := got.Mismatch
	if m.AsOf != asOf || m.Receivables != receivables || m.Ledger != ledger || m.Currency.Code != "IDR" || m.Currency.MinorUnit != 2 {
		t.Errorf("receivable_mismatch = %+v, want %s: receivables %s, ledger %s in IDR of 2 decimals", m, asOf, receivables, ledger)
	}
}

// alterPayment changes a payment behind the books' back, so that its Customer's receivable no longer matches AR_TRADE.
func (w world) alterPayment(t *testing.T) {
	t.Helper()
	if _, err := w.Pool.Exec(context.Background(), "UPDATE sls_customer_payments SET cash_received = cash_received + 1"); err != nil {
		t.Fatalf("alter the payment: %v", err)
	}
}

func TestTheBalanceSheetIsRefusedWhenTheReceivablesOfCustomersAreNotTheBalanceOfArTrade(t *testing.T) {
	w := newWorld(t)
	w.creditOnlyBooks(t)
	w.alterPayment(t)

	res := getBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-04-30")

	requireMismatch(t, res, "2026-04-30", "-200001", "-200000")
}

func TestTheBalanceSheetIsRefusedWhenOnlyTheComparativeColumnDiffers(t *testing.T) {
	w := newWorld(t, apptest.FromYear(2025))
	invoice := w.postedPlainInvoice(t, "2026-01-10", "100000")
	// The invoice now claims a date before its Journal Entry: at the end of 2025 the Customer owes it, the
	// ledger does not have it yet. From 2026-01-10 the two agree again.
	if _, err := w.Pool.Exec(context.Background(), "UPDATE sls_sales_invoices SET invoice_date = '2025-12-20', due_date = '2025-12-20' WHERE id = $1", invoice.ID); err != nil {
		t.Fatalf("backdate the invoice: %v", err)
	}
	mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31")

	res := getBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31&compare=true")

	requireMismatch(t, res, "2025-12-31", "100000", "0")
}

func TestTheBalanceSheetExportIsRefusedWhenTheReceivablesOfCustomersAreNotTheBalanceOfArTrade(t *testing.T) {
	w := newWorld(t)
	w.creditOnlyBooks(t)
	w.alterPayment(t)

	res := getReport(t, w.srv.URL, w.admin, "balance-sheet/export?as_of=2026-04-30")

	requireMismatch(t, res, "2026-04-30", "-200001", "-200000")
}

func TestTheBalanceSheetExportCarriesKreditPelanggan(t *testing.T) {
	w := newWorld(t)
	w.creditOnlyBooks(t)

	book := mustExport(t, w.srv.URL, w.admin, "balance-sheet/export?as_of=2026-04-30")

	got := book.outline(t)
	for _, line := range []string{"Kredit pelanggan | 200,000.00", "Jumlah Liabilitas Jangka Pendek | 200,000.00", "Total Aset | 500,000.00"} {
		if !slices.Contains(got, line) {
			t.Errorf("table =\n%v\nwant the row %q", got, line)
		}
	}
}
