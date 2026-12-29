package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

// agingBuckets are the five age groups of what is owed, by days past the due date, and their total.
type agingBuckets struct {
	Current    string `json:"current"`
	Days1To30  string `json:"days_1_30"`
	Days31To60 string `json:"days_31_60"`
	Days61To90 string `json:"days_61_90"`
	Over90     string `json:"over_90"`
	Total      string `json:"total"`
}

func (b agingBuckets) String() string {
	return strings.Join([]string{b.Current, b.Days1To30, b.Days31To60, b.Days61To90, b.Over90, b.Total}, "/")
}

type agingInvoice struct {
	Kind        string `json:"kind"`
	ID          string `json:"id"`
	Number      string `json:"number"`
	InvoiceDate string `json:"invoice_date"`
	DueDate     string `json:"due_date"`
	DaysOverdue int    `json:"days_overdue"`
	Outstanding string `json:"outstanding"`
	Bucket      string `json:"bucket"`
}

type agingCustomer struct {
	Customer ref            `json:"customer"`
	Invoices []agingInvoice `json:"invoices"`
	Buckets  agingBuckets   `json:"buckets"`
	// Credit is the Kredit Pelanggan the Customer holds, a deduction from what it owes.
	Credit  string `json:"credit"`
	Balance string `json:"balance"`
}

type receivablesAging struct {
	Currency  currency        `json:"currency"`
	AsOf      string          `json:"as_of"`
	Customers []agingCustomer `json:"customers"`
	Totals    struct {
		Buckets agingBuckets `json:"buckets"`
		Credit  string       `json:"credit"`
		Balance string       `json:"balance"`
	} `json:"totals"`
}

// summary renders the report as "CODE: number bucket days outstanding, ... | buckets | credit | balance" per Customer,
// then the totals, so it compares at once.
func (r receivablesAging) summary() string {
	var out strings.Builder
	for _, c := range r.Customers {
		out.WriteString(c.Customer.Code + ":")
		for _, i := range c.Invoices {
			out.WriteString(" " + i.Number + " " + i.Bucket + " " + strconv.Itoa(i.DaysOverdue) + "d " + i.Outstanding + ",")
		}
		out.WriteString(" | " + c.Buckets.String() + " | credit " + c.Credit + " | balance " + c.Balance + "\n")
	}
	out.WriteString("TOTAL " + r.Totals.Buckets.String() + " | credit " + r.Totals.Credit + " | balance " + r.Totals.Balance)
	return out.String()
}

func (w world) agingOn(t *testing.T, asOf string) receivablesAging {
	t.Helper()
	res := getReport(t, w.srv.URL, w.admin, "receivables-aging?"+url.Values{"as_of": {asOf}}.Encode())
	if res.status != http.StatusOK {
		t.Fatalf("receivables aging on %s: status %d body %s, want 200", asOf, res.status, res.body)
	}
	return decodeInto[receivablesAging](t, res)
}

// invoiceDueOn posts a plain invoice of amount of Customer SINAR that falls due on due: the Customer is on
// Net 30, which the invoice freezes, so it is dated 30 days before.
func (w world) invoiceDueOn(t *testing.T, due, amount string) submittedInvoice {
	t.Helper()
	return w.invoiceOfDueOn(t, w.sinar, due, amount)
}

