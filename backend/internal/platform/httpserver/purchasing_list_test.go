package httpserver_test

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

type purchasingPage struct {
	Items []struct {
		DraftCode   string  `json:"draft_code"`
		Number      *string `json:"number"`
		Outstanding *string `json:"outstanding"`
		DaysOverdue *int    `json:"days_overdue"`
	} `json:"items"`
	Total   int         `json:"total"`
	Summary listSummary `json:"summary"`
}

// codes renders a page as the code of every row, in its order.
func (p purchasingPage) codes() string {
	codes := make([]string, len(p.Items))
	for i, item := range p.Items {
		if item.Number != nil {
			codes[i] = *item.Number
		} else {
			codes[i] = item.DraftCode
		}
	}
	return strings.Join(codes, " ")
}

// summaryText is the queue counts of a page and what its POSTED documents add up to.
func (p purchasingPage) summaryText() (string, string) {
	q, s := p.Summary.Queues, p.Summary.Posted
	return strings.Join([]string{
			"all", strconv.Itoa(q.All), "open", strconv.Itoa(q.Open), "overdue", strconv.Itoa(q.Overdue),
			"submitted", strconv.Itoa(q.Submitted), "no_tax_invoice", strconv.Itoa(q.NoTaxInvoice),
		}, " "),
		strings.Join([]string{strconv.Itoa(s.Count), s.Total, s.Outstanding}, " ")
}

func (w world) listOf(t *testing.T, path documentClient, query string) purchasingPage {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+string(path)+query, nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("list %s%s: status %d, want 200; body %s", path, query, res.status, res.body)
	}
	page := decodeInto[purchasingPage](t, res)
	wantExport(t, w.srv.URL, w.admin, string(path), query, page.codes(), page.Summary)
	return page
}

func (w world) searchOf(t *testing.T, path documentClient, word, more string) string {
	t.Helper()
	return w.listOf(t, path, "?search="+url.QueryEscape(word)+more).codes()
}

// payingOn15April is a paying world read on 15 April 2026.
func payingOn15April(t *testing.T) paying {
	t.Helper()
	w := listWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-01-01", enough)
	return paying{world: w, v: w.pkpVendor(t), bank: bank}
}

func (w world) wantSorts(t *testing.T, path documentClient, sorts map[string][]string) {
	t.Helper()
	for sort, want := range sorts {
		if got := w.listOf(t, path, "?sort="+sort).codes(); got != strings.Join(want, " ") {
			t.Errorf("%s sort %q = %q, want %q", path, sort, got, strings.Join(want, " "))
		}
	}
}

func (w world) wantListRefusals(t *testing.T, path documentClient, queries ...string) {
	t.Helper()
	for _, query := range queries {
		if res := call(t, http.MethodGet, w.srv.URL+string(path)+query, nil, w.admin); res.status != http.StatusUnprocessableEntity {
			t.Errorf("list %s%s: status %d body %s, want 422", path, query, res.status, res.body)
		}
	}
}

func TestTheAPBillListIsSearchedByItsTextsAndItsExactTotalOverEveryDate(t *testing.T) {
	p := payingOn15April(t)
	budi := p.personVendor(t)

	posted := p.postedAPBill(t, p.taxedBill(p.v, "INV/Kopi-77"))
	p.recordedAPBillTaxInvoice(t, posted.ID, taxInvoiceNumber, "2026-03-10")
	p.createAPBill(t, apBillBody(budi, "B-2", "2026-03-20", "2026-03-20", apLine(p.salaries, "Jasa", "1", "500000", nil)))
	number := valueOf(posted.Number)

	for word, want := range map[string]string{
		number:                  number,
		strings.ToLower(number): number,
		"draft-0002":            "DRAFT-0002",
		"mt-01":                 number,
		"budi":                  "DRAFT-0002",
		"kopi-77":               number,
		taxInvoiceNumber[3:]:    number,
		"1.110.000":             number,
		"1110000,00":            number,
		"500.000":               "DRAFT-0002",
		"1.110.00":              "",
		"tidak ada":             "",
		"   ":                   "DRAFT-0002 " + number,
	} {
		if got := p.searchOf(t, apBills, word, ""); got != want {
			t.Errorf("search %q = %q, want %q", word, got, want)
		}
	}
	// While searching, no date range narrows the list; any other filter still does.
	if got := p.searchOf(t, apBills, "kopi", "&posting_date_from=2026-04-30&posting_date_to=2026-04-01&due_date_to=2026-01-01"); got != number {
		t.Errorf("search with dates = %q, want %q", got, number)
	}
	if got := p.searchOf(t, apBills, "kopi", "&status=DRAFT"); got != "" {
		t.Errorf("search among drafts = %q, want none", got)
	}
}

