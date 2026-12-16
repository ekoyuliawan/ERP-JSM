package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

// The lifecycle itself (every action from every status, rejections, numbering given back,
// concurrent posts) is proven once for every Source Document by internal/app's suite. This
// smoke test proves the Manual Journal's HTTP API drives it: who acted, the official number,
// the Journal Entry and its Jurnal Pembalik as the API shows them, and the problems it maps.
func TestAManualJournalRunsItsLifecycleOverHTTP(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"manual_journal.read", "manual_journal.submit"}})
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"manual_journal.read", "manual_journal.post"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	accountant := loginAs(t, srv.URL, "akuntan@jsm.co.id")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	rentLine := withCostCenter(line(w.rent, "DEBIT", "1500000.5"), w.bpo)
	rentLine["memo"] = "Sewa"
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Sewa Maret",
		rentLine, line(w.cash, "CREDIT", "1000000"), line(w.cash, "CREDIT", "500000.50")))

	submitted := mustTransitionJournal(t, srv.URL, accountant, "submit", draft)
	if submitted.Status != "SUBMITTED" || submitted.Version != 2 || submitted.SubmittedBy == nil || submitted.SubmittedBy.Email != "akuntan@jsm.co.id" {
		t.Errorf("submitted = %s version %d by %v, want SUBMITTED version 2 by the accountant", submitted.Status, submitted.Version, submitted.SubmittedBy)
	}
	rejected := mustTransitionJournal(t, srv.URL, reviewer, "return-to-draft", submitted.manualJournal)
	if rejected.Status != "DRAFT" || rejected.SubmittedBy != nil || rejected.UpdatedBy.Email != "pemeriksa@jsm.co.id" {
		t.Errorf("returned = %s submitted by %v updated by %s, want a DRAFT the reviewer sent back", rejected.Status, rejected.SubmittedBy, rejected.UpdatedBy.Email)
	}
	resubmitted := mustTransitionJournal(t, srv.URL, accountant, "submit", rejected.manualJournal)

	posted := mustPostJournal(t, srv.URL, reviewer, resubmitted.manualJournal)
	if posted.Status != "POSTED" || numberOf(posted) != "JV/2026/03/0001" || posted.PostedBy == nil || posted.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.PostedAt == "" {
		t.Errorf("posted = %s %s by %v at %q, want POSTED as JV/2026/03/0001 by the reviewer", posted.Status, numberOf(posted), posted.PostedBy, posted.PostedAt)
	}
	entry := posted.JournalEntry
	if entry == nil {
		t.Fatalf("posted journal has no Journal Entry; body %+v", posted)
	}
	if got := fmt.Sprintf("%s %s %s %s %s", entry.EntryDate, entry.EntryKind, entry.SourceType, entry.SourceNumber, entry.Description); got != "2026-03-31 ORIGINAL MANUAL_JOURNAL JV/2026/03/0001 Sewa Maret" {
		t.Errorf("entry = %q", got)
	}
	wantLines := "6201 DEBIT IDR@1 1500000.5=1500000.5 BPO Sewa; " +
		"1101 CREDIT IDR@1 1000000=1000000 - -; " +
		"1101 CREDIT IDR@1 500000.5=500000.5 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, wantLines)
	}
	if res := transitionJournal(t, srv.URL, reviewer, "post", resubmitted.manualJournal); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("post again: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}

	voided := mustVoidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-02", "  Salah Akun  ")
	if got := fmt.Sprintf("%s v%d %s %q", voided.Status, voided.Version, voided.VoidDate, voided.VoidReason); got != `VOIDED v6 2026-04-02 "Salah Akun"` {
		t.Errorf("voided = %s", got)
	}
	if voided.VoidedBy == nil || voided.VoidedBy.Email != adminEmail || voided.VoidedAt == "" {
		t.Errorf("voided by %v at %q, want the admin and a time", voided.VoidedBy, voided.VoidedAt)
	}
	reversal := voided.ReversalJournalEntry
	if reversal == nil {
		t.Fatalf("voided journal has no Jurnal Pembalik; body %+v", voided)
	}
	if got := fmt.Sprintf("%s %s %s %s", reversal.EntryDate, reversal.EntryKind, reversal.SourceNumber, reversal.Description); got != "2026-04-02 REVERSAL JV/2026/03/0001 Salah Akun" || reversal.ReversesJournalEntryID != entry.ID {
		t.Errorf("reversal = %q reversing %s, want the REVERSAL of %s", got, reversal.ReversesJournalEntryID, entry.ID)
	}
	wantReversed := "6201 CREDIT IDR@1 1500000.5=1500000.5 BPO Sewa; " +
		"1101 DEBIT IDR@1 1000000=1000000 - -; " +
		"1101 DEBIT IDR@1 500000.5=500000.5 - -; "
	if got := entryLineSummary(reversal.Lines); got != wantReversed {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantReversed)
	}
	tb := mustTrialBalance(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30")
	if want := []string{"1101 0/0 1500000.5/1500000.5 0/0", "6201 0/0 1500000.5/1500000.5 0/0"}; !slices.Equal(tb.rows(), want) {
		t.Errorf("trial balance = %v, want the journal and its reversal to cancel out: %v", tb.rows(), want)
	}

	if res := voidJournal(t, srv.URL, admin, manualJournal{ID: "0190f1d2-0000-7000-8000-000000000000", Version: 1}, "2026-04-01", "Batal"); res.status != http.StatusNotFound {
		t.Errorf("void of no journal: status %d, want 404", res.status)
	}
}
