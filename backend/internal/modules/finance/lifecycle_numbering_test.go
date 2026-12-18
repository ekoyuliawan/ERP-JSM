package finance_test

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// perAccount is how a document numbered per scope asks to be numbered, as a cash document does.
var perAccount = core.SequenceTemplate{Format: "TD/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

// scopedSubmitted is a SUBMITTED test document numbered per scope, numbered by the scope code.
func scopedSubmitted(b books, code string) *fakeDocument {
	doc := submittedDocument(b.salaryJournal())
	doc.numbered = &perAccount
	doc.scope = core.DocumentScope{ID: uuid.New(), Code: code}
	return doc
}

func TestDocumentsNumberedPerScopeCountEachScopeAlone(t *testing.T) {
	b := newBooks(t)
	kas1, kas2, bca := scopedSubmitted(b, "KAS1"), scopedSubmitted(b, "KAS1"), scopedSubmitted(b, "BCA")
	kas2.scope = kas1.scope

	for _, doc := range []*fakeDocument{kas1, bca, kas2} {
		b.mustPost(t, lifecycleWith(t, b, doc), doc)
	}

	for doc, want := range map[*fakeDocument]string{
		kas1: "TD/KAS1/2026/03/0001",
		bca:  "TD/BCA/2026/03/0001",
		kas2: "TD/KAS1/2026/03/0002",
	} {
		if doc.number != want {
			t.Errorf("a document of %s posted as %s, want %s: each scope counts alone, without gaps", doc.scope.Code, doc.number, want)
		}
	}
}

func TestAPostFailingAfterTakingAScopedNumberGivesItBack(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := scopedSubmitted(b, "KAS1")
	doc.postedWrites = []int64{0}
	ledger := lifecycleWith(t, b, doc)

	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); !errors.Is(err, core.ErrVersionConflict) {
		t.Fatalf("post whose status write changes nothing: %v, want a version conflict", err)
	}
	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); err != nil {
		t.Fatalf("post again: %v", err)
	}

	if doc.number != "TD/KAS1/2026/03/0001" {
		t.Errorf("posted as %s, want TD/KAS1/2026/03/0001: the failed post gave its number back, sequence and all", doc.number)
	}
}

func TestADocumentNumberedPerScopeNeedsTheScopeThatNumbersIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	scoped := scopedSubmitted(b, "KAS1")
	scoped.scope = core.DocumentScope{}
	global := submittedDocument(b.salaryJournal())
	global.scope = core.DocumentScope{ID: uuid.New(), Code: "KAS1"}

	for name, doc := range map[string]*fakeDocument{"scoped without its scope": scoped, "global with a scope": global} {
		if err := lifecycleWith(t, b, doc).PostDocument(ctx, b.By(), doc.ref()); err == nil || !strings.Contains(err.Error(), "ScopedSequence") {
			t.Errorf("post of a %s: %v, want a refusal naming ScopedSequence", name, err)
		}
		if doc.status != finance.DocumentSubmitted {
			t.Errorf("%s: refused, yet the document is %s", name, doc.status)
		}
	}
}