func (w world) invoiceOfDueOn(t *testing.T, c customer, due, amount string) submittedInvoice {
	t.Helper()
	dueDate, err := time.Parse(time.DateOnly, due)
	if err != nil {
		t.Fatalf("due date %q: %v", due, err)
	}
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": c.ID, "invoice_date": dueDate.AddDate(0, 0, -30).Format(time.DateOnly), "due_date": due,
		"lines": []map[string]any{invoiceLine(w.jasa, "1", amount, nil)}, "ppn_collected_by_customer": false,
	}))
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestReceivablesAgingGroupsWhatIsOwedByDaysPastTheDueDateCustomerByCustomer(t *testing.T) {
	w := newWorld(t)
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("BAYU"))
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2026-07-15", "100", "0"))

	// As of 2026-06-30: the days past due are 0 (due that day), -30 (not yet due), 1, 30, 31, 60, 61, 90 and 91.
	invoices := map[string]submittedInvoice{}
	for due, amount := range map[string]string{
		"2026-06-30": "1000", "2026-07-30": "2000", "2026-06-29": "10000", "2026-05-31": "20000", "2026-05-30": "100000",
		"2026-05-01": "200000", "2026-04-30": "1000000", "2026-04-01": "2000000", "2026-03-31": "10000000",
	} {
		invoices[due] = w.invoiceDueOn(t, due, amount)
	}
	// Another Customer's invoice, 15 days past due.
	bayu := w.invoiceOfDueOn(t, other, "2026-06-15", "500")

	number := func(due string) string { return valueOf(invoices[due].Number) }
	want := "BAYU: " + valueOf(bayu.Number) + " DAYS_1_30 15d 500, | 0/500/0/0/0/500 | credit 0 | balance 500\n" +
		"SINAR:" +
		" " + number("2026-03-31") + " OVER_90 91d 10000000," +
		" " + number("2026-04-01") + " DAYS_61_90 90d 2000000," +
		" " + number("2026-04-30") + " DAYS_61_90 61d 1000000," +
		" " + number("2026-05-01") + " DAYS_31_60 60d 200000," +
		" " + number("2026-05-30") + " DAYS_31_60 31d 100000," +
		" " + number("2026-05-31") + " DAYS_1_30 30d 20000," +
		" " + number("2026-06-29") + " DAYS_1_30 1d 10000," +
		" " + number("2026-06-30") + " CURRENT 0d 1000," +
		" FP/2025/0117 CURRENT 0d 100," +
		" " + number("2026-07-30") + " CURRENT 0d 2000," +
		" | 3100/30000/300000/3000000/10000000/13333100 | credit 0 | balance 13333100\n" +
		"TOTAL 3100/30500/300000/3000000/10000000/13333600 | credit 0 | balance 13333600"
	report := w.agingOn(t, "2026-06-30")
	if got := report.summary(); got != want {
		t.Errorf("receivables aging on 2026-06-30 =\n%s\nwant\n%s", got, want)
	}
	if ledger := w.arTradeBalance(t, "2026-06-30"); !decimal.RequireFromString(report.Totals.Balance).Equal(ledger) {
		t.Errorf("total = %s, want the balance of AR_TRADE %s", report.Totals.Balance, ledger)
	}
	if report.Currency.Code != "IDR" || report.AsOf != "2026-06-30" {
		t.Errorf("currency %s as of %s, want IDR as of 2026-06-30", report.Currency.Code, report.AsOf)
	}
	if first := report.Customers[1].Invoices[8]; first.Kind != "OPENING_RECEIVABLE" || first.ID != old.Lines[0].ID || first.InvoiceDate != "2025-12-01" {
		t.Errorf("old invoice row = %+v, want the Opening Receivable line", first)
	}
}

// arTradeBalance is the balance of 1201 (AR_TRADE) in the General Ledger on date, debit positive, as the Trial Balance reads it.
func (w world) arTradeBalance(t *testing.T, date string) decimal.Decimal {
	t.Helper()
	balance := decimal.Zero
	for _, row := range mustTrialBalance(t, w.srv.URL, w.admin, "date_from=2026-01-01&date_to="+date).Rows {
		if row.Account.Code == w.receivables.Code {
			balance = decimal.RequireFromString(row.ClosingDebit).Sub(decimal.RequireFromString(row.ClosingCredit))
		}
	}
	return balance
}

// requireAgingEqualsLedger fails for each of days on which the total of the aging is not the balance of AR_TRADE.
func (w world) requireAgingEqualsLedger(t *testing.T, days ...string) {
	t.Helper()
	for _, day := range days {
		if report, ledger := w.agingOn(t, day), w.arTradeBalance(t, day); !decimal.RequireFromString(report.Totals.Balance).Equal(ledger) {
			t.Errorf("aging total on %s = %s, want the balance of AR_TRADE %s", day, report.Totals.Balance, ledger)
		}
	}
}

