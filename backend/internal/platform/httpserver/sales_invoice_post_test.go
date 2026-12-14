package httpserver_test

import (
	"net/http"
	"slices"
	"testing"
)

type postedInvoice struct {
	submittedInvoice
	PostedAt     *string       `json:"posted_at"`
	PostedBy     *userRef      `json:"posted_by"`
	JournalEntry *journalEntry `json:"journal_entry"`
}

func mustPostInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) postedInvoice {
	t.Helper()
	res := transitionInvoice(t, baseURL, cookie, "post", id, version)
	if res.status != http.StatusOK {
		t.Fatalf("post invoice: status %d, want 200; body %s", res.status, res.body)
	}
	return decodeInto[postedInvoice](t, res)
}

// submittedInvoiceOf creates a draft of lines dated date and submits it.
func submittedInvoiceOf(t *testing.T, baseURL string, cookie *http.Cookie, w submitWorld, date string, lines ...map[string]any) submittedInvoice {
	t.Helper()
	draft := createSalesInvoice(t, baseURL, cookie, w.invoiceBody(date, "2026-12-31", lines...))
	return mustTransitionInvoice(t, baseURL, cookie, "submit", draft.ID, draft.Version)
}

func TestPostingAnInvoiceNumbersItAndPostsPiutangUsahaPendapatanAndPPNKeluaran(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["description"], jasa["cost_center_id"] = "Jasa Outsourcing Maret", w.bpo.ID
	body := w.invoiceBody("2026-03-10", "2026-04-09", jasa)
	body["customer_reference"] = "PO-77"
	draft := createSalesInvoice(t, srv.URL, admin, body)
	submitted := mustTransitionInvoice(t, srv.URL, admin, "submit", draft.ID, draft.Version)

	posted := mustPostInvoice(t, srv.URL, admin, submitted.ID, submitted.Version)

	if posted.Status != "POSTED" || posted.Number == nil || *posted.Number != "INV/2026/03/0001" || posted.Version != 3 {
		t.Errorf("posted = %s %v version %d, want POSTED INV/2026/03/0001 version 3", posted.Status, posted.Number, posted.Version)
	}
	if posted.PostedBy == nil || posted.PostedBy.Email != adminEmail || posted.PostedAt == nil {
		t.Errorf("posted by %v at %v, want the administrator and a time", posted.PostedBy, posted.PostedAt)
	}
	entry := posted.JournalEntry
	if entry == nil {
		t.Fatalf("journal entry missing; body %+v", posted)
	}
	if entry.EntryDate != "2026-03-10" || entry.SourceType != "SALES_INVOICE" || entry.SourceNumber != "INV/2026/03/0001" ||
		entry.Description != "Faktur Penjualan INV/2026/03/0001 - PT Sinar Jaya" {
		t.Errorf("entry = %s %s %s %q, want 2026-03-10 SALES_INVOICE INV/2026/03/0001 \"Faktur Penjualan INV/2026/03/0001 - PT Sinar Jaya\"",
			entry.EntryDate, entry.SourceType, entry.SourceNumber, entry.Description)
	}
	want := "1201 DEBIT IDR@1 13320000=13320000 - PO-77; " +
		"4101 CREDIT IDR@1 12000000=12000000 BPO Jasa Outsourcing Maret; " +
		"2101 CREDIT IDR@1 1320000=1320000 - -; "
	if got := entryLineSummary(entry.Lines); got != want {
		t.Errorf("entry lines = %s\nwant %s", got, want)
	}
	if again := readSubmittedInvoice(t, srv.URL, admin, submitted.ID); again.Status != "POSTED" {
		t.Errorf("read back status = %s, want POSTED", again.Status)
	}
}

