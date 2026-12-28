package finance_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// reconciledDocument is a test document posted on 31 March whose Journal Entry credits the
// Account of the Cash Account KAS, with that line ticked in a Bank Reconciliation of the month,
// left a Draft or completed as the test asks.
type reconciledDocument struct {
	doc            *fakeDocument
	ledger         finance.Service
	reconciliation finance.BankReconciliation
}

func reconcile(t *testing.T, b books, complete bool) reconciledDocument {
	t.Helper()
	ctx := context.Background()
	doc := submittedDocument(b.salaryJournal())
	ledger := lifecycleWith(t, b, doc)
	b.mustPost(t, ledger, doc)
	kas, err := ledger.CreateCashAccount(ctx, b.By(), finance.NewCashAccount{
		Code: "KAS", Name: "Kas Kecil", Kind: finance.CashAccountKindCash, AccountID: b.Cash.ID,
	})
	if err != nil {
		t.Fatalf("create Cash Account: %v", err)
	}
	march := time.Date(2026, time.March, 31, 0, 0, 0, 0, time.UTC)
	draft, err := ledger.CreateBankReconciliation(ctx, b.By(), finance.NewBankReconciliation{CashAccountID: kas.ID, StatementDate: march})
	if err != nil {
		t.Fatalf("start the reconciliation: %v", err)
	}
	var ticked []uuid.UUID
	for _, l := range draft.Lines {
		ticked = append(ticked, l.ID)
	}
	draft, err = ledger.UpdateBankReconciliation(ctx, b.By(), draft.ID, finance.BankReconciliationChange{
		StatementDate: march, StatementBalance: draft.BookBalance, TickedLineIDs: ticked, Version: int(draft.Version),
	})
	if err != nil {
		t.Fatalf("tick the lines: %v", err)
	}
	if complete {
		if draft, err = ledger.CompleteBankReconciliation(ctx, b.By(), draft.ID, int(draft.Version)); err != nil {
			t.Fatalf("complete the reconciliation: %v", err)
		}
	}
	return reconciledDocument{doc: doc, ledger: ledger, reconciliation: draft}
}

func (r reconciledDocument) void(t *testing.T, b books) error {
	t.Helper()
	return r.ledger.VoidDocument(context.Background(), b.By(), r.doc.ref(), finance.DocumentVoid{
		Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: "Salah input",
	})
}

func TestADocumentMatchedInACompletedReconciliationIsRefusedItsVoid(t *testing.T) {
	b := newBooks(t)
	matched := reconcile(t, b, true)

	err := matched.void(t, b)

	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok || len(rejected.Violations) != 1 {
		t.Fatalf("void: %v, want one rejection", err)
	}
	v := rejected.Violations[0]
	if v.Code != finance.PostingDocumentReconciled || v.BankReconciliationID != matched.reconciliation.ID {
		t.Errorf("violation %q about %s, want %s about reconciliation %s", v.Code, v.BankReconciliationID, finance.PostingDocumentReconciled, matched.reconciliation.ID)
	}
	for _, want := range []string{"Kas Kecil", "31 Mar 2026"} {
		if !strings.Contains(v.Message, want) {
			t.Errorf("message %q, want it to name %q", v.Message, want)
		}
	}
	if matched.doc.status != finance.DocumentPosted {
		t.Errorf("document %s, want it still POSTED", matched.doc.status)
	}
}

func TestATickInADraftReconciliationDoesNotHoldTheVoid(t *testing.T) {
	b := newBooks(t)
	ticked := reconcile(t, b, false)

	if err := ticked.void(t, b); err != nil {
		t.Errorf("void of a document ticked in a Draft: %v, want it voided", err)
	}
}

func TestAVoidIsAllowedOnceTheReconciliationHoldingTheDocumentIsReopened(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	matched := reconcile(t, b, true)
	if err := matched.void(t, b); err == nil {
		t.Fatal("void while the reconciliation is completed: want it refused")
	}

	if _, err := matched.ledger.ReopenBankReconciliation(ctx, b.By(), matched.reconciliation.ID, int(matched.reconciliation.Version)); err != nil {
		t.Fatalf("reopen: %v", err)
	}

	if err := matched.void(t, b); err != nil {
		t.Errorf("void after the reopening: %v, want it voided", err)
	}
}

// A Selesai that commits between the void's check and its commit would leave a completed
// reconciliation that disagrees with the books it was agreed to.
func TestASelesaStartedDuringAVoidWaitsForTheVoid(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	ticked := reconcile(t, b, false)
	done := make(chan error, 1)
	ticked.doc.voiding = func() {
		go func() {
			_, err := ticked.ledger.CompleteBankReconciliation(ctx, b.By(), ticked.reconciliation.ID, int(ticked.reconciliation.Version))
			done <- err
		}()
		// Long enough for an unserialised Selesai to commit.
		time.Sleep(time.Second)
	}

	if err := ticked.void(t, b); err != nil {
		t.Errorf("void: %v, want it voided before the Selesai that started during it", err)
	}

	select {
	case err := <-done:
		if err != nil {
			t.Errorf("Selesai after the void: %v", err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("the Selesai never finished")
	}
}
