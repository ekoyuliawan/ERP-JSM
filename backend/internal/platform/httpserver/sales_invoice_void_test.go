package httpserver_test

import (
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

// valueOf is s, or "-" when the field is absent.
func valueOf(s *string) string {
	if s == nil {
		return "-"
	}
	return *s
}
