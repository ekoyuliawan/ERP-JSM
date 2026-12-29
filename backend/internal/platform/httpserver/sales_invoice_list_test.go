package httpserver_test

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type listSummary struct {
	Queues struct {
		All          int `json:"all"`
		Open         int `json:"open"`
		Overdue      int `json:"overdue"`
		Submitted    int `json:"submitted"`
		NoTaxInvoice int `json:"no_tax_invoice"`
	} `json:"queues"`
	Posted struct {
		Count       int    `json:"count"`
		Total       string `json:"total"`
		Outstanding string `json:"outstanding"`
	} `json:"posted"`
}

// listWorld is a world read on 15 April 2026.
func listWorld(t *testing.T) world {
	t.Helper()
	return newWorld(t, apptest.WithClock(func() time.Time { return time.Date(2026, 4, 15, 2, 0, 0, 0, time.UTC) }))
}

// codesOf renders a page as the code of every row, in its order.
func codesOf(page salesInvoicePage) string {
	codes := make([]string, len(page.Items))
	for i, item := range page.Items {
		if item.Number != nil {
			codes[i] = *item.Number
		} else {
			codes[i] = item.DraftCode
		}
	}
	return strings.Join(codes, " ")
}

// draftInvoice saves a draft of customerID of one line of amount without PPN.
func (w world) draftInvoice(t *testing.T, customerID, date, due, amount string) salesInvoice {
	t.Helper()
	body := w.invoiceBody(date, due, invoiceLine(w.jasa, "1", amount, nil))
	body["customer_id"] = customerID
	return decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
}

