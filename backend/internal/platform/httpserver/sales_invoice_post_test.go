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

// submittedInvoiceOf creates a draft of lines dated date and submits it.
func submittedInvoiceOf(t *testing.T, baseURL string, cookie *http.Cookie, w world, date string, lines ...map[string]any) submittedInvoice {
	t.Helper()
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, baseURL, cookie, w.invoiceBody(date, "2026-12-31", lines...)))
	return decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, baseURL, cookie, "submit", draft.ID, draft.Version))
}

func TestInvoiceNumbersRunWithoutGapsPerMonthOfTheInvoiceDate(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := createAccount(t, srv.URL, admin, map[string]any{"code": "4102", "name": "Pendapatan Fee Manajemen", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	reimbursement := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})
	april := submittedInvoiceOf(t, srv.URL, admin, w, "2026-04-01", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	march := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-31", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	// A reimbursement bears no PPN, so its journal has no PPN Keluaran line.
	reimb := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-15", invoiceLine(reimbursement, "1", "250000", nil))

	var numbers []string
	for _, inv := range []submittedInvoice{march, reimb, april} {
		posted := decodeInto[postedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", inv.ID, inv.Version))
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
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	elsewhere := createAccount(t, srv.URL, admin, map[string]any{
		"code": "1203", "name": "Piutang Usaha Lain", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES",
	})
	invoice := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-10", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); got.Locked {
		t.Fatalf("AR_TRADE before any posting = %+v, want unlocked", got)
	}

	salesInvoices.mustTransition(t, srv.URL, admin, "post", invoice.ID, invoice.Version)

	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); !got.Locked {
		t.Errorf("AR_TRADE after the first posted invoice = %+v, want locked", got)
	}
	moved := mapAccount(t, srv.URL, admin, "AR_TRADE", elsewhere.ID, 1)
	if moved.status != http.StatusConflict || moved.problemCode(t) != "ACCOUNT_MAPPING_LOCKED" {
		t.Errorf("move AR_TRADE: status %d body %s, want 409 ACCOUNT_MAPPING_LOCKED", moved.status, moved.body)
	}
}

func TestTheInvoiceHeaderTotalsAreWhatItsPostingJournals(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	// Each line is rounded on its own: three PPN of 0,0072 are 0,03, where their sum rounds to
	// 0,02 (api/tax-vectors.json).
	submitted := submittedInvoiceOf(t, srv.URL, admin, w, "2026-03-10",
		invoiceLine(w.jasa, "1", "100001", &w.ppn),
		invoiceLine(w.jasa, "1", "0.06", &w.ppn),
		invoiceLine(w.jasa, "1", "0.06", &w.ppn),
		invoiceLine(w.jasa, "1", "0.06", &w.ppn),
	)

	posted := decodeInto[postedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version))

	if posted.Subtotal != "100001.18" || posted.TotalDPP != "91667.76" || posted.TotalPPN != "11000.14" || posted.Total != "111001.32" {
		t.Errorf("header totals = %s %s %s %s, want 100001.18 91667.76 11000.14 111001.32",
			posted.Subtotal, posted.TotalDPP, posted.TotalPPN, posted.Total)
	}
	var receivable, outputVAT string
	for _, l := range posted.JournalEntry.Lines {
		switch l.Account.Code {
		case "1201":
			receivable = l.AmountTx
		case "2101":
			outputVAT = l.AmountTx
		}
	}
	if receivable != posted.Total || outputVAT != posted.TotalPPN {
		t.Errorf("journal Piutang Usaha %s and PPN Keluaran %s, want the header's Total %s and Total PPN %s",
			receivable, outputVAT, posted.Total, posted.TotalPPN)
	}
}
