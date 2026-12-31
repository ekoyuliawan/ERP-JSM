package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// Approval (ADR 0026) is the same for every Source Document (#677).

func TestEverySourceDocumentThatNeedsApprovalIsPostedOnlyOnceSomeoneElseApprovesIt(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	var permissions []string
	for _, kind := range documentKinds {
		permissions = append(permissions, kind.resource+".read", kind.resource+".approve")
	}
	grantUser(t, w.Pool, "pimpinan@jsm.co.id", map[string][]string{"Penyetuju": permissions})
	head := loginAs(t, url, "pimpinan@jsm.co.id")

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			// Drafted first, so that whatever it builds on is posted while nothing needs approval.
			body := kind.draft(t, w)
			requireApproval(t, url, w.admin, strings.ToUpper(kind.resource))
			t.Cleanup(func() { requireApproval(t, url, w.admin) })
			client := kind.client
			read := func(cookie *http.Cookie, id string) approvalDocument {
				t.Helper()
				return approvalOf(t, client.mustGet(t, url, cookie, id))
			}
			draft := approvalOf(t, client.mustCreate(t, url, w.admin, body))
			submitted := approvalOf(t, client.mustTransition(t, url, w.admin, "submit", draft.ID, draft.Version))
			if stateOf(submitted) != "WAITING" {
				t.Errorf("submitted approval state = %q, want WAITING", stateOf(submitted))
			}
			wantRejection(t, "post before approval", client.transition(t, url, w.admin, "post", draft.ID, submitted.Version), "APPROVAL_REQUIRED")
			wantRejection(t, "approve own submission", client.transition(t, url, w.admin, "approve", draft.ID, submitted.Version), "APPROVAL_OWN_SUBMISSION")
			if got := read(w.admin, draft.ID); got.Version != submitted.Version || got.Status != "SUBMITTED" || got.Number != nil {
				t.Errorf("after the refusals: %+v, want the submitted document unchanged", got)
			}

			approved := approvalOf(t, client.mustTransition(t, url, head, "approve", draft.ID, submitted.Version))
			if approved.Status != "SUBMITTED" || approved.Version != submitted.Version+1 || stateOf(approved) != "APPROVED" {
				t.Errorf("approved = %+v state %q, want SUBMITTED one version on, APPROVED", approved, stateOf(approved))
			}
			if approved.Trail.ApprovedBy == nil || approved.Trail.ApprovedBy.Email != "pimpinan@jsm.co.id" || approved.Trail.ApprovedAt == nil {
				t.Errorf("approved by %v at %v, want the head and a time", approved.Trail.ApprovedBy, approved.Trail.ApprovedAt)
			}
			if got := listedApprovalStates(t, url, w.admin, client)[draft.ID]; got != "APPROVED" {
				t.Errorf("list state = %q, want APPROVED", got)
			}
			rows := mustExportList(t, url, w.admin, string(client), "?status=SUBMITTED").tableRows(t)
			if !slices.ContainsFunc(rows, func(row []string) bool { return slices.Contains(row, "Disetujui") }) {
				t.Errorf("exported rows = %v, want one Disetujui", rows)
			}

			rejected := approvalOf(t, client.must(t, http.StatusOK, "reject", call(t, http.MethodPost, url+string(client)+"/"+draft.ID+"/return-to-draft",
				map[string]any{"version": approved.Version, "reason": "Salah harga"}, head)))
			if rejected.Status != "DRAFT" || stateOf(rejected) != "" || rejected.Trail.ApprovedBy != nil || rejected.Trail.ApprovedAt != nil {
				t.Errorf("sent back = %+v, want a DRAFT without an Approval", rejected)
			}
			again := approvalOf(t, client.mustTransition(t, url, w.admin, "submit", draft.ID, rejected.Version))
			if stateOf(again) != "WAITING" {
				t.Errorf("resubmitted state %q, want WAITING", stateOf(again))
			}
			wantRejection(t, "post the resubmitted", client.transition(t, url, w.admin, "post", draft.ID, again.Version), "APPROVAL_REQUIRED")

			approved = approvalOf(t, client.mustTransition(t, url, head, "approve", draft.ID, again.Version))
			posted := approvalOf(t, client.mustTransition(t, url, w.admin, "post", draft.ID, approved.Version))
			if posted.Status != "POSTED" || stateOf(posted) != "" || posted.Trail.ApprovedBy == nil {
				t.Errorf("posted = %+v state %q, want POSTED, no state, the approver kept", posted, stateOf(posted))
			}
			voided := approvalOf(t, client.mustVoid(t, url, w.admin, draft.ID, posted.Version, "2026-04-02", "Salah input"))
			if voided.Trail.ApprovedBy == nil {
				t.Error("the voided document lost its approver")
			}
		})
	}
}

type queuedRow struct {
	ID string `json:"id"`
}

