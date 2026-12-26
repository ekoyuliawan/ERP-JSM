package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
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
		"payment_term_id": c.PaymentTerm.ID, "is_active": c.IsActive, "version": c.Version,
	}
	for k, v := range change {
		body[k] = v
	}
	return body
}

func TestSubmitNamesEveryProblemOfTheInvoiceAtOnce(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingPPNOut))
	srv := w.srv
	admin := w.admin
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["cost_center_id"] = w.bpo.ID
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-01-20", "2026-02-19", jasa)))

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

	got := salesInvoices.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)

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
	if still := decodeInto[submittedInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, draft.ID)); still.BilledCustomer != nil {
		t.Errorf("billed customer after a refused submit = %+v, want none", still.BilledCustomer)
	}
}

// The problem's code is its first coded violation (writePostingProblem), so the order the Posting
// Engine reports in is what the client sees: a missing mapping outranks the closed period.
func TestAnInvoiceMissingAMappingInAClosedPeriodIsRefusedForTheMapping(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingPPNOut))
	srv := w.srv
	admin := w.admin
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-01-20", "2026-02-19", invoiceLine(w.jasa, "1", "12000000", &w.ppn))))
	mustTransition(t, srv.URL, admin, "close", w.year.Periods[0])

	got := salesInvoices.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)

	if got.code != "ACCOUNT_MAPPING_MISSING" {
		t.Errorf("code = %s (violations %q), want ACCOUNT_MAPPING_MISSING", got.code, got.fields)
	}
}

func TestSubmitNeedsALineATotalAndThePiutangUsahaMapping(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingARTrade, finance.AccountMappingPPNOut))
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	reimb := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})
	empty := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09")))
	free := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(reimb, "1", "0", nil))))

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
		got := salesInvoices.transition(t, srv.URL, admin, "submit", tc.id, 1).postingProblem(t)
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
		got := salesInvoices.transition(t, srv.URL, admin, "submit", tc.id, 1).postingProblem(t)
		if !slices.Equal(got.fields, tc.want) || got.code != "VALIDATION_FAILED" {
			t.Errorf("%s once mapped: %s %q, want VALIDATION_FAILED %q", tc.name, got.code, got.fields, tc.want)
		}
	}
}

type pendingDocument struct {
	DocumentType string `json:"document_type"`
	Count        int    `json:"count"`
}

// Which documents hold a period open is proven for every Source Document by internal/app's
// suite; this test proves the refusal reaches the client with every pending kind counted.
func TestAPeriodHeldOpenBySubmittedDocumentsIsRefusedNamingEachKind(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	invoice := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-01-31", "2026-03-31", invoiceLine(w.jasa, "1", "1000", &w.ppn))))
	salesInvoices.mustTransition(t, srv.URL, admin, "submit", invoice.ID, invoice.Version)
	journal := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-01-20", "Gaji",
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10"))))
	manualJournals.mustTransition(t, srv.URL, admin, "submit", journal.ID, journal.Version)

	res := transitionPeriod(t, srv.URL, admin, "close", w.year.Periods[0])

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
}

// A draft saved before DPP and PPN were rounded to whole rupiah (ADR 0022) still stores cents, which no
// invoice may post any more. Saving it again rounds them.
func TestAnInvoiceStillHoldingCentsOfTaxIsRefusedUntilItIsSavedAgain(t *testing.T) {
	w := newWorld(t)
	body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "100001", &w.ppn))
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
	if _, err := w.Pool.Exec(t.Context(), "UPDATE sls_sales_invoice_lines SET dpp_amount = 91667.58, ppn_amount = 11000.11"); err != nil {
		t.Fatal(err)
	}

	got := salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t).fields

	if want := []string{"lines "}; !slices.Equal(got, want) {
		t.Errorf("violations = %q, want %q", got, want)
	}

	res := salesInvoices.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, body)
	if res.status != http.StatusOK {
		t.Fatalf("save again: status %d body %s", res.status, res.body)
	}
	saved := decodeInto[salesInvoice](t, res)
	salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", saved.ID, saved.Version)
}
