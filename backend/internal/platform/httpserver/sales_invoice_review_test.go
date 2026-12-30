package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

// The last price a Customer was billed at, and the notes for whoever posts a Faktur Penjualan (#533,
// ADR 0019).

type lastPrice struct {
	ItemID        string `json:"item_id"`
	Unit          string `json:"unit"`
	UnitPrice     string `json:"unit_price"`
	InvoiceID     string `json:"invoice_id"`
	InvoiceNumber string `json:"invoice_number"`
	InvoiceDate   string `json:"invoice_date"`
}

type reviewedInvoice struct {
	ID          string `json:"id"`
	Code        string `json:"code"`
	InvoiceDate string `json:"invoice_date"`
}

type invoiceReview struct {
	PeriodOpen           bool `json:"period_open"`
	CustomerNPWPRecorded bool `json:"customer_npwp_recorded"`
	POMissingUsual       bool `json:"po_missing_usual"`
	PriceDifferences     []struct {
		LineNo    int             `json:"line_no"`
		ItemName  string          `json:"item_name"`
		UnitPrice string          `json:"unit_price"`
		LastPrice string          `json:"last_price"`
		Percent   *string         `json:"percent"`
		Invoice   reviewedInvoice `json:"invoice"`
	} `json:"price_differences"`
	POUsed                []reviewedInvoice `json:"po_used"`
	Duplicates            []reviewedInvoice `json:"duplicates"`
	DepositTaxDifferences []struct {
		CustomerDepositID string `json:"customer_deposit_id"`
		Number            string `json:"number"`
		TaxCode           string `json:"tax_code"`
		LineTaxCode       string `json:"line_tax_code"`
		LineNos           []int  `json:"line_nos"`
	} `json:"deposit_tax_differences"`
}

func (w world) lastPrices(t *testing.T, cookie *http.Cookie, customerID string) response {
	t.Helper()
	return call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/last-prices?customer_id="+customerID, nil, cookie)
}

// lastPriceSummary renders "unit price invoice; ..." of the Customer's last prices.
func (w world) lastPriceSummary(t *testing.T, customerID string) string {
	t.Helper()
	res := w.lastPrices(t, w.admin, customerID)
	if res.status != http.StatusOK {
		t.Fatalf("last prices: status %d body %s", res.status, res.body)
	}
	var page struct {
		Items []lastPrice `json:"items"`
	}
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatalf("decode %s: %v", res.body, err)
	}
	out := ""
	for _, p := range page.Items {
		out += fmt.Sprintf("%s %s %s %s; ", p.Unit, p.UnitPrice, p.InvoiceNumber, p.InvoiceDate)
	}
	return out
}

func (w world) review(t *testing.T, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/"+id+"/review", nil, cookie)
}

func (w world) reviewOf(t *testing.T, id string) invoiceReview {
	t.Helper()
	res := w.review(t, w.admin, id)
	if res.status != http.StatusOK {
		t.Fatalf("review: status %d body %s", res.status, res.body)
	}
	return decodeInto[invoiceReview](t, res)
}

// billing is an invoice of one JASA line at price, with a No. PO and for the Customer given.
type billing struct {
	date, price, reference, customerID string
}

func (w world) draftBilling(t *testing.T, b billing) salesInvoice {
	t.Helper()
	body := w.invoiceBody(b.date, "2026-12-31", invoiceLine(w.jasa, "1", b.price, nil))
	if b.reference != "" {
		body["customer_reference"] = b.reference
	}
	if b.customerID != "" {
		body["customer_id"] = b.customerID
	}
	return decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) submittedBilling(t *testing.T, b billing) submittedInvoice {
	t.Helper()
	draft := w.draftBilling(t, b)
	return decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
}

