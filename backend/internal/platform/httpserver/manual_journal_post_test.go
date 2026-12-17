package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

type journalEntryLine struct {
	Account      ref    `json:"account"`
	Side         string `json:"side"`
	CurrencyCode string `json:"currency_code"`
	ExchangeRate string `json:"exchange_rate"`
	AmountTx     string `json:"amount_tx"`
	AmountBase   string `json:"amount_base"`
	CostCenter   *ref   `json:"cost_center"`
	Memo         string `json:"memo"`
}

type journalEntry struct {
	ID           string             `json:"id"`
	EntryDate    string             `json:"entry_date"`
	EntryKind    string             `json:"entry_kind"`
	SourceType   string             `json:"source_type"`
	SourceNumber string             `json:"source_number"`
	Description  string             `json:"description"`
	Lines        []journalEntryLine `json:"lines"`
	// ReversesJournalEntryID is set on a REVERSAL only.
	ReversesJournalEntryID string `json:"reverses_journal_entry_id"`
}

type postedJournal struct {
	manualJournal
	PostedAt     string        `json:"posted_at"`
	PostedBy     *userRef      `json:"posted_by"`
	JournalEntry *journalEntry `json:"journal_entry"`
}

// entryLineSummary renders Journal Entry lines as "6201 DEBIT IDR@1 1500000.5=1500000.5 BPO Sewa; ...".
func entryLineSummary(lines []journalEntryLine) string {
	out := ""
	for _, l := range lines {
		cc := "-"
		if l.CostCenter != nil {
			cc = l.CostCenter.Code
		}
		memo := l.Memo
		if memo == "" {
			memo = "-"
		}
		out += fmt.Sprintf("%s %s %s@%s %s=%s %s %s; ", l.Account.Code, l.Side, l.CurrencyCode, l.ExchangeRate,
			l.AmountTx, l.AmountBase, cc, memo)
	}
	return out
}

// submittedDraft creates a balanced journal on date and submits it.
func submittedDraft(t *testing.T, baseURL string, cookie *http.Cookie, w world, date string) manualJournal {
	t.Helper()
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, baseURL, cookie, journalBody(date, "Gaji "+date,
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10"))))
	return decodeInto[submittedJournal](t, manualJournals.mustTransition(t, baseURL, cookie, "submit", draft.ID, draft.Version)).manualJournal
}

func numberOf(j postedJournal) string {
	if j.Number == nil {
		return "<none>"
	}
	return *j.Number
}

func TestAnAccountWithJournalEntryLinesKeepsItsTypeParentAndKind(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	expenses := createAccount(t, srv.URL, admin, map[string]any{
		"code": "6000", "name": "Beban", "account_type": "EXPENSE", "is_postable": false,
	})
	submitted := submittedDraft(t, srv.URL, admin, w, "2026-03-10")
	manualJournals.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version)

	changes := []struct {
		field string
		apply func(map[string]any)
	}{
		{"account_type", func(c map[string]any) { c["account_type"], c["report_line"] = "REVENUE", "REVENUE" }},
		{"parent_id", func(c map[string]any) { c["parent_id"] = expenses.ID }},
		{"is_postable", func(c map[string]any) { c["is_postable"] = false; delete(c, "report_line") }},
	}
	for i, tc := range changes {
		change := changeOf(w.salaries)
		tc.apply(change)
		res := updateAccount(t, srv.URL, admin, w.salaries.ID, change)
		if got := res.invalidFields(t); !slices.Equal(got, []string{tc.field}) {
			t.Errorf("change %s of posted 6101: invalid fields %v, want just %s", tc.field, got, tc.field)
		}

		// The same change to an Account nothing was posted to is still allowed.
		unposted := createAccount(t, srv.URL, admin, map[string]any{
			"code": fmt.Sprintf("610%d", i+2), "name": "Beban Lain", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
		})
		change = changeOf(unposted)
		tc.apply(change)
		if res := updateAccount(t, srv.URL, admin, unposted.ID, change); res.status != http.StatusOK {
			t.Errorf("change %s of unposted %s: status %d body %s, want 200", tc.field, unposted.Code, res.status, res.body)
		}
	}

	rename := changeOf(w.salaries)
	rename["name"] = "Beban Gaji Karyawan"
	if res := updateAccount(t, srv.URL, admin, w.salaries.ID, rename); res.status != http.StatusOK {
		t.Errorf("rename posted 6101: status %d body %s, want 200", res.status, res.body)
	}
}
