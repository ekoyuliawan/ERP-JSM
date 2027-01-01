package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"
)

type journalLink struct {
	ID        string  `json:"id"`
	DraftCode string  `json:"draft_code"`
	Number    *string `json:"number"`
	Status    string  `json:"status"`
}

type reversedJournal struct {
	manualJournal

	Reverses  *journalLink  `json:"reverses"`
	Reversals []journalLink `json:"reversals"`
}

type reversalConflict struct {
	AccrualReversal struct {
		ID   string `json:"id"`
		Code string `json:"code"`
	} `json:"accrual_reversal"`
}

func reverse(t *testing.T, baseURL string, cookie *http.Cookie, id, date string) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+string(manualJournals)+"/"+id+"/reversal", map[string]any{"journal_date": date}, cookie)
}

func mustReverse(t *testing.T, baseURL string, cookie *http.Cookie, id, date string) reversedJournal {
	t.Helper()
	return decodeInto[reversedJournal](t, manualJournals.must(t, http.StatusCreated, "reverse", reverse(t, baseURL, cookie, id, date)))
}

func mustJournal(t *testing.T, baseURL string, cookie *http.Cookie, id string) reversedJournal {
	t.Helper()
	return decodeInto[reversedJournal](t, manualJournals.mustGet(t, baseURL, cookie, id))
}

// accrual posts, on date, 5.000.000 of revenue of BPO taken ahead of its invoice, as two lines of
// the same receivable side, and answers the posted journal.
func accrual(t *testing.T, w world, date, description string) manualJournal {
	t.Helper()
	earned := withCostCenter(line(w.revenue, "CREDIT", "5000000"), w.bpo)
	earned["memo"] = "Jasa Desember"
	body := journalBody(date, description, line(w.cash, "DEBIT", "4000000"), line(w.cash, "DEBIT", "1000000"), earned)
	body["external_reference"] = "BA-12"
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, body))
	return decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestAnAccrualReversalSwapsEverySideAndIsPostedAsAJournalOfItsOwn(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	original := accrual(t, w, "2026-03-31", "Pendapatan Maret")

	draft := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")

	if draft.Status != "DRAFT" || draft.Number != nil || draft.ID == original.ID {
		t.Errorf("reversal = %s number %v, want a new Draf", draft.Status, draft.Number)
	}
	if draft.JournalDate != "2026-04-01" || draft.ExternalReference != "" {
		t.Errorf("date = %s, reference = %q, want 2026-04-01 and none", draft.JournalDate, draft.ExternalReference)
	}
	if want := "Pembalikan JV/2026/03/0001: Pendapatan Maret"; draft.Description != want {
		t.Errorf("description = %q, want %q", draft.Description, want)
	}
	if got, want := lineSummary(draft.Lines), "1101 CREDIT 4000000 - ; 1101 CREDIT 1000000 - ; 4101 DEBIT 5000000 BPO Jasa Desember; "; got != want {
		t.Errorf("lines = %q, want %q", got, want)
	}
	if draft.Reverses == nil || draft.Reverses.ID != original.ID || draft.Reverses.Number == nil || *draft.Reverses.Number != "JV/2026/03/0001" || draft.Reverses.Status != "POSTED" {
		t.Errorf("reverses = %+v, want the posted original", draft.Reverses)
	}
	linked := mustJournal(t, srv.URL, admin, original.ID)
	if len(linked.Reversals) != 1 || linked.Reversals[0].ID != draft.ID || linked.Reversals[0].Status != "DRAFT" || linked.Reversals[0].DraftCode != draft.DraftCode {
		t.Errorf("reversals = %+v, want the Draf", linked.Reversals)
	}
	if linked.Version != original.Version {
		t.Errorf("original version = %d, want %d: a reversal does not change it", linked.Version, original.Version)
	}

	posted := decodeInto[reversedJournal](t, manualJournals.mustSubmitAndPost(t, srv.URL, admin, draft.ID, draft.Version))

	if numberOf(posted.manualJournal) != "JV/2026/04/0001" || posted.Reverses == nil {
		t.Errorf("posted = %s reverses %+v, want JV/2026/04/0001 still linked", numberOf(posted.manualJournal), posted.Reverses)
	}
	if got := mustJournal(t, srv.URL, admin, original.ID); got.Status != "POSTED" {
		t.Errorf("original = %s, want POSTED", got.Status)
	}
	balances := mustTrialBalance(t, srv.URL, admin, "date_from=2026-03-01&date_to=2026-04-30").rows()
	if want := []string{"1101 0/0 5000000/5000000 0/0", "4101 0/0 5000000/5000000 0/0"}; !slices.Equal(balances, want) {
		t.Errorf("trial balance = %v, want %v", balances, want)
	}
}

