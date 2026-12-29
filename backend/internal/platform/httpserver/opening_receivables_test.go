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

const openingReceivables documentClient = "/api/v1/opening-receivables"

type openingReceivableLine struct {
	ID                string `json:"id"`
	LineNo            int    `json:"line_no"`
	Customer          ref    `json:"customer"`
	InvoiceNumber     string `json:"invoice_number"`
	InvoiceDate       string `json:"invoice_date"`
	DueDate           string `json:"due_date"`
	OutstandingAmount string `json:"outstanding_amount"`
	EstimatedPPh23    string `json:"estimated_pph23"`
}

type openingReceivable struct {
	ID           string                  `json:"id"`
	DraftCode    string                  `json:"draft_code"`
	Number       *string                 `json:"number"`
	Status       string                  `json:"status"`
	DocumentDate string                  `json:"document_date"`
	Notes        string                  `json:"notes"`
	Currency     currency                `json:"currency"`
	ExchangeRate string                  `json:"exchange_rate"`
	Lines        []openingReceivableLine `json:"lines"`
	Total        string                  `json:"total"`
	Version      int                     `json:"version"`
	Trail        documentTrail           `json:"trail"`
}

// openingLine is a row of an Opening Receivable: an old invoice of c still outstanding.
func openingLine(c customer, number, invoiceDate, dueDate, outstanding, estimatedPPh23 string) map[string]any {
	return map[string]any{
		"customer_id": c.ID, "invoice_number": number, "invoice_date": invoiceDate, "due_date": dueDate,
		"outstanding_amount": outstanding, "estimated_pph23": estimatedPPh23,
	}
}

func openingBody(date string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"document_date": date, "lines": lines}
}

func TestAnOpeningReceivableRunsItsCycleAndPostsOneDebitPerRowAgainstOpeningEquity(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	other := createCustomer(t, srv.URL, admin, customerBody("DUA"))
	body := openingBody("2026-01-01",
		openingLine(w.sinar, "FP/2025/0117", "2025-11-20", "2025-12-20", "5000000", "0"),
		openingLine(other, "FP/2025/0117", "2025-12-05", "2026-01-04", "3330000.50", "50000"),
		openingLine(w.sinar, "FP/2025/0120", "2025-12-10", "2026-01-09", "1000000", "20000"),
	)
	body["notes"] = "Saldo awal Go-Live"

	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, srv.URL, admin, body))
	if draft.Status != "DRAFT" || draft.Number != nil || draft.Total != "9330000.5" || len(draft.Lines) != 3 || draft.Currency.Code != "IDR" {
		t.Fatalf("draft = %s number %v total %s lines %d currency %s, want a DRAFT of 3 rows totalling 9330000.5 in IDR",
			draft.Status, draft.Number, draft.Total, len(draft.Lines), draft.Currency.Code)
	}
	if got := draft.Lines[1]; got.Customer.Code != "DUA" || got.InvoiceNumber != "FP/2025/0117" || got.EstimatedPPh23 != "50000" || got.LineNo != 2 {
		t.Errorf("second row = %+v, want DUA's FP/2025/0117 with an estimated PPh 23 of 50000", got)
	}

	submitted := decodeInto[openingReceivable](t, openingReceivables.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	posted := decodeInto[openingReceivable](t, openingReceivables.mustTransition(t, srv.URL, admin, "post", draft.ID, submitted.Version))

	if posted.Status != "POSTED" || valueOf(posted.Number) != "SAP/2026/0001" {
		t.Fatalf("posted = %s %s, want POSTED as SAP/2026/0001", posted.Status, valueOf(posted.Number))
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted document has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "OPENING_RECEIVABLE" || entry.EntryDate != "2026-01-01" || entry.Description != "Saldo Awal Piutang SAP/2026/0001" {
		t.Errorf("entry = %s %s %q, want OPENING_RECEIVABLE on 2026-01-01 described by its number", entry.SourceType, entry.EntryDate, entry.Description)
	}
	want := "1201 DEBIT IDR@1 5000000=5000000 - SINAR FP/2025/0117; " +
		"1201 DEBIT IDR@1 3330000.5=3330000.5 - DUA FP/2025/0117; " +
		"1201 DEBIT IDR@1 1000000=1000000 - SINAR FP/2025/0120; " +
		"3901 CREDIT IDR@1 9330000.5=9330000.5 - Saldo awal piutang; "
	if got := entryLineSummary(entry.Lines); got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}

	voided := decodeInto[openingReceivable](t, openingReceivables.mustVoid(t, srv.URL, admin, draft.ID, posted.Version, "2026-01-05", "Salah input"))
	if voided.Status != "VOIDED" || valueOf(voided.Number) != "SAP/2026/0001" || voided.Trail.ReversalJournalEntry == nil ||
		voided.Trail.ReversalJournalEntry.EntryKind != "REVERSAL" || len(voided.Trail.ReversalJournalEntry.Lines) != 4 {
		t.Errorf("voided = %s %s reversal %+v, want VOIDED keeping its number with a 4-line Jurnal Pembalik", voided.Status, valueOf(voided.Number), voided.Trail.ReversalJournalEntry)
	}
	if res := openingReceivables.get(t, srv.URL, admin, draft.ID); res.status != http.StatusOK {
		t.Errorf("read after void: status %d, want 200", res.status)
	}
}