func (w world) postedBilling(t *testing.T, b billing) submittedInvoice {
	t.Helper()
	draft := w.draftBilling(t, b)
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestTheLastPriceIsThatOfTheLatestPostedInvoiceOfTheCustomerItemAndUnit(t *testing.T) {
	w := newWorld(t)
	if got := w.lastPriceSummary(t, w.sinar.ID); got != "" {
		t.Fatalf("before any invoice = %q, want none", got)
	}
	w.postedBilling(t, billing{date: "2026-03-10", price: "100"})
	later := w.postedBilling(t, billing{date: "2026-03-20", price: "120"})
	if got, want := w.lastPriceSummary(t, w.sinar.ID), "Orang 120 "+valueOf(later.Number)+" 2026-03-20; "; got != want {
		t.Errorf("latest date = %q, want %q", got, want)
	}
	// Posted after it, on the same date, is the later one; an earlier date posted last is not.
	sameDay := w.postedBilling(t, billing{date: "2026-03-20", price: "130"})
	w.postedBilling(t, billing{date: "2026-03-15", price: "140"})
	// Neither a Draf, a Diajukan one, nor another Customer's counts.
	w.draftBilling(t, billing{date: "2026-03-25", price: "150"})
	w.submittedBilling(t, billing{date: "2026-03-26", price: "160"})
	other := createCustomer(t, w.srv.URL, w.admin, otherCustomerBody("BUDI")).ID
	w.postedBilling(t, billing{date: "2026-03-27", price: "170", customerID: other})
	if got, want := w.lastPriceSummary(t, w.sinar.ID), "Orang 130 "+valueOf(sameDay.Number)+" 2026-03-20; "; got != want {
		t.Errorf("same date = %q, want %q", got, want)
	}
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, sameDay.ID, sameDay.Version, "2026-03-28", "Salah harga")
	if got, want := w.lastPriceSummary(t, w.sinar.ID), "Orang 120 "+valueOf(later.Number)+" 2026-03-20; "; got != want {
		t.Errorf("after a void = %q, want %q", got, want)
	}

	// A new unit of the Item has its own last price beside the old one's.
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/items/"+w.jasa.ID, map[string]any{
		"name": w.jasa.Name, "unit": "Jam", "revenue_account_id": w.revenue.ID,
		"default_tax_code_id": w.ppn.ID, "is_active": true, "version": w.jasa.Version,
	})
	hourly := w.postedBilling(t, billing{date: "2026-03-29", price: "25"})
	want := "Jam 25 " + valueOf(hourly.Number) + " 2026-03-29; Orang 120 " + valueOf(later.Number) + " 2026-03-20; "
	if got := w.lastPriceSummary(t, w.sinar.ID); got != want {
		t.Errorf("after a change of unit = %q, want %q", got, want)
	}
}

func TestOnlyReadersOfSalesInvoicesSeeLastPricesAndReviews(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "penulis@jsm.co.id", map[string][]string{"Penulis": {"sales_invoice.create", "sales_invoice.submit"}})
	writer := loginAs(t, w.srv.URL, "penulis@jsm.co.id")
	submitted := w.submittedBilling(t, billing{date: "2026-03-10", price: "100"})
	for name, res := range map[string]response{
		"last prices": w.lastPrices(t, writer, w.sinar.ID),
		"review":      w.review(t, writer, submitted.ID),
	} {
		if res.status != http.StatusForbidden {
			t.Errorf("%s: status %d, want 403", name, res.status)
		}
	}
}

func TestOnlyASubmittedInvoiceIsReviewed(t *testing.T) {
	w := newWorld(t)
	draft := w.draftBilling(t, billing{date: "2026-03-10", price: "100"})
	posted := w.postedBilling(t, billing{date: "2026-03-10", price: "100"})
	for name, c := range map[string]struct {
		id     string
		status int
	}{
		"a Draf":     {draft.ID, http.StatusConflict},
		"a posted":   {posted.ID, http.StatusConflict},
		"no invoice": {"01926f1e-0000-7000-8000-000000000000", http.StatusNotFound},
	} {
		if res := w.review(t, w.admin, c.id); res.status != c.status {
			t.Errorf("%s: status %d, want %d; body %s", name, res.status, c.status, res.body)
		}
	}
}

