package httpserver_test

import (
	"fmt"
	"net/http"
	"testing"
)

// The lifecycle itself (every action from every status, versions, rejections, numbering, the
// Jurnal Pembalik's lines) is proven once for every Source Document by internal/app's suite.
// This smoke test proves the Manual Journal's HTTP API drives it: the permission each action
// needs, who acted, the official number, and the Journal Entry and its Jurnal Pembalik as the
// API shows them.
func TestAManualJournalRunsItsLifecycleOverHTTP(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"manual_journal.read", "manual_journal.submit"}})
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
	submitted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", draft.ID, draft.Version))
	if submitted.Status != "SUBMITTED" || submitted.Trail.SubmittedBy == nil || submitted.Trail.SubmittedBy.Email != "akuntan@jsm.co.id" || submitted.Trail.SubmittedAt == nil {
		t.Errorf("submitted = %s by %v at %v, want SUBMITTED by the accountant", submitted.Status, submitted.Trail.SubmittedBy, submitted.Trail.SubmittedAt)
	}
	if res := manualJournals.transition(t, srv.URL, accountant, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only manual_journal.submit: status %d, want 403", res.status)
	}
	if listed := listManualJournals(t, srv.URL, admin, "?status=SUBMITTED"); listed.Total != 1 || listed.Items[0].ID != draft.ID {
		t.Errorf("SUBMITTED list = %s, want the submitted journal", journalDates(listed.Items))
	}
	withdrawn := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "return-to-draft", submitted.ID, submitted.Version))
	if withdrawn.Status != "DRAFT" || withdrawn.Trail.UpdatedBy.Email != "akuntan@jsm.co.id" {
		t.Errorf("withdrawn = %s by %s, want a DRAFT the accountant withdrew", withdrawn.Status, withdrawn.Trail.UpdatedBy.Email)
	}
	resubmittedOnce := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", withdrawn.ID, withdrawn.Version))
	rejected := decodeInto[manualJournal](t, manualJournals.must(t, http.StatusOK, "return", manualJournals.returnToDraft(t, srv.URL, reviewer, resubmittedOnce.ID, resubmittedOnce.Version, "Salah akun")))
	if rejected.Status != "DRAFT" || rejected.Trail.SubmittedBy != nil || rejected.Trail.UpdatedBy.Email != "pemeriksa@jsm.co.id" {
		t.Errorf("returned = %s submitted by %v updated by %s, want a DRAFT the reviewer sent back", rejected.Status, rejected.Trail.SubmittedBy, rejected.Trail.UpdatedBy.Email)
	}
	resubmitted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, accountant, "submit", rejected.ID, rejected.Version))

	posted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, reviewer, "post", resubmitted.ID, resubmitted.Version))
	if posted.Status != "POSTED" || numberOf(posted) != "JV/2026/03/0001" || posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.PostedAt == nil {
		t.Errorf("posted = %s %s by %v at %v, want POSTED as JV/2026/03/0001 by the reviewer", posted.Status, numberOf(posted), posted.Trail.PostedBy, posted.Trail.PostedAt)
	}
	entry := posted.Trail.JournalEntry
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
	if listed := listManualJournals(t, srv.URL, admin, "?status=POSTED"); listed.Total != 1 || listed.Items[0].Number == nil || *listed.Items[0].Number != "JV/2026/03/0001" {
		t.Errorf("POSTED list = %s, want the journal as JV/2026/03/0001", journalDates(listed.Items))
	}
	if res := manualJournals.void(t, srv.URL, reviewer, posted.ID, posted.Version, "2026-04-02", "Salah Akun"); res.status != http.StatusForbidden {
		t.Errorf("void with only manual_journal.post: status %d, want 403", res.status)
	}

	voided := decodeInto[manualJournal](t, manualJournals.mustVoid(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-02", "  Salah Akun  "))
	if got := fmt.Sprintf("%s %s %q", voided.Status, valueOf(voided.Trail.VoidDate), valueOf(voided.Trail.VoidReason)); got != `VOIDED 2026-04-02 "Salah Akun"` {
		t.Errorf("voided = %s", got)
	}
	if voided.Trail.VoidedBy == nil || voided.Trail.VoidedBy.Email != adminEmail || voided.Trail.VoidedAt == nil {
		t.Errorf("voided by %v at %v, want the admin and a time", voided.Trail.VoidedBy, voided.Trail.VoidedAt)
	}
	if voided.Trail.JournalEntry == nil || voided.Trail.JournalEntry.ID != entry.ID {
		t.Errorf("original entry after void = %+v, want %s still shown", voided.Trail.JournalEntry, entry.ID)
	}
	reversal := voided.Trail.ReversalJournalEntry
	if reversal == nil {
		t.Fatalf("voided journal has no Jurnal Pembalik; body %+v", voided)
	}
	if got := fmt.Sprintf("%s %s %s %s", reversal.EntryDate, reversal.EntryKind, reversal.SourceNumber, reversal.Description); got != "2026-04-02 REVERSAL JV/2026/03/0001 Salah Akun" || reversal.ReversesJournalEntryID != entry.ID {
		t.Errorf("reversal = %q reversing %s, want the REVERSAL of %s", got, reversal.ReversesJournalEntryID, entry.ID)
	}
	if len(reversal.Lines) != len(entry.Lines) {
		t.Errorf("reversal has %d lines, want one per original line (%d)", len(reversal.Lines), len(entry.Lines))
	}
	reread := decodeInto[manualJournal](t, manualJournals.get(t, srv.URL, admin, draft.ID))
	if reread.Status != "VOIDED" || numberOf(reread) != "JV/2026/03/0001" || reread.Trail.ReversalJournalEntry == nil || reread.Trail.ReversalJournalEntry.ID != reversal.ID {
		t.Errorf("re-read = %s %s reversal %+v, want the same voided journal", reread.Status, numberOf(reread), reread.Trail.ReversalJournalEntry)
	}

	if res := manualJournals.void(t, srv.URL, admin, "0190f1d2-0000-7000-8000-000000000000", 1, "2026-04-01", "Batal"); res.status != http.StatusNotFound {
		t.Errorf("void of no journal: status %d, want 404", res.status)
	}
}
