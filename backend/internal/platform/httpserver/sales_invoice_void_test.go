package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

type voidedInvoice struct {
	postedInvoice
	VoidedAt             *string       `json:"voided_at"`
	VoidedBy             *userRef      `json:"voided_by"`
	VoidDate             *string       `json:"void_date"`
	VoidReason           *string       `json:"void_reason"`
	ReversalJournalEntry *journalEntry `json:"reversal_journal_entry"`
}

func voidInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, date, reason string) response {
	t.Helper()
	body := map[string]any{"version": version, "void_date": date, "reason": reason}
	return call(t, http.MethodPost, baseURL+"/api/v1/sales-invoices/"+id+"/void", body, cookie)
}

func mustVoidInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, date, reason string) voidedInvoice {
	t.Helper()
	res := voidInvoice(t, baseURL, cookie, id, version, date, reason)
	if res.status != http.StatusOK {
		t.Fatalf("void invoice: status %d, want 200; body %s", res.status, res.body)
	}
	return decodeInto[voidedInvoice](t, res)
}

// postedServices posts the worked example as INV/2026/03/0001 on 10 March 2026: 12.000.000 of
// BPO services with PPN 12% DPP 11/12, for PO-77.
func postedServices(t *testing.T, baseURL string, cookie *http.Cookie, w submitWorld) postedInvoice {
	t.Helper()
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["description"], jasa["cost_center_id"] = "Jasa Outsourcing Maret", w.bpo.ID
	body := w.invoiceBody("2026-03-10", "2026-04-09", jasa)
	body["customer_reference"] = "PO-77"
	draft := createSalesInvoice(t, baseURL, cookie, body)
	submitted := mustTransitionInvoice(t, baseURL, cookie, "submit", draft.ID, draft.Version)
	return mustPostInvoice(t, baseURL, cookie, submitted.ID, submitted.Version)
}

