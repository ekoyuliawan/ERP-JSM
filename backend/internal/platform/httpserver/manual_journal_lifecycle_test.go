package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// The lifecycle itself (every action from every status, rejections, numbering given back,
// concurrent posts) is proven once for every Source Document by internal/app's suite. This
// smoke test proves the Manual Journal's HTTP API drives it: who acted, the official number,
// the Journal Entry and its Jurnal Pembalik as the API shows them, and the problems it maps.
func TestAManualJournalRunsItsLifecycleOverHTTP(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"manual_journal.read", "manual_journal.submit"}})
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"manual_journal.read", "manual_journal.post"}})
	srv := w.srv
	admin := w.admin
	accountant := loginAs(t, srv.URL, "akuntan@jsm.co.id")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	rentLine := withCostCenter(line(w.rent, "DEBIT", "1500000.5"), w.bpo)
	rentLine["memo"] = "Sewa"
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-31", "Sewa Maret",
		rentLine, line(w.cash, "CREDIT", "1000000"), line(w.cash, "CREDIT", "500000.50"))))

	// Segregation of duties: each action needs its own permission, not a sibling one.
	for name, res := range map[string]response{
		"submit with only manual_journal.post": manualJournals.transition(t, srv.URL, reviewer, "submit", draft.ID, draft.Version),
	} {
		if res.status != http.StatusForbidden {
			t.Errorf("%s: status %d, want 403", name, res.status)
		}
	}
	submitted := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", draft.ID, draft.Version))
	if submitted.Status != "SUBMITTED" || submitted.Version != 2 || submitted.SubmittedBy == nil || submitted.SubmittedBy.Email != "akuntan@jsm.co.id" {
		t.Errorf("submitted = %s version %d by %v, want SUBMITTED version 2 by the accountant", submitted.Status, submitted.Version, submitted.SubmittedBy)
	}
	if res := manualJournals.transition(t, srv.URL, accountant, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only manual_journal.submit: status %d, want 403", res.status)
	}
	edit := manualJournals.update(t, srv.URL, admin, draft.ID, submitted.Version, journalBody("2026-03-31", "Ubah"))
	remove := manualJournals.remove(t, srv.URL, admin, draft.ID, submitted.Version)
	for name, res := range map[string]response{"edit": edit, "delete": remove} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s of a SUBMITTED journal: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}
	if listed := listManualJournals(t, srv.URL, admin, "?status=SUBMITTED"); listed.Total != 1 || listed.Items[0].ID != draft.ID {
		t.Errorf("SUBMITTED list = %s, want the submitted journal", journalDates(listed.Items))
	}
	withdrawn := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "return-to-draft", submitted.ID, submitted.Version))
	if withdrawn.Status != "DRAFT" || withdrawn.Version != 3 || withdrawn.UpdatedBy.Email != "akuntan@jsm.co.id" {
		t.Errorf("withdrawn = %s version %d by %s, want a DRAFT at version 3 the accountant withdrew", withdrawn.Status, withdrawn.Version, withdrawn.UpdatedBy.Email)
	}
	resubmittedOnce := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", withdrawn.ID, withdrawn.Version))
	rejected := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, reviewer, "return-to-draft", resubmittedOnce.ID, resubmittedOnce.Version))
	if rejected.Status != "DRAFT" || rejected.SubmittedBy != nil || rejected.UpdatedBy.Email != "pemeriksa@jsm.co.id" {
		t.Errorf("returned = %s submitted by %v updated by %s, want a DRAFT the reviewer sent back", rejected.Status, rejected.SubmittedBy, rejected.UpdatedBy.Email)
	}
	resubmitted := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", rejected.ID, rejected.Version))

	posted := decodeInto[postedJournal](t, manualJournals.mustTransition(t, srv.URL, reviewer, "post", resubmitted.ID, resubmitted.Version))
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
	if res := manualJournals.transition(t, srv.URL, reviewer, "post", resubmitted.ID, resubmitted.Version); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("post again: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	if listed := listManualJournals(t, srv.URL, admin, "?status=POSTED"); listed.Total != 1 || listed.Items[0].Number == nil || *listed.Items[0].Number != "JV/2026/03/0001" {
		t.Errorf("POSTED list = %s, want the journal as JV/2026/03/0001", journalDates(listed.Items))
	}
	if res := manualJournals.void(t, srv.URL, reviewer, posted.ID, posted.Version, "2026-04-02", "Salah Akun"); res.status != http.StatusForbidden {
		t.Errorf("void with only manual_journal.post: status %d, want 403", res.status)
	}

	voided := decodeInto[voidedJournal](t, manualJournals.mustVoid(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-02", "  Salah Akun  "))
	if got := fmt.Sprintf("%s v%d %s %q", voided.Status, voided.Version, voided.VoidDate, voided.VoidReason); got != `VOIDED v8 2026-04-02 "Salah Akun"` {
		t.Errorf("voided = %s", got)
	}
	if voided.VoidedBy == nil || voided.VoidedBy.Email != adminEmail || voided.VoidedAt == "" {
		t.Errorf("voided by %v at %q, want the admin and a time", voided.VoidedBy, voided.VoidedAt)
	}
	if voided.JournalEntry == nil || voided.JournalEntry.ID != entry.ID || voided.JournalEntry.EntryKind != "ORIGINAL" ||
		entryLineSummary(voided.JournalEntry.Lines) != wantLines {
		t.Errorf("original entry after void = %+v, want it unchanged", voided.JournalEntry)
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
	if want := []string{"1101 0/0 1500000.5/1500000.5 0/0", "6201 0/0 1500000.5/1500000.5 0/0"}; !slices.Equal(tb.rows(), want) || tb.Totals.String() != "0/0 3000001/3000001 0/0" {
		t.Errorf("trial balance = %v totals %s, want the journal and its reversal to cancel out: %v totals 0/0 3000001/3000001 0/0", tb.rows(), tb.Totals, want)
	}
	ledger := mustGeneralLedger(t, srv.URL, admin, "account_id="+w.rent.ID+"&date_from=2026-03-01&date_to=2026-04-30")
	var kinds []string
	for _, l := range ledger.Items {
		kinds = append(kinds, l.EntryKind+" "+l.SourceNumber+" "+l.Side)
	}
	if strings.Join(kinds, "; ") != "ORIGINAL JV/2026/03/0001 DEBIT; REVERSAL JV/2026/03/0001 CREDIT" || ledger.ClosingBalance.String() != "0" {
		t.Errorf("rent ledger = %v closing %s, want the original then its reversal, closing 0", kinds, ledger.ClosingBalance)
	}
	reread := decodeInto[voidedJournal](t, manualJournals.get(t, srv.URL, admin, draft.ID))
	if reread.Status != "VOIDED" || numberOf(reread.postedJournal) != "JV/2026/03/0001" || reread.ReversalJournalEntry == nil || reread.ReversalJournalEntry.ID != reversal.ID {
		t.Errorf("re-read = %s %s reversal %+v, want the same voided journal", reread.Status, numberOf(reread.postedJournal), reread.ReversalJournalEntry)
	}

	if res := manualJournals.void(t, srv.URL, admin, "0190f1d2-0000-7000-8000-000000000000", 1, "2026-04-01", "Batal"); res.status != http.StatusNotFound {
		t.Errorf("void of no journal: status %d, want 404", res.status)
	}
}
