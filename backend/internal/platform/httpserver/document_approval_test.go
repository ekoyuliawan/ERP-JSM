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
