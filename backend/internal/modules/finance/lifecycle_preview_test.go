package finance_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func TestAPreviewRunsThePostCheckAndNeitherTheEffectNorAnyStatusWrite(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, effects: true}
	ledger := lifecycleWith(t, b, doc)

	preview, err := ledger.PreviewDocument(ctx, testDocument, doc.id)
	if err != nil {
		t.Fatalf("preview: %v", err)
	}

	if want := []string{"check POST"}; !slices.Equal(doc.events, want) {
		t.Errorf("events = %q, want %q", doc.events, want)
	}
	if len(preview.Lines) != 2 || preview.Lines[0].Account.Code != "6101" || preview.Lines[1].Account.Code != "1101" ||
		preview.Lines[0].Memo != "Gaji Maret" || !preview.Lines[0].AmountBase.Equal(amount("1500000.5")) {
		t.Errorf("preview = %+v", preview.Lines)
	}
}

func TestAPreviewOfADocumentNotSubmittedIsAVersionConflictAndOfAMissingOneNotFound(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1}
	ledger := lifecycleWith(t, b, doc)

	if _, err := ledger.PreviewDocument(ctx, testDocument, doc.id); !errors.Is(err, core.ErrVersionConflict) {
		t.Errorf("preview of a DRAFT: %v, want a version conflict", err)
	}
	if _, err := ledger.PreviewDocument(ctx, finance.JournalSourceManualJournal, uuid.New()); !errors.Is(err, core.ErrNotFound) {
		t.Errorf("preview of no document: %v, want not found", err)
	}
}

func TestPreviewingWhileADocumentIsPostedNeverLocksEitherOut(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	b := newBooks(t)
	salaries := b.salaryJournal()
	draft, err := b.Finance.ManualJournals().Create(ctx, b.By(), finance.ManualJournalDraft{
		JournalDate: salaries.Date, Description: "Gaji", Lines: []finance.ManualJournalDraftLine{
			{AccountID: b.Salaries.ID, Side: finance.JournalSideDebit, Amount: decimal.NewNullDecimal(amount("1000"))},
			{AccountID: b.Cash.ID, Side: finance.JournalSideCredit, Amount: decimal.NewNullDecimal(amount("1000"))},
		},
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	submitted, err := b.Finance.ManualJournals().Submit(ctx, b.By(), draft.ID, int(draft.Version))
	if err != nil {
		t.Fatalf("submit: %v", err)
	}

	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for {
				_, err := b.Finance.PreviewDocument(ctx, finance.JournalSourceManualJournal, submitted.ID)
				if errors.Is(err, core.ErrVersionConflict) {
					return
				}
				if err != nil {
					t.Errorf("preview: %v", err)
					return
				}
			}
		})
	}
	wg.Go(func() {
		if _, err := b.Finance.ManualJournals().Post(ctx, b.By(), submitted.ID, int(submitted.Version)); err != nil {
			t.Errorf("post: %v", err)
		}
	})
	wg.Wait()
}