// submittedOpening saves lines dated 1 January 2026 and submits them.
func submittedOpening(t *testing.T, w world, lines ...map[string]any) openingReceivable {
	t.Helper()
	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, w.srv.URL, w.admin, openingBody("2026-01-01", lines...)))
	return decodeInto[openingReceivable](t, openingReceivables.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
}

func TestADraftOpeningReceivableIsRejectedPerRowForWhatNoOldInvoiceMayHold(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	gone := createCustomer(t, srv.URL, admin, customerBody("LAMA"))
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+gone.ID, customerChange(gone, map[string]any{"is_active": false}))
	body := openingBody("2026-01-01",
		openingLine(w.sinar, "FP-1", "2025-12-10", "2025-12-09", "1000", "0"),
		openingLine(w.sinar, "FP-2", "2026-01-02", "2026-02-01", "1000", "0"),
		openingLine(w.sinar, "FP-3", "2025-12-10", "2026-01-09", "0", "0"),
		openingLine(w.sinar, "FP-4", "2025-12-10", "2026-01-09", "1000", "1000"),
		openingLine(w.sinar, "FP-5", "2025-12-10", "2026-01-09", "1000.005", "-1"),
		openingLine(gone, "FP-6", "2025-12-10", "2026-01-09", "1000", "0"),
		openingLine(w.sinar, "  ", "2025-12-10", "2026-01-09", "1000", "0"),
		openingLine(w.sinar, "FP-1", "2025-12-10", "2026-01-09", "1000", "0"),
	)

	got := openingReceivables.create(t, srv.URL, admin, body).invalidFields(t)

	want := []string{
		"lines.0.due_date", "lines.1.invoice_date", "lines.2.outstanding_amount", "lines.3.estimated_pph23",
		"lines.4.estimated_pph23", "lines.4.outstanding_amount", "lines.5.customer_id", "lines.6.invoice_number", "lines.7.invoice_number",
	}
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %q\nwant %q", got, want)
	}
	if got := openingReceivables.create(t, srv.URL, admin, map[string]any{"lines": []map[string]any{}}).invalidFields(t); !slices.Equal(got, []string{"document_date"}) {
		t.Errorf("create without document_date: invalid fields = %q, want document_date", got)
	}
}

func TestOneOldInvoiceNumberMayBelongToTwoCustomersButOnlyOnceToOne(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	other := createCustomer(t, srv.URL, admin, customerBody("DUA"))

	first := submittedOpening(t, w, openingLine(w.sinar, "FP-1", "2025-12-10", "2026-01-09", "1000", "0"))
	second := submittedOpening(t, w,
		openingLine(w.sinar, "FP-1", "2025-12-11", "2026-01-10", "2000", "0"),
		openingLine(other, "FP-1", "2025-12-11", "2026-01-10", "3000", "0"))
	openingReceivables.mustTransition(t, srv.URL, admin, "post", first.ID, first.Version)

	// FP-1 of SINAR is held by the POSTED first; DUA's FP-1 is another invoice.
	rejected := openingReceivables.transition(t, srv.URL, admin, "post", second.ID, second.Version).postingProblem(t)
	if !slices.Equal(rejected.fields, []string{"lines.0.invoice_number "}) {
		t.Errorf("post violations = %q, want the old invoice number of SINAR alone", rejected.fields)
	}
	if again := openingReceivables.transition(t, srv.URL, admin, "submit", second.ID, second.Version); again.status != http.StatusConflict {
		t.Errorf("submit of a SUBMITTED document: status %d, want 409", again.status)
	}
	if res := decodeInto[openingReceivable](t, openingReceivables.mustGet(t, srv.URL, admin, second.ID)); res.Status != "SUBMITTED" || res.Number != nil {
		t.Errorf("after the refused post = %s %v, want SUBMITTED without a number", res.Status, res.Number)
	}
	// A third document is refused already at submit, naming the document that holds the number.
	third := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, srv.URL, admin, openingBody("2026-01-01",
		openingLine(w.sinar, "FP-1", "2025-12-12", "2026-01-11", "500", "0"))))
	if got := openingReceivables.transition(t, srv.URL, admin, "submit", third.ID, third.Version).postingProblem(t); !slices.Equal(got.fields, []string{"lines.0.invoice_number "}) {
		t.Errorf("submit violations = %q, want the old invoice number alone", got.fields)
	}

	// Voiding the first releases its numbers.
	posted := decodeInto[openingReceivable](t, openingReceivables.mustGet(t, srv.URL, admin, first.ID))
	openingReceivables.mustVoid(t, srv.URL, admin, first.ID, posted.Version, "2026-01-05", "Salah input")
	mustPost := openingReceivables.mustTransition(t, srv.URL, admin, "post", second.ID, second.Version)
	if got := decodeInto[openingReceivable](t, mustPost); valueOf(got.Number) != "SAP/2026/0002" {
		t.Errorf("second posted as %s, want SAP/2026/0002: the first keeps SAP/2026/0001", valueOf(got.Number))
	}
}

