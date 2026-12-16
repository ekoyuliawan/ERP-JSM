package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// billedCustomer is the Customer's identity as frozen on a submitted Sales Invoice.
type billedCustomer struct {
	Name           string `json:"name"`
	NPWP           string `json:"npwp"`
	NITKU          string `json:"nitku"`
	BillingAddress string `json:"billing_address"`
}

type submittedInvoice struct {
	salesInvoice
	BilledCustomer *billedCustomer `json:"billed_customer"`
	SubmittedAt    *string         `json:"submitted_at"`
	SubmittedBy    *userRef        `json:"submitted_by"`
}

// submitWorld is a Draf Faktur world that may be submitted: an open 2026 Fiscal Year, and
// Piutang Usaha (1201) and PPN Keluaran (2101) mapped to AR_TRADE and PPN_OUT.
type submitWorld struct {
	invoiceWorld
	year                   fiscalYear
	receivables, outputVAT account
}

func newSubmitWorld(t *testing.T, baseURL string, cookie *http.Cookie, mapped ...string) submitWorld {
	t.Helper()
	w := submitWorld{
		invoiceWorld: newInvoiceWorld(t, baseURL, cookie),
		year:         createFiscalYear(t, baseURL, cookie, 2026),
		receivables: createAccount(t, baseURL, cookie, map[string]any{
			"code": "1201", "name": "Piutang Usaha", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES",
		}),
		outputVAT: createAccount(t, baseURL, cookie, map[string]any{
			"code": "2101", "name": "PPN Keluaran", "account_type": "LIABILITY", "is_postable": true, "report_line": "TAXES_PAYABLE",
		}),
	}
	targets := map[string]account{"AR_TRADE": w.receivables, "PPN_OUT": w.outputVAT}
	for _, code := range mapped {
		if res := mapAccount(t, baseURL, cookie, code, targets[code].ID, 0); res.status != http.StatusOK {
			t.Fatalf("map %s: status %d body %s", code, res.status, res.body)
		}
	}
	return w
}

func transitionInvoice(t *testing.T, baseURL string, cookie *http.Cookie, verb string, id string, version int) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/sales-invoices/"+id+"/"+verb, map[string]any{"version": version}, cookie)
}

// mustTransitionInvoice submits or returns the invoice to draft and fails unless it answers 200.
func mustTransitionInvoice(t *testing.T, baseURL string, cookie *http.Cookie, verb string, id string, version int) submittedInvoice {
	t.Helper()
	res := transitionInvoice(t, baseURL, cookie, verb, id, version)
	if res.status != http.StatusOK {
		t.Fatalf("%s invoice: status %d, want 200; body %s", verb, res.status, res.body)
	}
	return decodeInto[submittedInvoice](t, res)
}

func readSubmittedInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string) submittedInvoice {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/sales-invoices/"+id, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("get invoice: status %d body %s", res.status, res.body)
	}
	return decodeInto[submittedInvoice](t, res)
}

// mustUpdate puts body to path and fails the test unless it answers 200.
func mustUpdate(t *testing.T, baseURL string, cookie *http.Cookie, path string, body map[string]any) {
	t.Helper()
	if res := call(t, http.MethodPut, baseURL+path, body, cookie); res.status != http.StatusOK {
		t.Fatalf("PUT %s: status %d body %s", path, res.status, res.body)
	}
}

func customerChange(c customer, change map[string]any) map[string]any {
	body := map[string]any{
		"name": c.Name, "npwp": c.NPWP, "nitku": c.NITKU, "billing_address": c.BillingAddress,
		"payment_term_days": c.PaymentTermDays, "is_active": c.IsActive, "version": c.Version,
	}
	for k, v := range change {
		body[k] = v
	}
	return body
}

func TestSubmitNamesEveryProblemOfTheInvoiceAtOnce(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE")
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["cost_center_id"] = w.bpo.ID
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-01-20", "2026-02-19", jasa))

	mustTransition(t, srv.URL, admin, "close", w.year.Periods[0])
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"is_active": false}))
	mustUpdate(t, srv.URL, admin, "/api/v1/items/"+w.jasa.ID, map[string]any{
		"name": w.jasa.Name, "unit": w.jasa.Unit, "revenue_account_id": w.revenue.ID,
		"default_tax_code_id": w.ppn.ID, "is_active": false, "version": w.jasa.Version,
	})
	mustUpdate(t, srv.URL, admin, "/api/v1/tax-codes/"+w.ppn.ID, map[string]any{"name": w.ppn.Name, "is_active": false, "version": w.ppn.Version})
	mustUpdate(t, srv.URL, admin, "/api/v1/cost-centers/"+w.bpo.ID, map[string]any{"name": w.bpo.Name, "is_active": false, "version": 1})
	revenue := changeOf(w.revenue)
	revenue["is_active"] = false
	mustUpdate(t, srv.URL, admin, "/api/v1/accounts/"+w.revenue.ID, revenue)

	got := transitionInvoice(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)

	want := []string{
		"customer_id ",
		"lines.0.item_id ",
		"lines.0.tax_code_id ",
		"lines.0.cost_center_id DIMENSION_REQUIRED",
		"account_mappings.PPN_OUT ACCOUNT_MAPPING_MISSING",
		"invoice_date FISCAL_PERIOD_CLOSED",
		"lines.0.revenue_account_id ACCOUNT_NOT_POSTABLE",
	}
	slices.Sort(want)
	slices.Sort(got.fields)
	if !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q\nwant %q", got.fields, want)
	}
	if still := readSubmittedInvoice(t, srv.URL, admin, draft.ID); still.Status != "DRAFT" || still.Version != 1 || still.BilledCustomer != nil {
		t.Errorf("after a refused submit = %s version %d billed %v, want an unchanged DRAFT", still.Status, still.Version, still.BilledCustomer)
	}
}