func TestTheInvoiceListIsSearchedByItsTextsAndItsExactTotalOverEveryDate(t *testing.T) {
	w := listWorld(t)
	odd := customerBody("BUDI")
	odd["name"], odd["npwp"], odd["nitku"] = "CV 100%_Budi", nil, nil
	budi := createCustomer(t, w.srv.URL, w.admin, odd).ID

	body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "120000000", &w.ppn))
	body["customer_reference"] = "PO-Kopi/77"
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
	posted := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	w.withTaxInvoice(t, posted) // Total 133200000
	w.draftInvoice(t, budi, "2026-03-20", "2026-04-19", "500000")
	number := valueOf(posted.Number)

	search := func(word, more string) string {
		t.Helper()
		return codesOf(listSalesInvoices(t, w.srv.URL, w.admin, "?search="+url.QueryEscape(word)+more))
	}
	for word, want := range map[string]string{
		number:                          number,
		strings.ToLower(number[:6]):     number,
		"draft-0002":                    "DRAFT-0002",
		"sinar":                         number,
		"budi":                          "DRAFT-0002",
		"BUD":                           "DRAFT-0002",
		"po-kopi/77":                    number,
		taxInvoiceNumber[3:]:            number,
		"133.200.000":                   number,
		"133200000":                     number,
		"133.200.000,00":                number,
		"  500.000 ":                    "DRAFT-0002",
		"133.200.00":                    "",
		"%":                             "DRAFT-0002",
		"0%_B":                          "DRAFT-0002",
		"_":                             "DRAFT-0002",
		`\`:                             "",
		"99999999999999999999999999999": "",
		"tidak ada":                     "",
		"   ":                           "DRAFT-0002 " + number,
	} {
		if got := search(word, ""); got != want {
			t.Errorf("search %q = %q, want %q", word, got, want)
		}
	}

	// While searching, no date range narrows the list, not even one that ends before it starts.
	for _, dates := range []string{
		"&invoice_date_from=2026-04-01&due_date_to=2026-04-02",
		"&invoice_date_from=2026-04-30&invoice_date_to=2026-04-01",
	} {
		if got := search("sinar", dates); got != number {
			t.Errorf("search with %s = %q, want %q", dates, got, number)
		}
	}
	// Any other filter still does.
	if got := search("sinar", "&status=DRAFT"); got != "" {
		t.Errorf("search among drafts = %q, want none", got)
	}
}

func TestTheInvoiceListIsSortedEitherWayWithEqualsNewestFirstAndNoSisaLast(t *testing.T) {
	w := listWorld(t)
	other := customerBody("ANDI")
	other["name"], other["npwp"], other["nitku"] = "cv andi", nil, nil
	andi := createCustomer(t, w.srv.URL, w.admin, other).ID
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))

	// DRAFT-0001 and DRAFT-0002 are alike in every way but their age.
	w.draftInvoice(t, w.sinar.ID, "2026-03-01", "2026-04-30", "300")
	w.draftInvoice(t, w.sinar.ID, "2026-03-01", "2026-04-30", "300")
	w.draftInvoice(t, andi, "2026-03-03", "2026-04-10", "100")
	big := w.postedPlainInvoice(t, "2026-03-02", "900") // Sisa 100
	w.postedReceipt(t, bank, "2026-03-20", "800", invoiceAllocation(big, "800"))
	small := w.postedPlainInvoice(t, "2026-03-04", "200") // Sisa 200
	a, b := valueOf(big.Number), valueOf(small.Number)
	const one, two, three = "DRAFT-0001", "DRAFT-0002", "DRAFT-0003"

	for sort, want := range map[string][]string{
		"":             {b, three, a, two, one},
		"-date":        {b, three, a, two, one},
		"date":         {two, one, a, three, b},
		"code":         {one, two, three, a, b},
		"-code":        {b, a, three, two, one},
		"customer":     {three, b, a, two, one},
		"-customer":    {b, a, two, one, three},
		"due_date":     {a, b, three, two, one}, // the posted ones are due 30 days on: 1 and 3 April
		"-due_date":    {two, one, three, b, a},
		"total":        {three, b, two, one, a},
		"-total":       {a, two, one, b, three},
		"outstanding":  {a, b, three, two, one},
		"-outstanding": {b, a, three, two, one},
	} {
		got := codesOf(listSalesInvoices(t, w.srv.URL, w.admin, "?sort="+sort))
		if got != strings.Join(want, " ") {
			t.Errorf("sort %q = %q, want %q", sort, got, strings.Join(want, " "))
		}
	}
	for _, query := range []string{"?sort=notes", "?sort=--total", "?queue=LATE"} {
		if res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices"+query, nil, w.admin); res.status != http.StatusUnprocessableEntity {
			t.Errorf("list%s: status %d body %s, want 422", query, res.status, res.body)
		}
	}
}

func TestTheInvoiceListCountsItsQueuesAndAddsUpItsPostedOnEveryPage(t *testing.T) {
	w := listWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))

	// Read on 15 April: due 14 April is overdue, due that day is not.
	late := w.postedPlainInvoice(t, "2026-03-15", "1000")  // due 14 April, Sisa 1000
	today := w.postedPlainInvoice(t, "2026-03-16", "2000") // due 15 April, partly paid, Sisa 1500
	w.postedReceipt(t, bank, "2026-03-20", "500", invoiceAllocation(today, "500"))
	paid := w.postedPlainInvoice(t, "2026-03-01", "4000") // long due, but nothing is left of it
	w.postedReceipt(t, bank, "2026-03-20", "4000", invoiceAllocation(paid, "4000"))
	credited := w.postedPlainInvoice(t, "2026-03-02", "8000") // a Nota Kredit leaves 5000
	w.postedCreditNote(t, credited, "2026-03-20", "3000")
	unpaid := w.postedPlainInvoice(t, "2026-04-01", "16000") // its receipt is voided
	receipt := w.postedReceipt(t, bank, "2026-04-02", "16000", invoiceAllocation(unpaid, "16000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, "2026-04-03", "Salah faktur")
	gone := w.postedPlainInvoice(t, "2026-03-03", "32000")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, gone.ID, gone.Version, "2026-03-04", "Salah")
	taxed := w.postedInvoice(t, "2026-04-02", invoiceLine(w.jasa, "1", "10000000", &w.ppn)) // waits for its Faktur Pajak
	waiting := w.draftInvoice(t, w.sinar.ID, "2026-04-03", "2026-05-03", "64000")
	salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", waiting.ID, waiting.Version)
	w.draftInvoice(t, w.sinar.ID, "2026-04-04", "2026-05-04", "128000")

	queues := "all 9 open 5 overdue 2 submitted 1 no_tax_invoice 1"
	summaryOf := func(page salesInvoicePage) (string, string) {
		s := page.Summary
		return strings.Join([]string{
				"all", strconv.Itoa(s.Queues.All), "open", strconv.Itoa(s.Queues.Open), "overdue", strconv.Itoa(s.Queues.Overdue),
				"submitted", strconv.Itoa(s.Queues.Submitted), "no_tax_invoice", strconv.Itoa(s.Queues.NoTaxInvoice),
			}, " "),
			strings.Join([]string{strconv.Itoa(s.Posted.Count), s.Posted.Total, s.Posted.Outstanding}, " ")
	}
	for queue, want := range map[string]struct {
		total  int
		posted string
	}{
		"":               {9, "6 11131000 11123500"},
		"OPEN":           {5, "5 11127000 11123500"},
		"OVERDUE":        {2, "2 9000 6000"},
		"SUBMITTED":      {1, "0 0 0"},
		"NO_TAX_INVOICE": {1, "1 11100000 11100000"},
	} {
		query := "?page_size=1"
		if queue != "" {
			query += "&queue=" + queue
		}
		page := listSalesInvoices(t, w.srv.URL, w.admin, query)
		counts, posted := summaryOf(page)
		if counts != queues || page.Total != want.total || posted != want.posted {
			t.Errorf("queue %q: %s, total %d, posted %s; want %s, total %d, posted %s",
				queue, counts, page.Total, posted, queues, want.total, want.posted)
		}
	}
	overdue := listSalesInvoices(t, w.srv.URL, w.admin, "?queue=OVERDUE")
	if got, want := codesOf(overdue), valueOf(late.Number)+" "+valueOf(credited.Number); got != want {
		t.Errorf("overdue = %q, want %q", got, want)
	} else if days := overdue.Items[0].DaysOverdue; days == nil || *days != 1 {
		t.Errorf("days overdue = %v, want 1", days)
	}
	if got := codesOf(listSalesInvoices(t, w.srv.URL, w.admin, "?queue=NO_TAX_INVOICE")); got != valueOf(taxed.Number) {
		t.Errorf("without a Faktur Pajak = %q, want %q", got, valueOf(taxed.Number))
	}

	// The summary is the sum of every page of the posted documents.
	sum, left := decimal.Zero, decimal.Zero
	every := listSalesInvoices(t, w.srv.URL, w.admin, "?status=POSTED")
	for _, item := range every.Items {
		sum = sum.Add(decimal.RequireFromString(item.Total))
		left = left.Add(decimal.RequireFromString(valueOf(item.Outstanding)))
	}
	if every.Summary.Posted.Total != sum.String() || every.Summary.Posted.Outstanding != left.String() {
		t.Errorf("posted = %+v, want total %s outstanding %s", every.Summary.Posted, sum, left)
	}
	// And that Sisa is what Umur Piutang says Customers owe today.
	if got := w.agingOn(t, "2026-04-15").Totals.Balance; got != left.String() {
		t.Errorf("Umur Piutang = %s, want the Sisa of the list %s", got, left)
	}

	// The counts follow the dates and the search.
	counts, _ := summaryOf(listSalesInvoices(t, w.srv.URL, w.admin, "?invoice_date_from=2026-04-01&queue=OVERDUE"))
	if want := "all 4 open 2 overdue 0 submitted 1 no_tax_invoice 1"; counts != want {
		t.Errorf("counts from April = %s, want %s", counts, want)
	}
	counts, posted := summaryOf(listSalesInvoices(t, w.srv.URL, w.admin, "?search=1.000"))
	if want := "all 1 open 1 overdue 1 submitted 0 no_tax_invoice 0"; counts != want || posted != "1 1000 1000" {
		t.Errorf("counts of a search = %s, posted %s; want %s, 1 1000 1000", counts, posted, want)
	}
}

func TestTheCustomerDepositListIsSearchedAndSummedAsTheInvoiceListIs(t *testing.T) {
	w := listWorld(t)
	posted := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "5000000", nil))
	w.createCustomerDeposit(t, w.customerDepositBody("2026-03-11", "700000", nil))
	w.postedPlainInvoice(t, "2026-03-12", "900000")

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/customer-deposits?search=sinar&queue=OVERDUE&sort=-total", nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("status %d body %s", res.status, res.body)
	}
	page := decodeInto[salesInvoicePage](t, res)
	if got := codesOf(page); got != valueOf(posted.Number) {
		t.Errorf("overdue deposits = %q, want %q", got, valueOf(posted.Number))
	}
	q, p := page.Summary.Queues, page.Summary.Posted
	if q.All != 2 || q.Open != 1 || q.Overdue != 1 || p.Count != 1 || p.Total != "5000000" || p.Outstanding != "5000000" {
		t.Errorf("summary = %+v, want the deposits alone", page.Summary)
	}
}