func TestAReviewNotesPricesThatDifferFromTheLastOnes(t *testing.T) {
	w := newWorld(t)
	last := w.postedBilling(t, billing{date: "2026-03-10", price: "385000"})

	for name, c := range map[string]struct {
		price, percent string
		noted          bool
	}{
		"the same":            {"385000", "", false},
		"higher":              {"400000", "3.9", true},
		"lower":               {"370000", "-3.9", true},
		"barely higher":       {"385001", "0", true},
		"kept at one decimal": {"389000", "1", true},
		"exactly ten percent": {"423500", "10", true},
	} {
		t.Run(name, func(t *testing.T) {
			submitted := w.submittedBilling(t, billing{date: "2026-03-20", price: c.price})
			review := w.reviewOf(t, submitted.ID)
			if !c.noted {
				if len(review.PriceDifferences) != 0 {
					t.Errorf("differences = %+v, want none", review.PriceDifferences)
				}
				return
			}
			if len(review.PriceDifferences) != 1 {
				t.Fatalf("differences = %+v, want one", review.PriceDifferences)
			}
			got := review.PriceDifferences[0]
			if got.LineNo != 1 || got.ItemName != w.jasa.Name || got.UnitPrice != c.price || got.LastPrice != "385000" ||
				valueOf(got.Percent) != c.percent || got.Invoice.ID != last.ID || got.Invoice.Code != valueOf(last.Number) {
				t.Errorf("difference = %+v (percent %q), want line 1 %s over 385000 at %s%% from %s",
					got, valueOf(got.Percent), c.price, c.percent, valueOf(last.Number))
			}
		})
	}
}

func TestAReviewNotesNoDifferenceWhereTheLastInvoiceBilledThatPriceTooOrNoneAtAll(t *testing.T) {
	w := newWorld(t)
	submitted := w.submittedBilling(t, billing{date: "2026-03-01", price: "100"})
	if got := w.reviewOf(t, submitted.ID).PriceDifferences; len(got) != 0 {
		t.Errorf("without an earlier invoice = %+v, want none", got)
	}
	two := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin,
		w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "100", nil), invoiceLine(w.jasa, "1", "150", nil))))
	salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, two.ID, two.Version)
	second := w.submittedBilling(t, billing{date: "2026-03-20", price: "150"})
	if got := w.reviewOf(t, second.ID).PriceDifferences; len(got) != 0 {
		t.Errorf("the second price of the last invoice = %+v, want none", got)
	}
}

func TestAReviewGivesNoPercentageOverALastPriceOfZero(t *testing.T) {
	w := newWorld(t)
	free := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin,
		w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "0", nil), invoiceLine(w.jasa, "1", "1000", nil))))
	// Posted with its first line free, so that is the price offered.
	salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, free.ID, free.Version)
	submitted := w.submittedBilling(t, billing{date: "2026-03-20", price: "500"})
	got := w.reviewOf(t, submitted.ID).PriceDifferences
	if len(got) != 1 || got[0].LastPrice != "0" || got[0].Percent != nil {
		t.Errorf("differences = %+v, want one over 0 without a percentage", got)
	}
}

func TestAReviewNotesAMissingNoPOOnceTheLastThreeInvoicesAllHadOne(t *testing.T) {
	w := newWorld(t)
	missing := func() bool {
		t.Helper()
		return w.reviewOf(t, w.submittedBilling(t, billing{date: "2026-03-25", price: "100"}).ID).POMissingUsual
	}
	w.postedBilling(t, billing{date: "2026-03-01", price: "100", reference: "PO-1"})
	voided := w.postedBilling(t, billing{date: "2026-03-02", price: "100"})
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-02", "Salah")
	w.postedBilling(t, billing{date: "2026-03-03", price: "100", reference: "PO-2"})
	if missing() {
		t.Error("two invoices with a No. PO (the void one not counted): noted, want not")
	}
	w.postedBilling(t, billing{date: "2026-03-04", price: "100", reference: "PO-3"})
	if !missing() {
		t.Error("three of them: not noted, want noted")
	}
	with := w.submittedBilling(t, billing{date: "2026-03-25", price: "100", reference: "PO-4"})
	if w.reviewOf(t, with.ID).POMissingUsual {
		t.Error("an invoice with a No. PO: noted, want not")
	}
	w.postedBilling(t, billing{date: "2026-03-05", price: "100"})
	if missing() {
		t.Error("the latest one without a No. PO: noted, want not")
	}
}