func TestSubmitNamesEveryProblemOfTheOpeningReceivableAtOnce(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingOpeningBalanceEquity))
	srv := w.srv
	admin := w.admin
	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, srv.URL, admin, openingBody("2026-01-20",
		openingLine(w.sinar, "FP-1", "2025-12-10", "2026-01-09", "1000", "0"))))
	empty := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, srv.URL, admin, openingBody("2026-01-20")))
	mustTransition(t, srv.URL, admin, "close", w.year.Periods[0])
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"is_active": false}))

	got := openingReceivables.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)
	noRow := openingReceivables.transition(t, srv.URL, admin, "submit", empty.ID, empty.Version).postingProblem(t)

	want := []string{"account_mappings.OPENING_BALANCE_EQUITY ACCOUNT_MAPPING_MISSING", "document_date FISCAL_PERIOD_CLOSED", "lines.0.customer_id "}
	slices.Sort(got.fields)
	if !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q\nwant %q", got.fields, want)
	}
	if got.code != "ACCOUNT_MAPPING_MISSING" {
		t.Errorf("code = %s, want the missing mapping to outrank the closed period", got.code)
	}
	if !slices.Contains(noRow.fields, "lines ") {
		t.Errorf("a document without a row: violations = %q, want lines", noRow.fields)
	}
}

func TestOpeningBalanceEquityIsMappedToAnActiveEquityAkunDetailLikeTheOtherMappings(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingOpeningBalanceEquity))
	srv := w.srv
	admin := w.admin
	mapping := mappingOf(t, listAccountMappings(t, srv.URL, admin), "OPENING_BALANCE_EQUITY")
	if mapping.Account != nil || mapping.Locked || mapping.Version != 0 {
		t.Fatalf("OPENING_BALANCE_EQUITY before mapping = %+v, want unmapped and unlocked", mapping)
	}
	candidates := make([]string, 0, len(mapping.Candidates))
	for _, c := range mapping.Candidates {
		candidates = append(candidates, c.Code)
	}
	if !slices.Equal(candidates, []string{"3201", "3901"}) {
		t.Errorf("candidates = %q, want the equity Akun Detail 3201 and 3901", candidates)
	}
	if res := mapAccount(t, srv.URL, admin, "OPENING_BALANCE_EQUITY", w.revenue.ID, 0); res.status != http.StatusUnprocessableEntity {
		t.Errorf("map to a revenue Account: status %d body %s, want 422", res.status, res.body)
	}
	mapped := mapAccount(t, srv.URL, admin, "OPENING_BALANCE_EQUITY", w.openingEquity.ID, 0).accountMapping(t)
	if mapped.Account == nil || mapped.Account.Code != "3901" || mapped.Locked {
		t.Errorf("mapped = %+v, want 3901, not locked: it is no control account", mapped)
	}
}

func TestAPeriodHeldOpenByASubmittedOpeningReceivableIsRefusedNamingIt(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	submittedOpening(t, w, openingLine(w.sinar, "FP-1", "2025-12-10", "2026-01-09", "1000", "0"))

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
	if !slices.Equal(problem.PendingDocuments, []pendingDocument{{"OPENING_RECEIVABLE", 1}}) || !strings.Contains(problem.Detail, "1 Saldo Awal Piutang") {
		t.Errorf("pending = %+v detail %q, want the Saldo Awal Piutang counted", problem.PendingDocuments, problem.Detail)
	}
}

func TestOpeningReceivablesNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"opening_receivable.read"}})
	grantUser(t, pool, "penjualan@jsm.co.id", map[string][]string{"Penjualan": {"opening_receivable.read", "opening_receivable.submit"}})
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"opening_receivable.read", "opening_receivable.post"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := w.srv
	admin := w.admin
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	seller := loginAs(t, srv.URL, "penjualan@jsm.co.id")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")
	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, srv.URL, admin, openingBody("2026-01-01",
		openingLine(w.sinar, "FP-1", "2025-12-10", "2026-01-09", "1000", "0"))))

	for name, tc := range map[string]struct {
		res    response
		status int
	}{
		"list without opening_receivable.read":     {call(t, http.MethodGet, srv.URL+"/api/v1/opening-receivables", nil, warehouse), http.StatusForbidden},
		"detail without opening_receivable.read":   {openingReceivables.get(t, srv.URL, warehouse, draft.ID), http.StatusForbidden},
		"create without opening_receivable.create": {openingReceivables.create(t, srv.URL, reader, openingBody("2026-01-01")), http.StatusForbidden},
		"form options without .create":             {call(t, http.MethodGet, srv.URL+"/api/v1/opening-receivables/form-options", nil, reader), http.StatusForbidden},
		"update without .create":                   {openingReceivables.update(t, srv.URL, reader, draft.ID, draft.Version, openingBody("2026-01-01")), http.StatusForbidden},
		"delete without .create":                   {openingReceivables.remove(t, srv.URL, reader, draft.ID, draft.Version), http.StatusForbidden},
		"submit by a reader":                       {openingReceivables.transition(t, srv.URL, reader, "submit", draft.ID, draft.Version), http.StatusForbidden},
		"submit with only .post":                   {openingReceivables.transition(t, srv.URL, reviewer, "submit", draft.ID, draft.Version), http.StatusForbidden},
		"return to draft by a reader":              {openingReceivables.transition(t, srv.URL, reader, "return-to-draft", draft.ID, draft.Version), http.StatusForbidden},
		"post with only .submit":                   {openingReceivables.transition(t, srv.URL, seller, "post", draft.ID, draft.Version), http.StatusForbidden},
		"void with only .post":                     {openingReceivables.void(t, srv.URL, reviewer, draft.ID, draft.Version, "2026-01-02", "Salah"), http.StatusForbidden},
		"list without a Session":                   {call(t, http.MethodGet, srv.URL+"/api/v1/opening-receivables", nil), http.StatusUnauthorized},
		"the reader opens the draft":               {openingReceivables.get(t, srv.URL, reader, draft.ID), http.StatusOK},
	} {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", name, tc.res.status, tc.res.body, tc.status)
		}
	}
	submitted := decodeInto[openingReceivable](t, openingReceivables.mustTransition(t, srv.URL, seller, "submit", draft.ID, draft.Version))
	rejected := decodeInto[openingReceivable](t, openingReceivables.must(t, http.StatusOK, "return", openingReceivables.returnToDraft(t, srv.URL, reviewer, draft.ID, submitted.Version, "Salah jumlah")))
	if rejected.Status != "DRAFT" || rejected.Trail.SubmittedBy != nil || rejected.Trail.UpdatedBy.Email != "pemeriksa@jsm.co.id" {
		t.Errorf("returned by the reviewer = %s submitted by %v updated by %s, want a DRAFT the reviewer sent back", rejected.Status, rejected.Trail.SubmittedBy, rejected.Trail.UpdatedBy.Email)
	}
	have := permissionsOf(t, srv.URL, admin)
	for _, p := range []string{"create", "read", "submit", "post", "void"} {
		if !slices.Contains(have, "opening_receivable."+p) {
			t.Errorf("the administrator lacks opening_receivable.%s; has %v", p, have)
		}
	}
}

func TestOpeningReceivableFormOptionsOfferTheBaseCurrencyAndActiveCustomersOnly(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	gone := createCustomer(t, srv.URL, admin, customerBody("LAMA"))
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+gone.ID, customerChange(gone, map[string]any{"is_active": false}))

	res := call(t, http.MethodGet, srv.URL+"/api/v1/opening-receivables/form-options", nil, admin)

	options := decodeInto[struct {
		Currency  currency `json:"currency"`
		Customers []ref    `json:"customers"`
	}](t, res)
	if options.Currency.Code != "IDR" || len(options.Customers) != 1 || options.Customers[0].Code != "SINAR" {
		t.Errorf("form options = %+v, want IDR and SINAR alone", options)
	}
}
