package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// Approval (ADR 0026) is raced as the other actions are in lifecycle_concurrency_test.go: Setujui
// against Kembalikan ke Draf on the document's lock, and Posting against a change of the Approval
// Settings, which Posting holds FOR SHARE.

// approver is a second User, since nobody approves what they submitted.
func (in instance) approver(t *testing.T) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	roles, err := in.Core.Roles(ctx)
	if err != nil {
		t.Fatalf("list roles: %v", err)
	}
	for _, r := range roles {
		if r.IsSystem {
			added, err := in.Core.CreateUser(ctx, in.By(), core.NewUser{Name: "Rina", Email: "rina@jsm.co.id", RoleIDs: []uuid.UUID{r.ID}})
			if err != nil {
				t.Fatalf("add the approver: %v", err)
			}
			return added.ID
		}
	}
	t.Fatal("no system role")
	return uuid.Nil
}

func (in instance) requireApproval(types ...finance.JournalSourceType) error {
	ctx := context.Background()
	current, err := in.Finance.ApprovalSettings(ctx)
	if err != nil {
		return err
	}
	_, err = in.Finance.UpdateApprovalSettings(ctx, in.By(), finance.ApprovalSettingsChange{Required: types, Version: current.Version})
	return err
}

func (in instance) submittedSalesInvoice(t *testing.T) documentState {
	t.Helper()
	draft := salesInvoice.newDraft(t, in, date(time.March, 15))
	if err := submit(in)(ref(salesInvoice, draft.ID, draft.Version)); err != nil {
		t.Fatalf("submit: %v", err)
	}
	return salesInvoice.read(t, in, draft.ID)
}

func TestSetujuiAndKembalikanKeDrafNeverBothHappen(t *testing.T) {
	t.Parallel()
	for _, approveFirst := range []bool{true, false} {
		t.Run(map[bool]string{true: "approve first", false: "return first"}[approveFirst], func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			in := newInstance(t)
			head := in.approver(t)
			if err := in.requireApproval(salesInvoice.kind); err != nil {
				t.Fatalf("require approval: %v", err)
			}
			before := in.submittedSalesInvoice(t)
			approve := func() error {
				return in.Finance.ApproveDocument(ctx, head, ref(salesInvoice, before.ID, before.Version))
			}
			withdraw := func() error {
				return in.Finance.ReturnDocumentToDraft(ctx, in.By(), ref(salesInvoice, before.ID, before.Version), "")
			}
			action, contender := approve, withdraw
			if !approveFirst {
				action, contender = withdraw, approve
			}

			r := race(t, in, salesInvoice.table, action, contender)

			if r.contenderFirst {
				t.Errorf("the contender finished while the action held the invoice")
			}
			if r.action != nil || !errors.Is(r.contender, finance.ErrVersionConflict) {
				t.Errorf("action = %v, contender = %v; want the first done and the second a version conflict", r.action, r.contender)
			}
			trail, err := salesInvoice.trail(in, before.ID)
			if err != nil {
				t.Fatalf("read trail: %v", err)
			}
			after := salesInvoice.read(t, in, before.ID)
			if approveFirst && (after.Status != "SUBMITTED" || trail.ApprovedBy == nil) || !approveFirst && (after.Status != "DRAFT" || trail.ApprovedBy != nil) {
				t.Errorf("after = %+v approved by %v", after, trail.ApprovedBy)
			}
		})
	}
}

func TestPostingHoldsTheApprovalSettingsUntilItCommits(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	before := in.submittedSalesInvoice(t)

	r := race(t, in, salesInvoice.table, func() error {
		return in.Finance.PostDocument(ctx, in.By(), ref(salesInvoice, before.ID, before.Version))
	}, func() error { return in.requireApproval(salesInvoice.kind) })

	r.heldBack(t, "Posting", "requiring approval")
	if r.contenderFirst {
		t.Errorf("the Approval Settings changed while a Posting that read them was under way")
	}
	if r.action != nil || r.contender != nil {
		t.Errorf("post = %v, settings = %v; want both done, one after the other", r.action, r.contender)
	}
}