func TestTheDescriptionOfAnAccrualReversalIsCutAtTheLongestTextAJournalHolds(t *testing.T) {
	w := newWorld(t)
	original := accrual(t, w, "2026-03-31", strings.Repeat("é", 500))

	draft := mustReverse(t, w.srv.URL, w.admin, original.ID, "2026-04-01")

	if utf8.RuneCountInString(draft.Description) != 500 || !strings.HasPrefix(draft.Description, "Pembalikan JV/2026/03/0001: é") {
		t.Errorf("description has %d characters: %q", utf8.RuneCountInString(draft.Description), draft.Description)
	}
}

func TestAnAccrualReversalAtYearEndLowersTheNextYearsProfit(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	createFiscalYear(t, srv.URL, admin, 2027)
	original := accrual(t, w, "2026-12-31", "Pendapatan Desember")
	dec := closeUpToDecember(t, srv.URL, admin)
	mustTransition(t, srv.URL, admin, "close", dec)

	draft := mustReverse(t, srv.URL, admin, original.ID, "2027-01-01")
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, draft.ID, draft.Version)

	for query, want := range map[string]string{
		"date_from=2026-01-01&date_to=2026-12-31": "  4101 Pendapatan Jasa · 5000000",
		"date_from=2027-01-01&date_to=2027-12-31": "  4101 Pendapatan Jasa · -5000000",
	} {
		lines := mustProfitAndLoss(t, srv.URL, admin, query).lines()
		if !slices.ContainsFunc(lines, func(l string) bool { return l == want || strings.HasPrefix(l, want+" | ") }) {
			t.Errorf("%s: lines = %q, want %q among them", query, lines, want)
		}
	}
}

func TestAnAccrualReversalIsMadeOnlyOfAPostedJournalThatHasNone(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin,
		journalBody("2026-03-31", "Gaji", line(w.salaries, "DEBIT", "1"), line(w.cash, "CREDIT", "1"))))
	wantProblem(t, reverse(t, srv.URL, admin, draft.ID, "2026-04-01"), http.StatusConflict, "VERSION_CONFLICT")
	submitted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	wantProblem(t, reverse(t, srv.URL, admin, draft.ID, "2026-04-01"), http.StatusConflict, "VERSION_CONFLICT")
	original := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version))
	wantProblem(t, reverse(t, srv.URL, admin, "019fb000-0000-7000-8000-000000000000", "2026-04-01"), http.StatusNotFound, "NOT_FOUND")
	for _, date := range []string{"2026-03-31", "2026-03-30"} {
		if got := reverse(t, srv.URL, admin, original.ID, date).invalidFields(t); !slices.Equal(got, []string{"journal_date"}) {
			t.Errorf("reversal dated %s: fields = %v, want [journal_date]", date, got)
		}
	}

	first := mustReverse(t, srv.URL, admin, original.ID, "2026-04-15")

	again := reverse(t, srv.URL, admin, original.ID, "2026-04-15")
	wantProblem(t, again, http.StatusConflict, "ACCRUAL_REVERSAL_EXISTS")
	if got := decodeInto[reversalConflict](t, again).AccrualReversal; got.ID != first.ID || got.Code != first.DraftCode {
		t.Errorf("accrual_reversal = %+v, want the Draf %s", got, first.DraftCode)
	}

	// Deleting the Draf frees the original.
	manualJournals.must(t, http.StatusNoContent, "delete", manualJournals.remove(t, srv.URL, admin, first.ID, first.Version))
	second := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")
	posted := decodeInto[manualJournal](t, manualJournals.mustSubmitAndPost(t, srv.URL, admin, second.ID, second.Version))
	again = reverse(t, srv.URL, admin, original.ID, "2026-05-01")
	wantProblem(t, again, http.StatusConflict, "ACCRUAL_REVERSAL_EXISTS")
	if got := decodeInto[reversalConflict](t, again).AccrualReversal; got.Code != numberOf(posted) {
		t.Errorf("code = %s, want the number %s", got.Code, numberOf(posted))
	}
	// A reversal is not reversed.
	if got := reverse(t, srv.URL, admin, second.ID, "2026-05-01").postingProblem(t); got.code != "ACCRUAL_REVERSAL_NOT_ALLOWED" {
		t.Errorf("reversing a reversal: code = %s, want ACCRUAL_REVERSAL_NOT_ALLOWED", got.code)
	}

	// Voiding it frees the original, and keeps the link on record.
	manualJournals.mustVoid(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-02", "Salah")
	third := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")
	links := mustJournal(t, srv.URL, admin, original.ID).Reversals
	if len(links) != 2 || links[0].Status != "VOIDED" || links[1].ID != third.ID {
		t.Errorf("reversals = %+v, want the voided one and then the new Draf", links)
	}

	manualJournals.must(t, http.StatusNoContent, "delete", manualJournals.remove(t, srv.URL, admin, third.ID, third.Version))
	manualJournals.mustVoid(t, srv.URL, admin, original.ID, original.Version, "2026-04-02", "Salah")
	wantProblem(t, reverse(t, srv.URL, admin, original.ID, "2026-05-01"), http.StatusConflict, "VERSION_CONFLICT")
}

