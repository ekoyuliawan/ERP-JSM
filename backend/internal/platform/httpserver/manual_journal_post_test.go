package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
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
func submittedDraft(t *testing.T, baseURL string, cookie *http.Cookie, w journalWorld, date string) manualJournal {
	t.Helper()
	draft := createManualJournal(t, baseURL, cookie, journalBody(date, "Gaji "+date,
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	return mustTransitionJournal(t, baseURL, cookie, "submit", draft).manualJournal
}

func mustPostJournal(t *testing.T, baseURL string, cookie *http.Cookie, j manualJournal) postedJournal {
	t.Helper()
	res := transitionJournal(t, baseURL, cookie, "post", j)
	if res.status != http.StatusOK {
		t.Fatalf("post %s: status %d, want 200; body %s", j.DraftCode, res.status, res.body)
	}
	return decodeInto[postedJournal](t, res)
}

func numberOf(j postedJournal) string {
	if j.Number == nil {
		return "<none>"
	}
	return *j.Number
}

func TestPostingASubmittedJournalNumbersItAndWritesItsJournalEntry(t *testing.T) {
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

	if res := transitionJournal(t, srv.URL, reviewer, "post", draft); res.status != http.StatusConflict {
		t.Errorf("post a DRAFT: status %d body %s, want 409", res.status, res.body)
	}
	submitted := mustTransitionJournal(t, srv.URL, admin, "submit", draft).manualJournal
	if res := transitionJournal(t, srv.URL, accountant, "post", submitted); res.status != http.StatusForbidden {
		t.Errorf("post with only manual_journal.submit: status %d, want 403", res.status)
	}

	posted := mustPostJournal(t, srv.URL, reviewer, submitted)

	if posted.Status != "POSTED" || posted.Version != 3 || numberOf(posted) != "JV/2026/03/0001" {
		t.Errorf("posted = %s version %d number %s, want POSTED, version 3, JV/2026/03/0001",
			posted.Status, posted.Version, numberOf(posted))
	}
	if posted.PostedBy == nil || posted.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.PostedAt == "" {
		t.Errorf("posted by %v at %q, want the reviewer and a time", posted.PostedBy, posted.PostedAt)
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
	reread := decodeInto[postedJournal](t, getManualJournal(t, srv.URL, admin, draft.ID))
	if numberOf(reread) != "JV/2026/03/0001" || reread.JournalEntry == nil || reread.JournalEntry.ID != entry.ID {
		t.Errorf("re-read = number %s entry %+v, want the same number and Journal Entry", numberOf(reread), reread.JournalEntry)
	}

	// A POSTED journal is final: no second post, no edit, no delete, no return to draft.
	stale := transitionJournal(t, srv.URL, reviewer, "post", submitted)
	again := transitionJournal(t, srv.URL, reviewer, "post", posted.manualJournal)
	back := transitionJournal(t, srv.URL, reviewer, "return-to-draft", posted.manualJournal)
	edit := putManualJournal(t, srv.URL, admin, draft.ID, posted.Version, journalBody("2026-03-31", "Ubah"))
	remove := deleteManualJournal(t, srv.URL, admin, draft.ID, posted.Version)
	for name, res := range map[string]response{"stale post": stale, "post again": again, "return to draft": back, "edit": edit, "delete": remove} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s of a POSTED journal: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}

	// Numbers run per month of the journal date, whatever the order they are posted in.
	april := mustPostJournal(t, srv.URL, admin, submittedDraft(t, srv.URL, admin, w, "2026-04-01"))
	march := mustPostJournal(t, srv.URL, admin, submittedDraft(t, srv.URL, admin, w, "2026-03-01"))
	if numberOf(april) != "JV/2026/04/0001" || numberOf(march) != "JV/2026/03/0002" {
		t.Errorf("numbers = %s, %s, want JV/2026/04/0001, JV/2026/03/0002", numberOf(april), numberOf(march))
	}
	page := listManualJournals(t, srv.URL, admin, "?status=POSTED")
	var numbers []string
	for _, j := range page.Items {
		if j.Number != nil {
			numbers = append(numbers, *j.Number)
		}
	}
	if strings.Join(numbers, ",") != "JV/2026/04/0001,JV/2026/03/0001,JV/2026/03/0002" {
		t.Errorf("posted list numbers = %v", numbers)
	}
}

func TestPostChecksEveryRuleAgainAndConsumesNoNumberWhenRejected(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	overtime := createAccount(t, srv.URL, admin, map[string]any{
		"code": "6102", "name": "Beban Lembur", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
	})
	withOvertime := mustTransitionJournal(t, srv.URL, admin, "submit", createManualJournal(t, srv.URL, admin,
		journalBody("2026-02-20", "Lembur", line(overtime, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))).manualJournal

	// Since it was submitted, 6102 was deactivated. (Its period cannot have closed since: a
	// period refuses to close over a journal awaiting posting.)
	change := changeOf(overtime)
	change["is_active"] = false
	deactivated := updateAccount(t, srv.URL, admin, overtime.ID, change)
	if deactivated.status != http.StatusOK {
		t.Fatalf("deactivate 6102: status %d body %s", deactivated.status, deactivated.body)
	}

	cases := map[string]struct {
		journal manualJournal
		want    postingProblem
	}{
		"account deactivated since submit": {withOvertime, postingProblem{"ACCOUNT_NOT_POSTABLE", []string{
			"lines.0.account_id ACCOUNT_NOT_POSTABLE",
		}}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			res := transitionJournal(t, srv.URL, admin, "post", tc.journal)
			if res.status != http.StatusUnprocessableEntity {
				t.Fatalf("status %d body %s, want 422", res.status, res.body)
			}
			if got := res.postingProblem(t); got.code != tc.want.code || !slices.Equal(got.fields, tc.want.fields) {
				t.Errorf("problem = %+v, want %+v", got, tc.want)
			}
			after := decodeInto[manualJournal](t, getManualJournal(t, srv.URL, admin, tc.journal.ID))
			if after.Status != "SUBMITTED" || after.Version != tc.journal.Version || after.Number != nil {
				t.Errorf("after the rejected post: %s version %d number %v, want it SUBMITTED and unchanged",
					after.Status, after.Version, after.Number)
			}
		})
	}

	// The rejected post used up no number: the first February number is still free.
	change["is_active"] = true
	change["version"] = deactivated.account(t).Version
	if res := updateAccount(t, srv.URL, admin, overtime.ID, change); res.status != http.StatusOK {
		t.Fatalf("reactivate 6102: status %d body %s", res.status, res.body)
	}
	reread := decodeInto[manualJournal](t, getManualJournal(t, srv.URL, admin, withOvertime.ID))
	if got := numberOf(mustPostJournal(t, srv.URL, admin, reread)); got != "JV/2026/02/0001" {
		t.Errorf("first February number = %s, want JV/2026/02/0001", got)
	}
}

func TestConcurrentPostsPostAJournalOnceAndNumberAMonthWithoutGaps(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)

	same := submittedDraft(t, srv.URL, admin, w, "2026-05-02")
	statuses := make([]int, 2)
	var wg sync.WaitGroup
	for i := range statuses {
		wg.Go(func() { statuses[i] = transitionJournal(t, srv.URL, admin, "post", same).status })
	}
	wg.Wait()
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{http.StatusOK, http.StatusConflict}) {
		t.Errorf("two posts of one journal = %v, want one 200 and one 409", statuses)
	}

	const burst = 12
	journals := make([]manualJournal, burst)
	for i := range journals {
		journals[i] = submittedDraft(t, srv.URL, admin, w, "2026-05-15")
	}
	numbers := make([]string, burst)
	for i, j := range journals {
		wg.Go(func() {
			res := transitionJournal(t, srv.URL, admin, "post", j)
			if res.status != http.StatusOK {
				t.Errorf("post %s: status %d body %s", j.DraftCode, res.status, res.body)
				return
			}
			numbers[i] = numberOf(decodeInto[postedJournal](t, res))
		})
	}
	wg.Wait()
	slices.Sort(numbers)
	want := make([]string, burst)
	for i := range want {
		// 0001 went to the journal posted twice above.
		want[i] = fmt.Sprintf("JV/2026/05/%04d", i+2)
	}
	if !slices.Equal(numbers, want) {
		t.Errorf("burst numbers = %v, want %v", numbers, want)
	}
}

func TestAnAccountWithJournalEntryLinesKeepsItsTypeParentAndKind(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	expenses := createAccount(t, srv.URL, admin, map[string]any{
		"code": "6000", "name": "Beban", "account_type": "EXPENSE", "is_postable": false,
	})
	mustPostJournal(t, srv.URL, admin, submittedDraft(t, srv.URL, admin, w, "2026-03-10"))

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
