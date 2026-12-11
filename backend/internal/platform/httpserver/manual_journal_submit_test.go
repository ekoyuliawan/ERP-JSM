package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type submittedJournal struct {
	manualJournal
	SubmittedAt string   `json:"submitted_at"`
	SubmittedBy *userRef `json:"submitted_by"`
}

func transitionJournal(t *testing.T, baseURL string, cookie *http.Cookie, verb string, j manualJournal) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/manual-journals/"+j.ID+"/"+verb, map[string]any{"version": j.Version}, cookie)
}

// mustTransitionJournal submits or returns j to draft and fails the test unless it answers 200.
func mustTransitionJournal(t *testing.T, baseURL string, cookie *http.Cookie, verb string, j manualJournal) submittedJournal {
	t.Helper()
	res := transitionJournal(t, baseURL, cookie, verb, j)
	if res.status != http.StatusOK {
		t.Fatalf("%s %s: status %d, want 200; body %s", verb, j.DraftCode, res.status, res.body)
	}
	return decodeInto[submittedJournal](t, res)
}

// postingProblem is a 422 the Posting Engine answered: its code and, per offending field,
// "field CODE".
type postingProblem struct {
	code   string
	fields []string
}

func (r response) postingProblem(t *testing.T) postingProblem {
	t.Helper()
	if r.status != http.StatusUnprocessableEntity {
		t.Fatalf("status %d body %s, want 422", r.status, r.body)
	}
	var problem struct {
		Code   string `json:"code"`
		Errors []struct {
			Field   string `json:"field"`
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(r.body, &problem); err != nil {
		t.Fatal(err)
	}
	fields := make([]string, 0, len(problem.Errors))
	for _, e := range problem.Errors {
		if e.Message == "" {
			t.Errorf("field %s has no message", e.Field)
		}
		fields = append(fields, e.Field+" "+e.Code)
	}
	return postingProblem{code: problem.Code, fields: fields}
}

// journalWorld is a Chart of Accounts and an open 2026 Fiscal Year to submit journals in.
type journalWorld struct {
	journalChart
	rent account // 6201 Beban Sewa, which requires a Cost Center
	year fiscalYear
}

func newJournalWorld(t *testing.T, baseURL string, cookie *http.Cookie) journalWorld {
	t.Helper()
	c := newJournalChart(t, baseURL, cookie)
	rent := createAccount(t, baseURL, cookie, map[string]any{
		"code": "6201", "name": "Beban Sewa", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
		"is_cost_center_required": true,
	})
	return journalWorld{journalChart: c, rent: rent, year: createFiscalYear(t, baseURL, cookie, 2026)}
}

func withCostCenter(l map[string]any, cc costCenter) map[string]any {
	l["cost_center_id"] = cc.ID
	return l
}

func TestABalancedDraftIsSubmittedAndThenNoLongerEditable(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Sewa Maret",
		withCostCenter(line(w.rent, "DEBIT", "1500000.5"), w.bpo),
		line(w.cash, "CREDIT", "1000000"),
		line(w.cash, "CREDIT", "500000.50"),
	))

	submitted := mustTransitionJournal(t, srv.URL, admin, "submit", draft)

	if submitted.Status != "SUBMITTED" || submitted.Version != 2 || submitted.Number != nil {
		t.Errorf("submitted = status %s version %d number %v, want SUBMITTED, version 2, no number yet",
			submitted.Status, submitted.Version, submitted.Number)
	}
	if submitted.SubmittedBy == nil || submitted.SubmittedBy.Email != adminEmail || submitted.SubmittedAt == "" {
		t.Errorf("submitted by %v at %q, want the admin and a time", submitted.SubmittedBy, submitted.SubmittedAt)
	}
	stale := transitionJournal(t, srv.URL, admin, "submit", draft)
	edit := putManualJournal(t, srv.URL, admin, draft.ID, 2, journalBody("2026-03-31", "Ubah"))
	remove := deleteManualJournal(t, srv.URL, admin, draft.ID, 2)
	for name, res := range map[string]response{"submit again": stale, "edit": edit, "delete": remove} {
		if res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("%s of a SUBMITTED journal: status %d body %s, want 409 VERSION_CONFLICT", name, res.status, res.body)
		}
	}
	listed := listManualJournals(t, srv.URL, admin, "?status=SUBMITTED")
	if listed.Total != 1 || listed.Items[0].Description != "Sewa Maret" {
		t.Errorf("SUBMITTED list = %s, want the submitted journal unchanged", journalDates(listed.Items))
	}
}