func TestAnAccrualReversalIsSubmittedOnlyAsTheExactOppositeOfItsJournal(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
	draft := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")

	four, one := line(w.cash, "CREDIT", "4000000"), line(w.cash, "CREDIT", "1000000")
	earned := withCostCenter(line(w.revenue, "DEBIT", "5000000"), w.bpo)
	version := draft.Version
	save := func(date string, lines ...map[string]any) {
		t.Helper()
		saved := decodeInto[reversedJournal](t, manualJournals.must(t, http.StatusOK, "save",
			manualJournals.update(t, srv.URL, admin, draft.ID, version, journalBody(date, "Balik", lines...))))
		version = saved.Version
		if saved.Reverses == nil || saved.Reverses.ID != original.ID {
			t.Errorf("reverses = %+v after a save, want the link kept", saved.Reverses)
		}
	}

	cases := map[string]struct {
		date  string
		lines []map[string]any
		field string
	}{
		"another amount":        {"2026-04-01", []map[string]any{line(w.cash, "CREDIT", "3000000"), one, withCostCenter(line(w.revenue, "DEBIT", "4000000"), w.bpo)}, "lines"},
		"another account":       {"2026-04-01", []map[string]any{line(w.salaries, "CREDIT", "4000000"), one, earned}, "lines"},
		"no cost center":        {"2026-04-01", []map[string]any{four, one, line(w.revenue, "DEBIT", "5000000")}, "lines"},
		"sides as the original": {"2026-04-01", []map[string]any{line(w.cash, "DEBIT", "4000000"), line(w.cash, "DEBIT", "1000000"), withCostCenter(line(w.revenue, "CREDIT", "5000000"), w.bpo)}, "lines"},
		"two lines made one":    {"2026-04-01", []map[string]any{line(w.cash, "CREDIT", "5000000"), earned}, "lines"},
		"dated as the original": {"2026-03-31", []map[string]any{four, one, earned}, "journal_date"},
	}
	for name, tc := range cases {
		save(tc.date, tc.lines...)
		got := manualJournals.transition(t, srv.URL, admin, "submit", draft.ID, version).postingProblem(t)
		if got.code != "ACCRUAL_REVERSAL_MISMATCH" || !slices.Equal(got.fields, []string{tc.field + " ACCRUAL_REVERSAL_MISMATCH"}) {
			t.Errorf("%s: %+v, want ACCRUAL_REVERSAL_MISMATCH on %s", name, got, tc.field)
		}
	}

	earned["memo"] = "Lain"
	save("2026-04-20", earned, one, four)
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, draft.ID, version)
}

