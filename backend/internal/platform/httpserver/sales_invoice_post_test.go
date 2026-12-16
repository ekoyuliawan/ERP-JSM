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