func TestSubmitRejectsWhatThePostingEngineWouldWithAStableCodePerLine(t *testing.T) {
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	inactive := createAccount(t, srv.URL, admin, map[string]any{
		"code": "6102", "name": "Beban Lembur", "account_type": "EXPENSE", "is_postable": true, "report_line": "GENERAL_AND_ADMINISTRATIVE_EXPENSES",
	})
	closedCC := createCostCenter(t, srv.URL, admin, "TEL", "Telco")
	january := mustTransition(t, srv.URL, admin, "close", w.year.Periods[0])
	if january.Status != "CLOSED" {
		t.Fatalf("January = %s, want CLOSED", january.Status)
	}

	cases := []struct {
		name   string
		date   string
		lines  []map[string]any
		before func(manualJournal)
		want   postingProblem
	}{
		{
			// Nothing on either side is equal, yet no journal: at least two lines are needed.
			name: "no lines at all",
			date: "2026-03-31",
			want: postingProblem{"JOURNAL_UNBALANCED", []string{"lines JOURNAL_UNBALANCED"}},
		},
		{
			name:  "a single line",
			date:  "2026-03-31",
			lines: []map[string]any{line(w.cash, "DEBIT", "0.01")},
			want:  postingProblem{"JOURNAL_UNBALANCED", []string{"lines JOURNAL_UNBALANCED"}},
		},
		{
			name:  "Debit and Kredit apart by one sen",
			date:  "2026-03-31",
			lines: []map[string]any{line(w.salaries, "DEBIT", "100"), line(w.cash, "CREDIT", "99.99")},
			want:  postingProblem{"JOURNAL_UNBALANCED", []string{"lines JOURNAL_UNBALANCED"}},
		},
		{
			name:  "a header Account",
			date:  "2026-03-31",
			lines: []map[string]any{line(w.cash, "DEBIT", "5"), line(w.assets, "CREDIT", "5")},
			want:  postingProblem{"ACCOUNT_NOT_POSTABLE", []string{"lines.1.account_id ACCOUNT_NOT_POSTABLE"}},
		},
		{
			name:  "an Account deactivated after the draft was saved",
			date:  "2026-03-31",
			lines: []map[string]any{line(inactive, "DEBIT", "5"), line(w.cash, "CREDIT", "5")},
			before: func(manualJournal) {
				change := changeOf(inactive)
				change["is_active"] = false
				if res := updateAccount(t, srv.URL, admin, inactive.ID, change); res.status != http.StatusOK {
					t.Fatalf("deactivate 6102: status %d body %s", res.status, res.body)
				}
			},
			want: postingProblem{"ACCOUNT_NOT_POSTABLE", []string{"lines.0.account_id ACCOUNT_NOT_POSTABLE"}},
		},
		{
			name:  "no Cost Center where the Account requires one",
			date:  "2026-03-31",
			lines: []map[string]any{line(w.rent, "DEBIT", "5"), line(w.cash, "CREDIT", "5")},
			want:  postingProblem{"DIMENSION_REQUIRED", []string{"lines.0.cost_center_id DIMENSION_REQUIRED"}},
		},
		{
			name:  "an inactive Cost Center",
			date:  "2026-03-31",
			lines: []map[string]any{line(w.cash, "DEBIT", "5"), withCostCenter(line(w.revenue, "CREDIT", "5"), closedCC)},
			before: func(manualJournal) {
				res := updateCostCenter(t, srv.URL, admin, closedCC.ID, map[string]any{"name": "Telco", "is_active": false, "version": closedCC.Version})
				if res.status != http.StatusOK {
					t.Fatalf("deactivate TEL: status %d body %s", res.status, res.body)
				}
			},
			want: postingProblem{"DIMENSION_REQUIRED", []string{"lines.1.cost_center_id DIMENSION_REQUIRED"}},
		},
		{
			name:  "a date in a CLOSED Fiscal Period",
			date:  "2026-01-20",
			lines: []map[string]any{line(w.cash, "DEBIT", "5"), line(w.revenue, "CREDIT", "5")},
			want:  postingProblem{"FISCAL_PERIOD_CLOSED", []string{"journal_date FISCAL_PERIOD_CLOSED"}},
		},
		{
			name:  "a date without a Fiscal Period",
			date:  "2027-01-04",
			lines: []map[string]any{line(w.cash, "DEBIT", "5"), line(w.revenue, "CREDIT", "5")},
			want:  postingProblem{"FISCAL_PERIOD_CLOSED", []string{"journal_date FISCAL_PERIOD_CLOSED"}},
		},
		{
			name: "every rule broken at once, each named, the period first",
			date: "2027-01-04",
			lines: []map[string]any{
				line(w.assets, "DEBIT", "5"), line(w.rent, "DEBIT", "1"), line(w.cash, "CREDIT", "5"),
			},
			want: postingProblem{"FISCAL_PERIOD_CLOSED", []string{
				"journal_date FISCAL_PERIOD_CLOSED",
				"lines.0.account_id ACCOUNT_NOT_POSTABLE",
				"lines.1.cost_center_id DIMENSION_REQUIRED",
				"lines JOURNAL_UNBALANCED",
			}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := createManualJournal(t, srv.URL, admin, journalBody(tc.date, tc.name, tc.lines...))
			if tc.before != nil {
				tc.before(draft)
			}

			got := transitionJournal(t, srv.URL, admin, "submit", draft).postingProblem(t)

			if got.code != tc.want.code || !slices.Equal(got.fields, tc.want.fields) {
				t.Errorf("problem = %s %v\nwant %s %v", got.code, got.fields, tc.want.code, tc.want.fields)
			}
			after := decodeInto[manualJournal](t, getManualJournal(t, srv.URL, admin, draft.ID))
			if after.Status != "DRAFT" || after.Version != draft.Version {
				t.Errorf("after a rejected submit: %s version %d, want the draft untouched", after.Status, after.Version)
			}
		})
	}
}