func TestAReviewNotesAUsedNoPOAndAPossibleDoubleBill(t *testing.T) {
	w := newWorld(t)
	other := createCustomer(t, w.srv.URL, w.admin, otherCustomerBody("BUDI")).ID
	lastMonth := w.postedBilling(t, billing{date: "2026-02-10", price: "100", reference: "PO-9"})
	sameAmount := w.postedBilling(t, billing{date: "2026-03-05", price: "100", reference: "po-9"})
	waiting := w.submittedBilling(t, billing{date: "2026-03-06", price: "100", reference: "PO-9"})
	differentTotal := w.submittedBilling(t, billing{date: "2026-03-07", price: "200", reference: "PO-9"})
	voided := w.postedBilling(t, billing{date: "2026-03-08", price: "100", reference: "PO-9"})
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-09", "Salah")
	w.draftBilling(t, billing{date: "2026-03-09", price: "100", reference: "PO-9"})
	w.postedBilling(t, billing{date: "2026-03-09", price: "100", reference: "PO-9", customerID: other})

	checked := w.submittedBilling(t, billing{date: "2026-03-20", price: "100", reference: "PO-9"})
	review := w.reviewOf(t, checked.ID)
	codes := func(list []reviewedInvoice) string {
		out := ""
		for _, i := range list {
			out += i.Code + " " + i.InvoiceDate + "; "
		}
		return out
	}
	if got, want := codes(review.Duplicates), waiting.DraftCode+" 2026-03-06; "+valueOf(sameAmount.Number)+" 2026-03-05; "; got != want {
		t.Errorf("duplicates = %q, want %q", got, want)
	}
	if got, want := codes(review.POUsed), differentTotal.DraftCode+" 2026-03-07; "+valueOf(lastMonth.Number)+" 2026-02-10; "; got != want {
		t.Errorf("po used = %q, want %q", got, want)
	}
}

func TestAReviewSaysTheOpenPeriodAndARecordedNPWP(t *testing.T) {
	w := newWorld(t)
	with := w.submittedBilling(t, billing{date: "2026-03-10", price: "100"})
	bare := otherCustomerBody("BUDI")
	bare["npwp"], bare["nitku"] = nil, nil
	budi := createCustomer(t, w.srv.URL, w.admin, bare).ID
	without := w.submittedBilling(t, billing{date: "2026-03-10", price: "100", customerID: budi})

	if review := w.reviewOf(t, with.ID); !review.PeriodOpen || !review.CustomerNPWPRecorded {
		t.Errorf("review = %+v, want an open period and a recorded NPWP", review)
	}
	if review := w.reviewOf(t, without.ID); review.CustomerNPWPRecorded {
		t.Error("a Customer without NPWP: recorded, want not")
	}
	w.exec(t, "UPDATE fin_fiscal_periods SET status = 'CLOSED' WHERE '2026-03-10' BETWEEN start_date AND end_date")
	if review := w.reviewOf(t, with.ID); review.PeriodOpen {
		t.Error("a closed period: open, want not")
	}
}

func otherCustomerBody(code string) map[string]any {
	body := customerBody(code)
	body["name"] = "CV Budi"
	return body
}

