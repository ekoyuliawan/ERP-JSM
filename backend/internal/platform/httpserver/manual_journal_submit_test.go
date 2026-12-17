package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

type submittedJournal struct {
	manualJournal
	SubmittedAt string   `json:"submitted_at"`
	SubmittedBy *userRef `json:"submitted_by"`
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

func withCostCenter(l map[string]any, cc costCenter) map[string]any {
	l["cost_center_id"] = cc.ID
	return l
}

func TestSubmitRejectsWhatThePostingEngineWouldWithAStableCodePerLine(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	assets := createAccount(t, srv.URL, admin, map[string]any{"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false})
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
			lines: []map[string]any{line(w.cash, "DEBIT", "5"), line(assets, "CREDIT", "5")},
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
				line(assets, "DEBIT", "5"), line(w.rent, "DEBIT", "1"), line(w.cash, "CREDIT", "5"),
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
			draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody(tc.date, tc.name, tc.lines...)))
			if tc.before != nil {
				tc.before(draft)
			}

			got := manualJournals.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version).postingProblem(t)

			if got.code != tc.want.code || !slices.Equal(got.fields, tc.want.fields) {
				t.Errorf("problem = %s %v\nwant %s %v", got.code, got.fields, tc.want.code, tc.want.fields)
			}
			after := decodeInto[manualJournal](t, manualJournals.get(t, srv.URL, admin, draft.ID))
			if after.Status != "DRAFT" || after.Version != draft.Version {
				t.Errorf("after a rejected submit: %s version %d, want the draft untouched", after.Status, after.Version)
			}
		})
	}
}