func TestTheAPBillListIsSortedEitherWayWithEqualsNewestFirstAndNoSisaLast(t *testing.T) {
	p := payingOn15April(t)
	andi := createVendor(t, p.srv.URL, p.admin, map[string]any{"code": "ANDI", "name": "andi", "vendor_type": "INDIVIDUAL"})
	draftOf := func(v vendor, number, date, due, amount string) {
		body := apBillBody(v, number, date, date, apLine(p.salaries, "Jasa", "1", amount, nil))
		body["due_date"] = due
		p.createAPBill(t, body)
	}
	// DRAFT-0001 and DRAFT-0002 are alike in every way but their age.
	draftOf(p.v, "A-1", "2026-03-01", "2026-04-30", "300")
	draftOf(p.v, "A-2", "2026-03-01", "2026-04-30", "300")
	draftOf(andi, "A-3", "2026-03-03", "2026-04-10", "100")
	big := p.bill(t, p.v, "A-4", "2026-03-02", "2026-04-01", "900") // Sisa 100
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-20", vendorAllocation(big.ID, "800")))
	small := p.bill(t, p.v, "A-5", "2026-03-04", "2026-04-03", "200") // Sisa 200
	a, b := valueOf(big.Number), valueOf(small.Number)
	const one, two, three = "DRAFT-0001", "DRAFT-0002", "DRAFT-0003"

	p.wantSorts(t, apBills, map[string][]string{
		"":             {b, three, a, two, one},
		"date":         {two, one, a, three, b},
		"code":         {one, two, three, a, b},
		"-code":        {b, a, three, two, one},
		"vendor":       {three, b, a, two, one},
		"-vendor":      {b, a, two, one, three},
		"due_date":     {a, b, three, two, one},
		"-due_date":    {two, one, three, b, a},
		"total":        {three, b, two, one, a},
		"-total":       {a, two, one, b, three},
		"outstanding":  {a, b, three, two, one},
		"-outstanding": {b, a, three, two, one},
	})
	p.wantListRefusals(t, apBills, "?sort=customer", "?queue=LATE")
}