func TestInvoiceNumbersRunWithoutGapsPerMonthOfTheInvoiceDate(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	april := submittedInvoiceOf(t, srv.URL, admin, w, "2026-04-01", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	march := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-31", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	// A reimbursement bears no PPN, so its journal has no PPN Keluaran line.
	reimb := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-15", invoiceLine(w.reimb, "1", "250000", nil))

	var numbers []string
	for _, inv := range []submittedInvoice{march, reimb, april} {
		posted := mustPostInvoice(t, srv.URL, admin, inv.ID, inv.Version)
		numbers = append(numbers, *posted.Number)
		if inv.ID == reimb.ID {
			want := "1201 DEBIT IDR@1 250000=250000 - -; 4102 CREDIT IDR@1 250000=250000 - Reimbursement Biaya; "
			if got := entryLineSummary(posted.JournalEntry.Lines); got != want {
				t.Errorf("reimbursement entry lines = %s\nwant %s", got, want)
			}
		}
	}

	if want := []string{"INV/2026/03/0001", "INV/2026/03/0002", "INV/2026/04/0001"}; !slices.Equal(numbers, want) {
		t.Errorf("numbers in posting order = %v, want %v", numbers, want)
	}
}

func TestARefusedPostingKeepsTheInvoiceSubmittedAndUsesNoNumber(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	refused := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-10", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	other := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-11", invoiceLine(w.reimb, "1", "500", nil))
	revenue := changeOf(w.revenue)
	revenue["is_active"] = false
	mustUpdate(t, srv.URL, admin, "/api/v1/accounts/"+w.revenue.ID, revenue)

	got := transitionInvoice(t, srv.URL, admin, "post", refused.ID, refused.Version).postingProblem(t)

	if want := []string{"lines.0.revenue_account_id ACCOUNT_NOT_POSTABLE"}; !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
	if still := readSubmittedInvoice(t, srv.URL, admin, refused.ID); still.Status != "SUBMITTED" || still.Version != refused.Version || still.Number != nil {
		t.Errorf("after a refused post = %s version %d number %v, want an unchanged SUBMITTED invoice", still.Status, still.Version, still.Number)
	}
	if posted := mustPostInvoice(t, srv.URL, admin, other.ID, other.Version); *posted.Number != "INV/2026/03/0001" {
		t.Errorf("next posted number = %s, want INV/2026/03/0001: the refused post used none", *posted.Number)
	}
}

func TestThePiutangUsahaMappingLocksOnceTheFirstInvoiceIsPosted(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	elsewhere := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1203", "name": "Piutang Usaha Lain", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES",
	})
	invoice := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-10", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); got.Locked {
		t.Fatalf("AR_TRADE before any posting = %+v, want unlocked", got)
	}

	mustPostInvoice(t, srv.URL, admin, invoice.ID, invoice.Version)

	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); !got.Locked {
		t.Errorf("AR_TRADE after the first posted invoice = %+v, want locked", got)
	}
	moved := mapAccount(t, srv.URL, admin, "AR_TRADE", elsewhere.ID, 1)
	if moved.status != http.StatusConflict || moved.problemCode(t) != "ACCOUNT_MAPPING_LOCKED" {
		t.Errorf("move AR_TRADE: status %d body %s, want 409 ACCOUNT_MAPPING_LOCKED", moved.status, moved.body)
	}
}

func TestPostingNeedsItsPermissionAndTheSubmittedVersion(t *testing.T) {
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newSubmitWorld(t, srv.URL, admin, "AR_TRADE", "PPN_OUT")
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000", &w.ppn)))

	if res := transitionInvoice(t, srv.URL, admin, "post", draft.ID, draft.Version); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("post a DRAFT: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	submitted := mustTransitionInvoice(t, srv.URL, admin, "submit", draft.ID, draft.Version)
	grantUser(t, pool, "penjualan@jsm.co.id", map[string][]string{"Penjualan": {"sales_invoice.read", "sales_invoice.submit"}})
	submitter := loginAs(t, srv.URL, "penjualan@jsm.co.id")
	if res := transitionInvoice(t, srv.URL, submitter, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post without sales_invoice.post: status %d body %s, want 403", res.status, res.body)
	}
	if res := transitionInvoice(t, srv.URL, admin, "post", submitted.ID, draft.Version); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("post an old version: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
}
