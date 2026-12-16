package httpserver_test

import (
	"net/http"
	"slices"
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

func voidJournal(t *testing.T, baseURL string, cookie *http.Cookie, j manualJournal, date, reason string) response {
	t.Helper()
	body := map[string]any{"version": j.Version, "void_date": date, "reason": reason}
	return call(t, http.MethodPost, baseURL+"/api/v1/manual-journals/"+j.ID+"/void", body, cookie)
}

func mustVoidJournal(t *testing.T, baseURL string, cookie *http.Cookie, j manualJournal, date, reason string) voidedJournal {
	t.Helper()
	res := voidJournal(t, baseURL, cookie, j, date, reason)
	if res.status != http.StatusOK {
		t.Fatalf("void %s: status %d, want 200; body %s", j.DraftCode, res.status, res.body)
	}
	return decodeInto[voidedJournal](t, res)
}

// postedRent posts 1.500.000,50 of BPO rent paid in cash on 31 March 2026 as JV/2026/03/0001.
func postedRent(t *testing.T, baseURL string, cookie *http.Cookie, w journalWorld) postedJournal {
	t.Helper()
	rent := withCostCenter(line(w.rent, "DEBIT", "1500000.5"), w.bpo)
	rent["memo"] = "Sewa"
	draft := createManualJournal(t, baseURL, cookie, journalBody("2026-03-31", "Sewa Maret",
		rent, line(w.cash, "CREDIT", "1000000"), line(w.cash, "CREDIT", "500000.50")))
	return mustPostJournal(t, baseURL, cookie, mustTransitionJournal(t, baseURL, cookie, "submit", draft).manualJournal)
}

func TestAVoidNeedsAReasonAndAnOpenPeriodOnOrAfterTheJournalButNotItsActiveAccounts(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	posted := postedRent(t, srv.URL, admin, w)
	// March, the original's period, closes: a void still reverses it in April.
	for _, p := range w.year.Periods[:3] {
		mustTransition(t, srv.URL, admin, "close", p)
	}

	cases := map[string]struct {
		date, reason string
		code         string
		fields       []string
	}{
		"no reason":            {"2026-04-02", "   ", "VALIDATION_FAILED", []string{"reason"}},
		"before the journal":   {"2026-03-30", "Salah Akun", "VALIDATION_FAILED", []string{"void_date"}},
		"in the closed period": {"2026-03-31", "Salah Akun", "FISCAL_PERIOD_CLOSED", []string{"void_date FISCAL_PERIOD_CLOSED"}},
		"in no period":         {"2027-01-04", "Salah Akun", "FISCAL_PERIOD_CLOSED", []string{"void_date FISCAL_PERIOD_CLOSED"}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			res := voidJournal(t, srv.URL, admin, posted.manualJournal, tc.date, tc.reason)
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
			after := decodeInto[manualJournal](t, getManualJournal(t, srv.URL, admin, posted.ID))
			if after.Status != "POSTED" || after.Version != posted.Version {
				t.Errorf("after the rejected void: %s version %d, want it POSTED and unchanged", after.Status, after.Version)
			}
		})
	}

	// The rent Account and the BPO Cost Center are now inactive: a void still reverses them.
	change := changeOf(w.rent)
	change["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, w.rent.ID, change); res.status != http.StatusOK {
		t.Fatalf("deactivate 6201: status %d body %s", res.status, res.body)
	}
	if res := updateCostCenter(t, srv.URL, admin, w.bpo.ID, map[string]any{"name": w.bpo.Name, "is_active": false, "version": w.bpo.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate BPO: status %d body %s", res.status, res.body)
	}
	voided := mustVoidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-01", "Salah Akun")
	if voided.Status != "VOIDED" || voided.ReversalJournalEntry == nil || voided.ReversalJournalEntry.EntryDate != "2026-04-01" {
		t.Errorf("voided = %s reversal %+v, want VOIDED with a reversal on 2026-04-01", voided.Status, voided.ReversalJournalEntry)
	}
}