// depositTaxSummary renders "number tax-code vs line-tax-code [lines]; ..." of a review.
func (w world) depositTaxSummary(t *testing.T, id string) string {
	t.Helper()
	out := ""
	for _, d := range w.reviewOf(t, id).DepositTaxDifferences {
		out += fmt.Sprintf("%s %s vs %s %v; ", d.Number, d.TaxCode, d.LineTaxCode, d.LineNos)
	}
	return out
}

// The DPP of a deducted deposit comes off the invoice's in the Laporan PPN, so one billed on another
// DPP ratio or PPN rate than the invoice's lines leaves it wrong (#509).
func TestAReviewNotesADepositWhoseTaxCodeComputesOtherThanTheInvoiceLines(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	code := func(name string, numerator, denominator int, ppnRate string) taxCode {
		return createTaxCode(t, w.srv.URL, w.admin, map[string]any{
			"code": name, "name": name, "dpp_numerator": numerator, "dpp_denominator": denominator,
			"ppn_rate": ppnRate, "pph23_rate": "0.02",
		})
	}
	full11 := code("PPN11", 1, 1, "0.11")
	full12 := code("PPN12FULL", 1, 1, "0.12")
	sameAsPPN12 := code("PPN12B", 22, 24, "0.12")
	noPPN := code("PPH23", 1, 1, "0")

	deposit := func(amount string, tax *taxCode) customerDeposit {
		d := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", amount, tax))
		w.postedReceipt(t, bank, "2026-03-10", d.Total, depositReceipt(d, d.Total))
		return d
	}
	// submitted is a Faktur Penjualan of one line per tax code, each worth price, deducting d in full.
	submitted := func(d customerDeposit, price string, lines ...*taxCode) string {
		var body []map[string]any
		for _, tax := range lines {
			body = append(body, invoiceLine(w.jasa, "1", price, tax))
		}
		invoice := w.invoiceBody("2026-04-10", "2026-12-31", body...)
		invoice["deposits"] = []map[string]any{fromDeposit(d, d.Amount)}
		draft := w.createDeducting(t, invoice)
		return decodeInto[deductingInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)).ID
	}

	for name, c := range map[string]struct {
		amount  string
		deposit *taxCode
		lines   []*taxCode
		want    string // after the deposit number
	}{
		"deducted whole":                {"100000000", &full11, []*taxCode{&w.ppn}, "PPN11 vs PPN12 [1]"},
		"nearly whole":                  {"95000000", &full11, []*taxCode{&w.ppn}, "PPN11 vs PPN12 [1]"},
		"in part":                       {"30000000", &full11, []*taxCode{&w.ppn}, "PPN11 vs PPN12 [1]"},
		"another rate on the same DPP":  {"30000000", &full11, []*taxCode{&full12}, "PPN11 vs PPN12FULL [1]"},
		"another ratio at the same PPN": {"30000000", &w.ppn, []*taxCode{&full11}, "PPN12 vs PPN11 [1]"},
		"the lines that differ only":    {"30000000", &full11, []*taxCode{&w.ppn, &full11, &w.ppn}, "PPN11 vs PPN12 [1 3]"},
		"the same Tax Code":             {"30000000", &w.ppn, []*taxCode{&w.ppn}, ""},
		"the same sum, another name":    {"30000000", &sameAsPPN12, []*taxCode{&w.ppn}, ""},
		"lines without PPN":             {"30000000", &w.ppn, []*taxCode{&w.ppn, &noPPN, nil}, ""},
		"a deposit without PPN":         {"30000000", nil, []*taxCode{&w.ppn}, ""},
		"a deposit of a 0% Tax Code":    {"30000000", &noPPN, []*taxCode{&w.ppn}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			d := deposit(c.amount, c.deposit)
			want := ""
			if c.want != "" {
				want = *d.Number + " " + c.want + "; "
			}
			if got := w.depositTaxSummary(t, submitted(d, "100000000", c.lines...)); got != want {
				t.Errorf("differences = %q, want %q", got, want)
			}
		})
	}
}
