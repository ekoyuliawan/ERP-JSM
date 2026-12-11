package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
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

func TestVoidingAPostedJournalReversesItsEntryOnTheVoidDateAndNetsTheBooksToZero(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"manual_journal.read", "manual_journal.post"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	posted := postedRent(t, srv.URL, admin, w)

	if res := voidJournal(t, srv.URL, reviewer, posted.manualJournal, "2026-04-02", "Salah Akun"); res.status != http.StatusForbidden {
		t.Errorf("void with only manual_journal.post: status %d, want 403", res.status)
	}

	voided := mustVoidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-02", "  Salah Akun  ")

	if got := fmt.Sprintf("%s v%d %s %s %q", voided.Status, voided.Version, numberOf(voided.postedJournal), voided.VoidDate, voided.VoidReason); got != `VOIDED v4 JV/2026/03/0001 2026-04-02 "Salah Akun"` {
		t.Errorf("voided = %s", got)
	}
	if voided.VoidedBy == nil || voided.VoidedBy.Email != adminEmail || voided.VoidedAt == "" {
		t.Errorf("voided by %v at %q, want the admin and a time", voided.VoidedBy, voided.VoidedAt)
	}
	// The original entry stays as it was; the reversal swaps every side on the void date.
	if voided.JournalEntry == nil || voided.JournalEntry.ID != posted.JournalEntry.ID || voided.JournalEntry.EntryKind != "ORIGINAL" ||
		entryLineSummary(voided.JournalEntry.Lines) != entryLineSummary(posted.JournalEntry.Lines) {
		t.Errorf("original entry = %+v, want it unchanged", voided.JournalEntry)
	}
	reversal := voided.ReversalJournalEntry
	if reversal == nil {
		t.Fatalf("voided journal has no Jurnal Pembalik; body %+v", voided)
	}
	if got := fmt.Sprintf("%s %s %s %s %s", reversal.EntryDate, reversal.EntryKind, reversal.SourceType, reversal.SourceNumber, reversal.Description); got != "2026-04-02 REVERSAL MANUAL_JOURNAL JV/2026/03/0001 Salah Akun" {
		t.Errorf("reversal = %q", got)
	}
	if reversal.ReversesJournalEntryID != posted.JournalEntry.ID {
		t.Errorf("reversal reverses %q, want the original entry %q", reversal.ReversesJournalEntryID, posted.JournalEntry.ID)
	}
	wantLines := "6201 CREDIT IDR@1 1500000.5=1500000.5 BPO Sewa; " +
		"1101 DEBIT IDR@1 1000000=1000000 - -; " +
		"1101 DEBIT IDR@1 500000.5=500000.5 - -; "
	if got := entryLineSummary(reversal.Lines); got != wantLines {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantLines)
	}
	reread := decodeInto[voidedJournal](t, getManualJournal(t, srv.URL, admin, posted.ID))
	if reread.Status != "VOIDED" || reread.VoidReason != "Salah Akun" || reread.ReversalJournalEntry == nil || reread.ReversalJournalEntry.ID != reversal.ID {
		t.Errorf("re-read = %s %q reversal %+v, want the same voided journal", reread.Status, reread.VoidReason, reread.ReversalJournalEntry)
	}

	// A journal is voided once: a second void, fresh or stale, is a conflict.
	again := voidJournal(t, srv.URL, admin, voided.manualJournal, "2026-04-03", "Lagi")
	stale := voidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-03", "Lagi")
	for name, res := range map[string]response{"void again": again, "stale void": stale} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}

	// Across both dates the journal and its reversal cancel out.
	tb := mustTrialBalance(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30")
	wantRows := []string{"1101 0/0 1500000.5/1500000.5 0/0", "6201 0/0 1500000.5/1500000.5 0/0"}
	if !slices.Equal(tb.rows(), wantRows) || tb.Totals.String() != "0/0 3000001/3000001 0/0" {
		t.Errorf("trial balance = %v totals %s, want %v totals 0/0 3000001/3000001 0/0", tb.rows(), tb.Totals, wantRows)
	}
	ledger := mustGeneralLedger(t, srv.URL, admin, "account_id="+w.rent.ID+"&date_from=2026-03-01&date_to=2026-04-30")
	var kinds []string
	for _, l := range ledger.Items {
		kinds = append(kinds, l.EntryKind+" "+l.SourceNumber+" "+l.Side)
	}
	if strings.Join(kinds, "; ") != "ORIGINAL JV/2026/03/0001 DEBIT; REVERSAL JV/2026/03/0001 CREDIT" || ledger.ClosingBalance.String() != "0" {
		t.Errorf("rent ledger = %v closing %s, want the original then its reversal, closing 0", kinds, ledger.ClosingBalance)
	}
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

func TestOnlyAPostedJournalIsVoided(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Gaji",
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	submitted := mustTransitionJournal(t, srv.URL, admin, "submit", draft).manualJournal
	for name, j := range map[string]manualJournal{"a DRAFT": draft, "a SUBMITTED journal": submitted} {
		if res := voidJournal(t, srv.URL, admin, j, "2026-04-01", "Batal"); res.status != http.StatusConflict {
			t.Errorf("void %s: status %d body %s, want 409", name, res.status, res.body)
		}
	}
	if res := voidJournal(t, srv.URL, admin, manualJournal{ID: "0190f1d2-0000-7000-8000-000000000000", Version: 1}, "2026-04-01", "Batal"); res.status != http.StatusNotFound {
		t.Errorf("void of no journal: status %d, want 404", res.status)
	}
}