func TestASubmittedJournalReturnsToDraftForTheSubmitterOrTheReviewer(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan": {"manual_journal.read", "manual_journal.submit"}})
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"manual_journal.read", "manual_journal.post"}})
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"manual_journal.read"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	accountant := loginAs(t, srv.URL, "akuntan@jsm.co.id")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	draft := createManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Gaji",
		line(w.salaries, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))

	if res := transitionJournal(t, srv.URL, reader, "submit", draft); res.status != http.StatusForbidden {
		t.Errorf("submit by a reader: status %d, want 403", res.status)
	}
	if res := transitionJournal(t, srv.URL, reviewer, "submit", draft); res.status != http.StatusForbidden {
		t.Errorf("submit with only manual_journal.post: status %d, want 403", res.status)
	}
	if res := transitionJournal(t, srv.URL, accountant, "return-to-draft", draft); res.status != http.StatusConflict {
		t.Errorf("return a DRAFT to draft: status %d body %s, want 409", res.status, res.body)
	}

	submitted := mustTransitionJournal(t, srv.URL, accountant, "submit", draft)
	if res := transitionJournal(t, srv.URL, reader, "return-to-draft", submitted.manualJournal); res.status != http.StatusForbidden {
		t.Errorf("return by a reader: status %d, want 403", res.status)
	}
	withdrawn := mustTransitionJournal(t, srv.URL, accountant, "return-to-draft", submitted.manualJournal)
	if withdrawn.Status != "DRAFT" || withdrawn.Version != 3 || withdrawn.SubmittedBy != nil {
		t.Errorf("withdrawn = %s version %d submitted by %v, want DRAFT version 3 and no submitter",
			withdrawn.Status, withdrawn.Version, withdrawn.SubmittedBy)
	}
	if !strings.Contains(withdrawn.UpdatedBy.Email, "akuntan") {
		t.Errorf("updated by %s, want the accountant who withdrew it", withdrawn.UpdatedBy.Email)
	}

	resubmitted := mustTransitionJournal(t, srv.URL, accountant, "submit", withdrawn.manualJournal)
	rejected := mustTransitionJournal(t, srv.URL, reviewer, "return-to-draft", resubmitted.manualJournal)
	if rejected.Status != "DRAFT" || rejected.Version != 5 {
		t.Errorf("rejected by the reviewer = %s version %d, want DRAFT version 5", rejected.Status, rejected.Version)
	}
	if res := transitionJournal(t, srv.URL, reviewer, "return-to-draft", resubmitted.manualJournal); res.status != http.StatusConflict {
		t.Errorf("return with a stale version: status %d, want 409", res.status)
	}
}