// The Sisa of the Tagihan and Uang Muka lists together is what Umur Utang says Vendors are owed today.
func TestThePurchasingListsCountTheirQueuesAndAddUpToUmurUtang(t *testing.T) {
	p := payingOn15April(t)

	late := p.bill(t, p.v, "I-1", "2026-03-15", "2026-04-14", "1000")  // overdue by a day
	today := p.bill(t, p.v, "I-2", "2026-03-16", "2026-04-15", "2000") // due today, partly paid
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-20", vendorAllocation(today.ID, "500")))
	paid := p.bill(t, p.v, "I-3", "2026-03-01", "2026-03-31", "4000") // long due, nothing left
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-20", vendorAllocation(paid.ID, "4000")))
	reopened := p.bill(t, p.v, "I-4", "2026-04-01", "2026-05-01", "8000") // its payment is voided
	voided := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-02", vendorAllocation(reopened.ID, "8000")))
	vendorPayments.mustVoid(t, p.srv.URL, p.admin, voided.ID, voided.Version, "2026-04-03", "Salah faktur")
	gone := p.bill(t, p.v, "I-5", "2026-03-03", "2026-04-02", "16000")
	apBills.mustVoid(t, p.srv.URL, p.admin, gone.ID, gone.Version, "2026-03-04", "Salah")
	taxed := p.postedAPBill(t, p.taxedBill(p.v, "I-6")) // 1110000, waits for its Faktur Pajak
	waiting := p.createAPBill(t, apBillBody(p.v, "I-7", "2026-04-03", "2026-04-03", apLine(p.salaries, "Jasa", "1", "64000", nil)))
	apBills.mustTransition(t, p.srv.URL, p.admin, "submit", waiting.ID, waiting.Version)
	p.createAPBill(t, apBillBody(p.v, "I-8", "2026-04-04", "2026-04-04", apLine(p.salaries, "Jasa", "1", "128000", nil)))
	deposit := p.postedVendorDeposit(t, depositBody(p.v, "DP-1", "2026-03-05", "5000", nil))

	queues := "all 8 open 4 overdue 1 submitted 1 no_tax_invoice 1"
	for queue, want := range map[string]struct {
		total  int
		posted string
	}{
		"":               {8, "5 1125000 1100500"},
		"OPEN":           {4, "4 1121000 1100500"},
		"OVERDUE":        {1, "1 1000 1000"},
		"SUBMITTED":      {1, "0 0 0"},
		"NO_TAX_INVOICE": {1, "1 1110000 1090000"},
	} {
		query := "?page_size=1"
		if queue != "" {
			query += "&queue=" + queue
		}
		page := p.listOf(t, apBills, query)
		counts, posted := page.summaryText()
		if counts != queues || page.Total != want.total || posted != want.posted {
			t.Errorf("queue %q: %s, total %d, posted %s; want %s, total %d, posted %s",
				queue, counts, page.Total, posted, queues, want.total, want.posted)
		}
	}
	overdue := p.listOf(t, apBills, "?queue=OVERDUE")
	if got := overdue.codes(); got != valueOf(late.Number) {
		t.Errorf("overdue = %q, want %q", got, valueOf(late.Number))
	} else if days := overdue.Items[0].DaysOverdue; days == nil || *days != 1 {
		t.Errorf("days overdue = %v, want 1", days)
	}
	if got := p.listOf(t, apBills, "?queue=NO_TAX_INVOICE").codes(); got != valueOf(taxed.Number) {
		t.Errorf("without a Faktur Pajak = %q, want %q", got, valueOf(taxed.Number))
	}

	// Uang Muka Vendor counts its own documents alone.
	deposits := p.listOf(t, vendorDeposits, "?search=mt-01")
	counts, posted := deposits.summaryText()
	if want := "all 1 open 1 overdue 0 submitted 0 no_tax_invoice 0"; counts != want || posted != "1 5000 5000" || deposits.codes() != valueOf(deposit.Number) {
		t.Errorf("deposits: %s, posted %s, rows %s", counts, posted, deposits.codes())
	}

	bills := decimal.RequireFromString(p.listOf(t, apBills, "").Summary.Posted.Outstanding)
	owed := bills.Add(decimal.RequireFromString(p.listOf(t, vendorDeposits, "").Summary.Posted.Outstanding))
	if got := decimal.RequireFromString(p.payablesAgingOn(t, "2026-04-15").Totals.Total); !got.Equal(owed) {
		t.Errorf("Umur Utang = %s, want the Sisa of both lists %s", got, owed)
	}

	// The counts follow the dates.
	counts, _ = p.listOf(t, apBills, "?posting_date_from=2026-04-01&queue=OVERDUE").summaryText()
	if want := "all 3 open 1 overdue 0 submitted 1 no_tax_invoice 0"; counts != want {
		t.Errorf("counts from April = %s, want %s", counts, want)
	}
}

func TestTheVendorPaymentListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	p := payingOn15April(t)
	budi := p.personVendor(t)
	bill := p.postedAPBill(t, p.taxedBill(p.v, "INV-AB/9"))
	p.recordedAPBillTaxInvoice(t, bill.ID, taxInvoiceNumber, "2026-03-10")
	old := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-7", "2025-12-01", "2026-07-15", "100000"))
	other := p.bill(t, budi, "Z-1", "2026-03-01", "2026-04-01", "9000")

	body := vendorPaymentBody(p.v, p.bank, "2026-03-20", vendorAllocation(bill.ID, "300000"), oldBillAllocation(old.Lines[0].ID, "20000"))
	body["reference"] = "TRF-Senin"
	first := p.postedPayment(t, body) // cash 320000
	second := p.createPayment(t, vendorPaymentBody(budi, p.bank, "2026-03-25", vendorAllocation(other.ID, "9000")))
	vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", second.ID, second.Version)
	number := valueOf(first.Number)
	waiting := second.DraftCode

	for word, want := range map[string]string{
		number:               number,
		"budi":               waiting,
		"mt-01":              number,
		"trf-senin":          number,
		"inv-ab/9":           number,
		"lama-7":             number,
		taxInvoiceNumber[3:]: number,
		"320.000":            number,
		"9000":               waiting,
		"300.000":            "",
	} {
		if got := p.searchOf(t, vendorPayments, word, ""); got != want {
			t.Errorf("search %q = %q, want %q", word, got, want)
		}
	}
	if got := p.searchOf(t, vendorPayments, "trf", "&date_from=2026-04-01"); got != number {
		t.Errorf("search with a date = %q, want %q", got, number)
	}
	p.wantSorts(t, vendorPayments, map[string][]string{
		"":       {waiting, number},
		"date":   {number, waiting},
		"vendor": {waiting, number},
		"total":  {waiting, number},
		"-total": {number, waiting},
		"-code":  {number, waiting},
	})
	page := p.listOf(t, vendorPayments, "?page_size=1")
	counts, posted := page.summaryText()
	if want := "all 2 open 0 overdue 0 submitted 1 no_tax_invoice 0"; counts != want || posted != "1 320000 0" || page.Total != 2 {
		t.Errorf("summary = %s, posted %s, total %d", counts, posted, page.Total)
	}
	queued := p.listOf(t, vendorPayments, "?queue=SUBMITTED")
	if _, posted := queued.summaryText(); queued.codes() != waiting || queued.Total != 1 || posted != "0 0 0" {
		t.Errorf("Menunggu Posting = %q of %d, posted %s", queued.codes(), queued.Total, posted)
	}
	p.wantListRefusals(t, vendorPayments, "?queue=OPEN", "?sort=due_date", "?sort=outstanding")
}

func TestTheOpeningPayableListIsSearchedSortedQueuedAndAddedUp(t *testing.T) {
	p := payingOn15April(t)
	budi := p.personVendor(t)
	first := p.postedOpeningPayable(t, "2026-01-01",
		oldBillLine(p.v, "LAMA-1", "2025-12-01", "2026-01-15", "100000"),
		oldBillLine(budi, "LAMA-2", "2025-12-02", "2026-01-16", "5000"))
	second := p.createOpeningPayable(t, "2026-01-02", oldBillLine(p.v, "BARU-3", "2025-12-03", "2026-01-17", "700"))
	number := valueOf(first.Number)
	draft := second.DraftCode

	for word, want := range map[string]string{
		number:    number,
		"budi":    number,
		"mt-01":   draft + " " + number,
		"lama-2":  number,
		"baru":    draft,
		"105.000": number,
		"700":     draft,
		"100.000": "",
	} {
		if got := p.searchOf(t, openingPayables, word, ""); got != want {
			t.Errorf("search %q = %q, want %q", word, got, want)
		}
	}
	p.wantSorts(t, openingPayables, map[string][]string{
		"":       {draft, number},
		"date":   {number, draft},
		"total":  {draft, number},
		"-total": {number, draft},
		"code":   {draft, number},
		"-code":  {number, draft},
	})
	counts, posted := p.listOf(t, openingPayables, "").summaryText()
	if want := "all 2 open 0 overdue 0 submitted 0 no_tax_invoice 0"; counts != want || posted != "1 105000 0" {
		t.Errorf("summary = %s, posted %s", counts, posted)
	}
	p.wantListRefusals(t, openingPayables, "?queue=NO_TAX_INVOICE", "?sort=vendor")
}

func TestSearchingThePurchasingListsNeedsTheirReadPermission(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Gudang Uji": {"vendor.read"}})
	other := loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	for _, path := range []documentClient{apBills, vendorDeposits, vendorPayments, openingPayables} {
		res := call(t, http.MethodGet, w.srv.URL+string(path)+"?search=a&queue=SUBMITTED&sort=-total", nil, other)
		if res.status != http.StatusForbidden {
			t.Errorf("list %s without its permission: status %d, want 403", path, res.status)
		}
	}
}
