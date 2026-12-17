package httpserver_test

import (
	"net/http"
	"testing"
)

type voidedJournal struct {
	postedJournal
	VoidedAt             string        `json:"voided_at"`
	VoidedBy             *userRef      `json:"voided_by"`
	VoidDate             string        `json:"void_date"`
	VoidReason           string        `json:"void_reason"`
	ReversalJournalEntry *journalEntry `json:"reversal_journal_entry"`
}

// postedRent posts 1.500.000,50 of BPO rent paid in cash on 31 March 2026 as JV/2026/03/0001.
func postedRent(t *testing.T, baseURL string, cookie *http.Cookie, w world) postedJournal {
	t.Helper()
	rent := withCostCenter(line(w.rent, "DEBIT", "1500000.5"), w.bpo)
	rent["memo"] = "Sewa"
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody("2026-03-31", "Sewa Maret",
		rent, line(w.cash, "CREDIT", "1000000"), line(w.cash, "CREDIT", "500000.50"))))
	return decodeInto[postedJournal](t, manualJournals.mustSubmitAndPost(t, baseURL, cookie, draft.ID, draft.Version))
}

// What a void needs (a reason, a date on or after the journal in an open Fiscal Period) and what
// it does not (active Accounts and Cost Centers) is proven for every Source Document by
// internal/app's suite; this test proves each refusal reaches the client with its problem code.
func TestAManualJournalVoidIsRefusedWithItsProblemCode(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	posted := postedRent(t, srv.URL, admin, w)
	for _, p := range w.year.Periods[:3] {
		mustTransition(t, srv.URL, admin, "close", p)
	}

	cases := map[string]voidRefusal{
		"no reason":            {"2026-04-02", "   ", "VALIDATION_FAILED", []string{"reason"}},
		"in the closed period": {"2026-03-31", "Salah Akun", "FISCAL_PERIOD_CLOSED", []string{"void_date FISCAL_PERIOD_CLOSED"}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			manualJournals.mustRefuseVoid(t, srv.URL, admin, posted.ID, posted.Version, tc)
		})
	}
}