// The problem's code is its first coded violation (writePostingProblem), so the order the Posting
// Engine reports in is what the client sees: a missing mapping outranks the closed period.
func TestAnInvoiceMissingAMappingInAClosedPeriodIsRefusedForTheMapping(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE")
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-01-20", "2026-02-19", invoiceLine(w.jasa, "1", "12000000", &w.ppn)))
	mustTransition(t, srv.URL, admin, "close", w.year.Periods[0])

	got := transitionInvoice(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)

	if got.code != "ACCOUNT_MAPPING_MISSING" {
		t.Errorf("code = %s (violations %q), want ACCOUNT_MAPPING_MISSING", got.code, got.fields)
	}
}

func TestSubmitNeedsALineATotalAndThePiutangUsahaMapping(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin)
	empty := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09"))
	free := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.reimb, "1", "0", nil)))

	cases := []struct {
		name string
		id   string
		want []string
	}{
		{"no line", empty.ID, []string{"account_mappings.AR_TRADE ACCOUNT_MAPPING_MISSING", "lines "}},
		// No PPN is due, so PPN Keluaran need not be mapped.
		{"a total of zero", free.ID, []string{"account_mappings.AR_TRADE ACCOUNT_MAPPING_MISSING", "total "}},
	}
	for _, tc := range cases {
		got := transitionInvoice(t, srv.URL, admin, "submit", tc.id, 1).postingProblem(t)
		slices.Sort(got.fields)
		if !slices.Equal(got.fields, tc.want) {
			t.Errorf("%s: violations = %q, want %q", tc.name, got.fields, tc.want)
		}
	}

	// Once Piutang Usaha is mapped, the journal of either cannot balance; the invoice says why
	// once, rather than the Posting Engine saying it again as JOURNAL_UNBALANCED.
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map AR_TRADE: status %d body %s", res.status, res.body)
	}
	for _, tc := range []struct {
		name string
		id   string
		want []string
	}{{"no line", empty.ID, []string{"lines "}}, {"a total of zero", free.ID, []string{"total "}}} {
		got := transitionInvoice(t, srv.URL, admin, "submit", tc.id, 1).postingProblem(t)
		if !slices.Equal(got.fields, tc.want) || got.code != "VALIDATION_FAILED" {
			t.Errorf("%s once mapped: %s %q, want VALIDATION_FAILED %q", tc.name, got.code, got.fields, tc.want)
		}
	}
}

type pendingDocument struct {
	DocumentType string `json:"document_type"`
	Count        int    `json:"count"`
}

func TestAPeriodDoesNotCloseWhileAnInvoiceDatedInItAwaitsPosting(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	jan := w.year.Periods[0]
	submit := func(date string) submittedInvoice {
		draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody(date, "2026-03-31", invoiceLine(w.jasa, "1", "1000", &w.ppn)))
		return mustTransitionInvoice(t, srv.URL, admin, "submit", draft.ID, draft.Version)
	}
	january := submit("2026-01-31")
	submit("2026-02-01")
	createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-01-15", "2026-01-31", invoiceLine(w.jasa, "1", "1000", &w.ppn)))
	journal := createManualJournal(t, srv.URL, admin, journalBody("2026-01-20", "Gaji",
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	mustTransitionJournal(t, srv.URL, admin, "submit", journal)

	res := transitionPeriod(t, srv.URL, admin, "close", jan)

	if res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_HAS_PENDING_DOCUMENTS" {
		t.Fatalf("close January: status %d body %s, want 409 FISCAL_PERIOD_HAS_PENDING_DOCUMENTS", res.status, res.body)
	}
	var problem struct {
		Detail           string            `json:"detail"`
		PendingDocuments []pendingDocument `json:"pending_documents"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	wantPending := []pendingDocument{{"MANUAL_JOURNAL", 1}, {"SALES_INVOICE", 1}}
	if !slices.Equal(problem.PendingDocuments, wantPending) {
		t.Errorf("pending documents = %+v, want %+v", problem.PendingDocuments, wantPending)
	}
	if !strings.Contains(problem.Detail, "1 Jurnal Umum dan 1 Faktur Penjualan") {
		t.Errorf("detail = %q, want it to count both kinds", problem.Detail)
	}

	mustTransitionInvoice(t, srv.URL, admin, "return-to-draft", january.ID, january.Version)
	again := transitionPeriod(t, srv.URL, admin, "close", jan)
	var onlyJournal struct {
		PendingDocuments []pendingDocument `json:"pending_documents"`
	}
	if err := json.Unmarshal(again.body, &onlyJournal); err != nil {
		t.Fatal(err)
	}
	if want := []pendingDocument{{"MANUAL_JOURNAL", 1}}; !slices.Equal(onlyJournal.PendingDocuments, want) {
		t.Errorf("pending once the invoice is back to draft = %+v, want only %+v", onlyJournal.PendingDocuments, want)
	}
}