func TestReceivablesAgingIsTheLedgerOfEachDayWithItsTotalEqualToArTradeThroughPaymentsOverpaymentsAndVoids(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-1", "2025-12-01", "2025-12-31", "100000", "0"))
	i1 := w.invoiceDueOn(t, "2026-03-31", "1000000") // dated 2026-03-01
	// 1.700.000 received on 2026-04-15 settles I1 and the old invoice; the other 600.000 is Kredit Pelanggan.
	p1 := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-04-15", "1700000",
		invoiceAllocation(i1, "1000000"), paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "100000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, p1.ID, p1.Version)
	i3 := w.invoiceDueOn(t, "2026-05-20", "300000") // dated 2026-04-20
	// On 2026-05-10 the credit settles I3 without cash; voiding that receipt on 2026-05-25 gives I3 and the credit back.
	p2 := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-05-10", "0", withCredit(invoiceAllocation(i3, "0"), "300000"))))
	p2 = decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, p2.ID, p2.Version))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, p2.ID, p2.Version, "2026-05-25", "Salah alokasi")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, i3.ID, i3.Version, "2026-06-01", "Batal kirim")

	n1, n3 := valueOf(i1.Number), valueOf(i3.Number)
	for _, tc := range []struct{ asOf, want string }{
		// Only the old invoice: the first invoice is dated 2026-03-01.
		{"2026-02-28", "SINAR: FP-1 DAYS_31_60 59d 100000, | 0/0/100000/0/0/100000 | credit 0 | balance 100000\n" +
			"TOTAL 0/0/100000/0/0/100000 | credit 0 | balance 100000"},
		// The receipt of 2026-04-15 is not yet in the books: both invoices owe all they did.
		{"2026-04-14", "SINAR: FP-1 OVER_90 104d 100000, " + n1 + " DAYS_1_30 14d 1000000, | 0/1000000/0/0/100000/1100000 | credit 0 | balance 1100000\n" +
			"TOTAL 0/1000000/0/0/100000/1100000 | credit 0 | balance 1100000"},
		// Settled, the Customer holds only credit: a Customer with no invoice is still listed.
		{"2026-04-15", "SINAR: | 0/0/0/0/0/0 | credit 600000 | balance -600000\nTOTAL 0/0/0/0/0/0 | credit 600000 | balance -600000"},
		{"2026-04-20", "SINAR: " + n3 + " CURRENT 0d 300000, | 300000/0/0/0/0/300000 | credit 600000 | balance -300000\n" +
			"TOTAL 300000/0/0/0/0/300000 | credit 600000 | balance -300000"},
		// The credit paid I3 on 2026-05-10; the credit it drew stays as what is left of it.
		{"2026-05-10", "SINAR: | 0/0/0/0/0/0 | credit 300000 | balance -300000\nTOTAL 0/0/0/0/0/0 | credit 300000 | balance -300000"},
		// Voided on 2026-05-25, the receipt counted on the day before and not from then on.
		{"2026-05-24", "SINAR: | 0/0/0/0/0/0 | credit 300000 | balance -300000\nTOTAL 0/0/0/0/0/0 | credit 300000 | balance -300000"},
		{"2026-05-25", "SINAR: " + n3 + " DAYS_1_30 5d 300000, | 0/300000/0/0/0/300000 | credit 600000 | balance -300000\n" +
			"TOTAL 0/300000/0/0/0/300000 | credit 600000 | balance -300000"},
		// I3 voided on 2026-06-01 counted until the day before.
		{"2026-05-31", "SINAR: " + n3 + " DAYS_1_30 11d 300000, | 0/300000/0/0/0/300000 | credit 600000 | balance -300000\n" +
			"TOTAL 0/300000/0/0/0/300000 | credit 600000 | balance -300000"},
		{"2026-06-01", "SINAR: | 0/0/0/0/0/0 | credit 600000 | balance -600000\nTOTAL 0/0/0/0/0/0 | credit 600000 | balance -600000"},
	} {
		report := w.agingOn(t, tc.asOf)
		if got := report.summary(); got != tc.want {
			t.Errorf("receivables aging on %s =\n%s\nwant\n%s", tc.asOf, got, tc.want)
		}
		if ledger := w.arTradeBalance(t, tc.asOf); !decimal.RequireFromString(report.Totals.Balance).Equal(ledger) {
			t.Errorf("total on %s = %s, want the balance of AR_TRADE %s", tc.asOf, report.Totals.Balance, ledger)
		}
	}
}