type queuedPage struct {
	Items   []queuedRow `json:"items"`
	Total   int         `json:"total"`
	Summary struct {
		Queues map[string]int `json:"queues"`
	} `json:"summary"`
}

func queuedOf(t *testing.T, baseURL string, cookie *http.Cookie, client documentClient, query string) queuedPage {
	t.Helper()
	res := client.must(t, http.StatusOK, "list "+query, call(t, http.MethodGet, baseURL+string(client)+query, nil, cookie))
	return decodeInto[queuedPage](t, res)
}

func (p queuedPage) holds(id string) bool {
	return slices.Contains(p.Items, queuedRow{ID: id})
}

// Menunggu persetujuan and Menunggu Posting share out the Diajukan of every list (#678).
func TestEveryListKeepsWhatWaitsForApprovalApartFromWhatWaitsForPosting(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	grantUser(t, w.Pool, "pimpinan@jsm.co.id", map[string][]string{"Penyetuju": everyApproval()})
	head := loginAs(t, url, "pimpinan@jsm.co.id")

	for _, kind := range documentKinds {
		t.Run(kind.name, func(t *testing.T) {
			client := kind.client
			body := kind.draft(t, w)
			t.Cleanup(func() { requireApproval(t, url, w.admin) })
			draft := approvalOf(t, client.mustCreate(t, url, w.admin, body))
			submitted := approvalOf(t, client.mustTransition(t, url, w.admin, "submit", draft.ID, draft.Version))

			// wantQueues fails unless the document stands in the queue named, and in Diajukan, as read
			// by one who did not submit it: nobody's own submission waits for their Approval.
			wantQueues := func(when, standsIn string, approvalCounted bool) {
				t.Helper()
				all := queuedOf(t, url, head, client, "")
				posting := queuedOf(t, url, head, client, "?queue=SUBMITTED")
				approval := queuedOf(t, url, head, client, "?queue=AWAITING_APPROVAL")
				if posting.holds(draft.ID) != (standsIn == "posting") || approval.holds(draft.ID) != (standsIn == "approval") {
					t.Errorf("%s: in Menunggu Posting %v, in Menunggu persetujuan %v, want only %s",
						when, posting.holds(draft.ID), approval.holds(draft.ID), standsIn)
				}
				if all.Summary.Queues["submitted"] != posting.Total {
					t.Errorf("%s: Menunggu Posting counts %d, lists %d", when, all.Summary.Queues["submitted"], posting.Total)
				}
				count, counted := all.Summary.Queues["awaiting_approval"]
				if counted != approvalCounted || count != approval.Total {
					t.Errorf("%s: Menunggu persetujuan counted %v as %d, lists %d, want counted %v",
						when, counted, count, approval.Total, approvalCounted)
				}
				if !queuedOf(t, url, head, client, "?status=SUBMITTED").holds(draft.ID) {
					t.Errorf("%s: not among the Diajukan", when)
				}
			}
			wantQueues("approval not required", "posting", false)
			requireApproval(t, url, w.admin, strings.ToUpper(kind.resource))
			wantQueues("approval required", "approval", true)
			heading := mustExportList(t, url, head, string(client), "?queue=AWAITING_APPROVAL")
			rows, err := heading.file.GetRows(heading.sheet)
			if err != nil {
				t.Fatalf("read export: %v", err)
			}
			if !slices.ContainsFunc(rows, func(row []string) bool { return slices.Contains(row, "Antrean: Menunggu persetujuan") }) {
				t.Errorf("export heading = %v, want it to name Menunggu persetujuan", rows)
			}
			client.mustTransition(t, url, head, "approve", draft.ID, submitted.Version)
			wantQueues("approved", "posting", true)
		})
	}
}

func everyApproval() []string {
	var permissions []string
	for _, kind := range documentKinds {
		permissions = append(permissions, kind.resource+".read", kind.resource+".approve")
	}
	return permissions
}

// An Approval does not take a document out of what holds a period open (spec #675).
func TestAnApprovedDocumentStillHoldsItsPeriodOpen(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL
	grantUser(t, w.Pool, "pimpinan@jsm.co.id", map[string][]string{"Penyetuju": everyApproval()})
	requireApproval(t, url, w.admin, "MANUAL_JOURNAL")
	pending := submittedDraft(t, url, w.admin, w, "2026-01-31")
	manualJournals.mustTransition(t, url, loginAs(t, url, "pimpinan@jsm.co.id"), "approve", pending.ID, pending.Version)

	res := transitionPeriod(t, url, w.admin, "close", w.year.Periods[0])
	if res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_HAS_PENDING_DOCUMENTS" {
		t.Errorf("close January over an approved journal: status %d body %s, want 409 FISCAL_PERIOD_HAS_PENDING_DOCUMENTS", res.status, res.body)
	}
}