func TestVoidingAPostedInvoiceReversesItsEntryAndNetsItsAccountsToZero(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"sales_invoice.read", "sales_invoice.post"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	posted := postedServices(t, srv.URL, admin, w)

	if res := voidInvoice(t, srv.URL, reviewer, posted.ID, posted.Version, "2026-04-02", "Salah harga"); res.status != http.StatusForbidden {
		t.Errorf("void with only sales_invoice.post: status %d, want 403", res.status)
	}

	voided := mustVoidInvoice(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-02", "  Salah harga  ")

	if got := fmt.Sprintf("%s v%d %s %s %q", voided.Status, voided.Version, valueOf(voided.Number), valueOf(voided.VoidDate), valueOf(voided.VoidReason)); got != `VOIDED v4 INV/2026/03/0001 2026-04-02 "Salah harga"` {
		t.Errorf("voided = %s", got)
	}
	if voided.VoidedBy == nil || voided.VoidedBy.Email != adminEmail || voided.VoidedAt == nil {
		t.Errorf("voided by %v at %v, want the administrator and a time", voided.VoidedBy, voided.VoidedAt)
	}
	// The original entry stays as it was; the reversal swaps every side on the void date.
	if voided.JournalEntry == nil || voided.JournalEntry.ID != posted.JournalEntry.ID ||
		entryLineSummary(voided.JournalEntry.Lines) != entryLineSummary(posted.JournalEntry.Lines) {
		t.Errorf("original entry = %+v, want it unchanged", voided.JournalEntry)
	}
	reversal := voided.ReversalJournalEntry
	if reversal == nil {
		t.Fatalf("voided invoice has no Jurnal Pembalik; body %+v", voided)
	}
	if got := fmt.Sprintf("%s %s %s %s %s", reversal.EntryDate, reversal.EntryKind, reversal.SourceType, reversal.SourceNumber, reversal.Description); got != "2026-04-02 REVERSAL SALES_INVOICE INV/2026/03/0001 Salah harga" {
		t.Errorf("reversal = %q", got)
	}
	wantLines := "1201 CREDIT IDR@1 13320000=13320000 - PO-77; " +
		"4101 DEBIT IDR@1 12000000=12000000 BPO Jasa Outsourcing Maret; " +
		"2101 DEBIT IDR@1 1320000=1320000 - -; "
	if got := entryLineSummary(reversal.Lines); got != wantLines {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantLines)
	}
	reread := decodeInto[voidedInvoice](t, call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices/"+posted.ID, nil, admin))
	if reread.Status != "VOIDED" || reread.ReversalJournalEntry == nil || reread.ReversalJournalEntry.ID != reversal.ID {
		t.Errorf("re-read = %s reversal %+v, want the same voided invoice", reread.Status, reread.ReversalJournalEntry)
	}

	// Across both dates the invoice and its reversal cancel out on all three Accounts.
	tb := mustTrialBalance(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30")
	wantRows := []string{
		"1201 0/0 13320000/13320000 0/0",
		"2101 0/0 1320000/1320000 0/0",
		"4101 0/0 12000000/12000000 0/0",
	}
	if !slices.Equal(tb.rows(), wantRows) || tb.Totals.String() != "0/0 26640000/26640000 0/0" {
		t.Errorf("trial balance = %v totals %s, want %v totals 0/0 26640000/26640000 0/0", tb.rows(), tb.Totals, wantRows)
	}
}

func TestAnInvoiceVoidNeedsAReasonAndAnOpenPeriodOnOrAfterTheInvoiceButNotItsActiveReferences(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	posted := postedServices(t, srv.URL, admin, w)
	// March, the invoice's period, closes: a void still reverses it in April.
	for _, p := range w.year.Periods[:3] {
		mustTransition(t, srv.URL, admin, "close", p)
	}

	cases := map[string]struct {
		date, reason string
		code         string
		fields       []string
	}{
		"no reason":            {"2026-04-02", "   ", "VALIDATION_FAILED", []string{"reason"}},
		"before the invoice":   {"2026-03-09", "Salah harga", "VALIDATION_FAILED", []string{"void_date"}},
		"in the closed period": {"2026-03-31", "Salah harga", "FISCAL_PERIOD_CLOSED", []string{"void_date FISCAL_PERIOD_CLOSED"}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			res := voidInvoice(t, srv.URL, admin, posted.ID, posted.Version, tc.date, tc.reason)
			var fields []string
			if tc.code == "VALIDATION_FAILED" {
				fields = res.invalidFields(t)
			} else {
				problem := res.postingProblem(t)
				if problem.code != tc.code {
					t.Errorf("code = %s, want %s", problem.code, tc.code)
				}
				fields = problem.fields
			}
			if !slices.Equal(fields, tc.fields) {
				t.Errorf("fields = %v, want %v", fields, tc.fields)
			}
			after := readSubmittedInvoice(t, srv.URL, admin, posted.ID)
			if after.Status != "POSTED" || after.Version != posted.Version {
				t.Errorf("after the rejected void: %s version %d, want it POSTED and unchanged", after.Status, after.Version)
			}
		})
	}

	// The Customer, Item, Revenue Account and Cost Center are now inactive: a void still reverses them.
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"is_active": false}))
	mustUpdate(t, srv.URL, admin, "/api/v1/items/"+w.jasa.ID, map[string]any{
		"name": w.jasa.Name, "unit": w.jasa.Unit, "revenue_account_id": w.revenue.ID,
		"default_tax_code_id": w.ppn.ID, "is_active": false, "version": w.jasa.Version,
	})
	mustUpdate(t, srv.URL, admin, "/api/v1/cost-centers/"+w.bpo.ID, map[string]any{"name": w.bpo.Name, "is_active": false, "version": 1})
	revenue := changeOf(w.revenue)
	revenue["is_active"] = false
	mustUpdate(t, srv.URL, admin, "/api/v1/accounts/"+w.revenue.ID, revenue)

	voided := mustVoidInvoice(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-01", "Salah harga")
	if voided.Status != "VOIDED" || voided.ReversalJournalEntry == nil || voided.ReversalJournalEntry.EntryDate != "2026-04-01" {
		t.Errorf("voided = %s reversal %+v, want VOIDED with a reversal on 2026-04-01", voided.Status, voided.ReversalJournalEntry)
	}
}

func TestOnlyAPostedInvoiceIsVoidedAndOnlyOnce(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	submitted := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-10", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	posted := postedServices(t, srv.URL, admin, w)
	voided := mustVoidInvoice(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-02", "Salah harga")

	conflicts := map[string]response{
		"void a SUBMITTED invoice": voidInvoice(t, srv.URL, admin, submitted.ID, submitted.Version, "2026-04-02", "Salah harga"),
		"void again":               voidInvoice(t, srv.URL, admin, voided.ID, voided.Version, "2026-04-03", "Lagi"),
		"stale void":               voidInvoice(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-03", "Lagi"),
	}
	for name, res := range conflicts {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}
}

// valueOf is s, or "-" when the field is absent.
func valueOf(s *string) string {
	if s == nil {
		return "-"
	}
	return *s
}