func TestReceivablesAgingExportsToExcelWithOneRowPerOpenInvoiceAndALabelledCreditRow(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.postedOldInvoices(t, openingLine(w.sinar, "FP-1", "2025-12-01", "2026-07-15", "100000", "0"))
	paid := w.invoiceDueOn(t, "2026-03-01", "300000")
	late := w.invoiceDueOn(t, "2026-06-15", "500000")
	// 500.000 received for the 300.000 invoice leave 200.000 of Kredit Pelanggan.
	w.postedOverpayment(t, bank, "2026-04-01", paid, "500000", "300000")

	book := mustExport(t, w.srv.URL, w.admin, "receivables-aging/export?as_of=2026-06-30")

	book.checkPrintLayout(t, "landscape")
	if book.filename != "Umur-Piutang_2026-06-30.xlsx" {
		t.Errorf("filename = %q, want Umur-Piutang_2026-06-30.xlsx", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Umur Piutang",
		"Per 30 Juni 2026",
		"(Dinyatakan dalam Rupiah)",
	}, adminName)
	want := []string{
		"Pelanggan / Faktur | Tanggal Faktur | Jatuh Tempo | Hari Lewat | Belum Jatuh Tempo | 1-30 Hari | 31-60 Hari | 61-90 Hari | > 90 Hari | Jumlah",
		"SINAR PT Sinar Jaya",
		valueOf(late.Number) + " | 16-05-2026 | 15-06-2026 | 15 |  | 500,000.00 |  |  |  | 500,000.00",
		"FP-1 | 01-12-2025 | 15-07-2026 | 0 | 100,000.00 |  |  |  |  | 100,000.00",
		"Kredit Pelanggan |  |  |  |  |  |  |  |  | (200,000.00)",
		"Total SINAR |  |  |  | 100,000.00 | 500,000.00 | 0.00 | 0.00 | 0.00 | 400,000.00",
		"Kredit Pelanggan |  |  |  |  |  |  |  |  | (200,000.00)",
		"Total |  |  |  | 100,000.00 | 500,000.00 | 0.00 | 0.00 | 0.00 | 400,000.00",
	}
	if got := book.table(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	// A Customer's invoices and its Kredit Pelanggan row fold under its heading, as the description of the export says.
	for row, want := range map[int]uint8{9: 0, 10: 1, 11: 1, 12: 1, 13: 0} {
		if got, err := book.file.GetRowOutlineLevel(book.sheet, row); err != nil || got != want {
			t.Errorf("outline level of row %d = %d (%v), want %d", row, got, err, want)
		}
	}
	// The late invoice's amount in 1-30 Hari, written as the exact number.
	if got := book.number(t, "F10"); got != "500000" {
		t.Errorf("F10 = %q, want 500000", got)
	}
}

// reportAccess is a User of one Permission and the status a report answers them; a who without a cookie
// sends no session.
type reportAccess struct {
	who    string
	cookie *http.Cookie
	status int
}

// requireReportAccess fails for each of paths of the reports that answers a case otherwise than it says.
func requireReportAccess(t *testing.T, baseURL string, paths []string, cases []reportAccess) {
	t.Helper()
	for _, tc := range cases {
		for _, path := range paths {
			var res response
			if tc.cookie == nil {
				res = call(t, http.MethodGet, baseURL+"/api/v1/reports/"+path, nil)
			} else {
				res = getReport(t, baseURL, tc.cookie, path)
			}
			if res.status != tc.status {
				t.Errorf("%s with %s: status %d body %s, want %d", path, tc.who, res.status, res.body, tc.status)
			}
		}
	}
}

func TestReceivablesAgingIsOpenToThoseWhoReadFinancialReportsOrCustomerPaymentsAndNoOneElse(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"financial_report.read"}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Pembaca Penerimaan": {"customer_payment.read"}})
	grantUser(t, w.Pool, "auditor@jsm.co.id", map[string][]string{"Pembaca Jurnal": {"journal_entry.read"}})

	requireReportAccess(t, w.srv.URL, []string{"receivables-aging?as_of=2026-06-30", "receivables-aging/export?as_of=2026-06-30"}, []reportAccess{
		{"financial_report.read", loginAs(t, w.srv.URL, "akuntan@jsm.co.id"), http.StatusOK},
		{"customer_payment.read", loginAs(t, w.srv.URL, "kasir@jsm.co.id"), http.StatusOK},
		{"journal_entry.read alone", loginAs(t, w.srv.URL, "auditor@jsm.co.id"), http.StatusForbidden},
		{"no session", nil, http.StatusUnauthorized},
	})
}

func TestReceivablesAgingNeedsAnAsOfDate(t *testing.T) {
	w := newWorld(t)

	for _, path := range []string{"receivables-aging", "receivables-aging/export", "receivables-aging?as_of=besok"} {
		if res := getReport(t, w.srv.URL, w.admin, path); res.status != http.StatusBadRequest {
			t.Errorf("%s: status %d body %s, want 400", path, res.status, res.body)
		}
	}
}
