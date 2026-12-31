package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// Every registered Source Document takes an Approval the same way (ADR 0026).
func TestADocumentThatNeedsApprovalWaitsForItAndLosesItWhenSentBack(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		ctx := context.Background()
		head := in.approver(t)
		// Drafted first, so that whatever it builds on is posted while nothing needs approval.
		draft := doc.newDraft(t, in, date(time.March, 15))
		if err := in.requireApproval(doc.kind); err != nil {
			t.Fatalf("require approval: %v", err)
		}
		step := func(name string, run func(finance.DocumentRef) error) documentState {
			t.Helper()
			current := doc.read(t, in, draft.ID)
			if err := run(ref(doc, current.ID, current.Version)); err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			return doc.read(t, in, draft.ID)
		}
		approve := func(r finance.DocumentRef) error { return in.Finance.ApproveDocument(ctx, head, r) }
		post := func(r finance.DocumentRef) error { return in.Finance.PostDocument(ctx, in.By(), r) }
		refusePost := func(when string) {
			t.Helper()
			current := doc.read(t, in, draft.ID)
			rejected, ok := errors.AsType[*finance.PostingRejectedError](post(ref(doc, current.ID, current.Version)))
			if !ok || len(rejected.Violations) != 1 || rejected.Violations[0].Code != finance.PostingApprovalRequired {
				t.Errorf("post %s: rejected %v, want %s", when, rejected, finance.PostingApprovalRequired)
			}
			if after := doc.read(t, in, draft.ID); after != current {
				t.Errorf("after the refused post %s: %+v, want it unchanged: %+v", when, after, current)
			}
		}
		approvedBy := func(when string, want bool) {
			t.Helper()
			trail, err := doc.trail(in, draft.ID)
			if err != nil {
				t.Fatalf("read trail %s: %v", when, err)
			}
			if got := trail.ApprovedBy != nil && trail.ApprovedAt != nil; got != want {
				t.Errorf("%s: approved by %v at %v, want an Approval: %v", when, trail.ApprovedBy, trail.ApprovedAt, want)
			}
		}

		step("submit", func(r finance.DocumentRef) error { return in.Finance.SubmitDocument(ctx, in.By(), r) })
		refusePost("before approval")
		submitted := doc.read(t, in, draft.ID)
		if approved := step("approve", approve); approved.Status != "SUBMITTED" || approved.Version != submitted.Version+1 {
			t.Errorf("approved = %+v, want SUBMITTED one version on from %+v", approved, submitted)
		}
		approvedBy("once approved", true)

		step("return to draft", func(r finance.DocumentRef) error { return in.Finance.ReturnDocumentToDraft(ctx, in.By(), r, "") })
		approvedBy("once sent back", false)
		step("submit again", func(r finance.DocumentRef) error { return in.Finance.SubmitDocument(ctx, in.By(), r) })
		refusePost("once sent back and submitted again")

		step("approve again", approve)
		posted := step("post", post)
		if posted.Status != "POSTED" || posted.Number != doc.number(time.March, 1) {
			t.Errorf("posted = %+v, want POSTED as %s, the refused posts having taken no number", posted, doc.number(time.March, 1))
		}
		step("void", func(r finance.DocumentRef) error {
			return in.Finance.VoidDocument(ctx, in.By(), r, finance.DocumentVoid{Date: date(time.April, 2), Reason: "Salah input"})
		})
		approvedBy("once voided", true)
	})
}