func TestAnAccrualReversalKeepsAnInactiveAccountWhichPostingRefuses(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
	revenue := changeOf(w.revenue)
	revenue["is_active"] = false
	if res := updateAccount(t, srv.URL, admin, w.revenue.ID, revenue); res.status != http.StatusOK {
		t.Fatalf("deactivate 4101: status %d body %s", res.status, res.body)
	}

	draft := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")

	if got := manualJournals.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t); got.code != "ACCOUNT_NOT_POSTABLE" {
		t.Errorf("submit: code = %s, want ACCOUNT_NOT_POSTABLE", got.code)
	}
}

func TestVoidingAJournalWaitsForItsAccrualReversal(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
	draft := mustReverse(t, srv.URL, admin, original.ID, "2026-04-01")
	refused := func(date, field, says string) {
		t.Helper()
		res := manualJournals.mustRefuseVoid(t, srv.URL, admin, original.ID, original.Version,
			voidRefusal{date, "Salah", "ACCRUAL_REVERSAL_EXISTS", []string{field + " ACCRUAL_REVERSAL_EXISTS"}})
		if !strings.Contains(string(res.body), says) {
			t.Errorf("body = %s, want it to name %s", res.body, says)
		}
	}

	refused("2026-04-05", "accrual_reversal", draft.DraftCode)
	submitted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	refused("2026-04-05", "accrual_reversal", draft.DraftCode)
	posted := decodeInto[manualJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version))
	refused("2026-04-05", "accrual_reversal", numberOf(posted))

	manualJournals.mustVoid(t, srv.URL, admin, posted.ID, posted.Version, "2026-04-10", "Salah")
	refused("2026-04-09", "void_date", numberOf(posted))
	manualJournals.mustVoid(t, srv.URL, admin, original.ID, original.Version, "2026-04-10", "Salah")
}

func TestOnlyOneOfTwoAccrualReversalsAskedAtOnceIsMade(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	for range 5 {
		original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
		var answers [4]response
		var wg sync.WaitGroup
		for i := range answers {
			wg.Go(func() { answers[i] = reverse(t, srv.URL, admin, original.ID, "2026-04-01") })
		}
		wg.Wait()

		made := 0
		for _, res := range answers {
			if res.status == http.StatusCreated {
				made++
				continue
			}
			wantProblem(t, res, http.StatusConflict, "ACCRUAL_REVERSAL_EXISTS")
		}
		if made != 1 {
			t.Errorf("%d reversals made, want 1", made)
		}
	}
}

func TestAnAccrualReversalAndAVoidOfItsJournalNeverBothSucceed(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	for range 10 {
		original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
		var reversed, voided response
		var wg sync.WaitGroup
		wg.Go(func() { reversed = reverse(t, srv.URL, admin, original.ID, "2026-04-01") })
		wg.Go(func() {
			voided = manualJournals.void(t, srv.URL, admin, original.ID, original.Version, "2026-04-02", "Salah")
		})
		wg.Wait()

		switch {
		case reversed.status == http.StatusCreated && voided.status == http.StatusUnprocessableEntity:
		case reversed.status == http.StatusConflict && voided.status == http.StatusOK:
		default:
			t.Errorf("reversal %d %s; void %d %s: want exactly one to succeed", reversed.status, reversed.body, voided.status, voided.body)
		}
	}
}

func TestAnAccrualReversalNeedsTheRightToCreateManualJournals(t *testing.T) {
	w := newWorld(t)
	original := accrual(t, w, "2026-03-31", "Pendapatan Maret")
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"manual_journal.read", "manual_journal.post", "manual_journal.void"}})
	reader := loginAs(t, w.srv.URL, "pembaca@jsm.co.id")

	wantProblem(t, reverse(t, w.srv.URL, reader, original.ID, "2026-04-01"), http.StatusForbidden, "PERMISSION_DENIED")
	if got := mustJournal(t, w.srv.URL, reader, original.ID); len(got.Reversals) != 0 {
		t.Errorf("reversals = %+v, want none", got.Reversals)
	}
}
