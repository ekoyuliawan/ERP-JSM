package finance_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// fakeDocument is one Source Document kept in memory, posting the salary journal of books, so a
// test can give the lifecycle what no registered document gives yet: violations of its own, and
// a status write that fails after the document was numbered.
type fakeDocument struct {
	id         uuid.UUID
	status     finance.DocumentStatus
	version    int32
	violations []finance.PostingViolation
	// incomplete posts only the journal's first line and says its own violations explain why.
	incomplete bool
	// postedWrites answers the rows each MarkPosted changes, in turn, then 1.
	postedWrites []int64
	number       string
	// journal, when set, is the journal the document posts instead of the salary journal.
	journal *finance.JournalRequest
	// controls are the control accounts the document registers.
	controls []finance.AccountMappingCode
	// submitted is how many documents of its kind CountSubmitted finds in any range.
	submitted int64
}

func (f *fakeDocument) registration(b books) finance.SourceDocument {
	move := func(to finance.DocumentStatus) func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) {
		return func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) {
			f.status, f.version = to, f.version+1
			return 1, nil
		}
	}
	return finance.SourceDocument{
		Type: testDocument, Label: "Dokumen Uji", ControlAccounts: f.controls, Sequence: core.DocumentTypeManualJournal, ErrNotFound: core.NotFound("dokumen uji tidak ditemukan"),
		Lock: func(context.Context, pgx.Tx, uuid.UUID) (finance.LockedDocument, error) {
			return finance.LockedDocument{Status: f.status, Version: f.version}, nil
		},
		Check: func(context.Context, pgx.Tx, uuid.UUID, finance.CheckStage) (finance.DocumentCheck, error) {
			journal := b.salaryJournal("").JournalRequest
			if f.journal != nil {
				journal = *f.journal
			}
			if f.incomplete {
				journal.Lines = journal.Lines[:1]
			}
			return finance.DocumentCheck{
				Journal: journal, Violations: f.violations, JournalIncomplete: f.incomplete,
				Describe: func(number string) string { return "Dokumen " + number },
			}, nil
		},
		MarkSubmitted: move(finance.DocumentSubmitted),
		MarkDraft:     move(finance.DocumentDraft),
		MarkPosted: func(_ context.Context, _ pgx.Tx, w finance.PostedWrite) (int64, error) {
			if len(f.postedWrites) > 0 {
				rows := f.postedWrites[0]
				f.postedWrites = f.postedWrites[1:]
				return rows, nil
			}
			f.status, f.version, f.number = finance.DocumentPosted, f.version+1, w.Number
			return 1, nil
		},
		MarkVoided: func(context.Context, pgx.Tx, finance.VoidedWrite) (int64, error) {
			f.status, f.version = finance.DocumentVoided, f.version+1
			return 1, nil
		},
		Delete:         func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) { return 1, nil },
		CountSubmitted: func(context.Context, pgx.Tx, time.Time, time.Time) (int64, error) { return f.submitted, nil },
	}
}

// lifecycleWith is finance on b's database with doc registered beside the Manual Journal.
func lifecycleWith(t *testing.T, b books, doc *fakeDocument) finance.Service {
	t.Helper()
	ledger, err := finance.New(b.pool, b.core, time.Now, adapter(doc.registration(b)))
	if err != nil {
		t.Fatalf("register the fake document: %v", err)
	}
	return ledger
}

func (doc *fakeDocument) ref() finance.DocumentRef {
	return finance.DocumentRef{Type: testDocument, ID: doc.id, Version: int(doc.version)}
}

func TestARejectionNamesTheDocumentsOwnViolationsFirstAndEachOnce(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	salaries := b.salaries
	if _, err := b.finance.UpdateAccount(ctx, b.by, salaries.ID, finance.AccountChange{
		Code: salaries.Code, Name: salaries.Name, Type: salaries.Type, IsPostable: true, ReportLine: salaries.ReportLine,
		Version: int(salaries.Version),
	}); err != nil {
		t.Fatalf("deactivate 6101: %v", err)
	}
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, violations: []finance.PostingViolation{
		{Field: "customer_id", Message: "Pelanggan nonaktif"},
		// The engine finds the same on the same field; the rejection says it once.
		{Code: finance.PostingAccountNotPostable, Field: "lines.0.account_id", Message: "Akun 6101 nonaktif"},
	}}

	err := lifecycleWith(t, b, doc).SubmitDocument(ctx, b.by, doc.ref())

	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok {
		t.Fatalf("submit: %v, want a *finance.PostingRejectedError", err)
	}
	var got []string
	for _, v := range rejected.Violations {
		got = append(got, v.Field+" "+string(v.Code))
	}
	if want := []string{"customer_id ", "lines.0.account_id ACCOUNT_NOT_POSTABLE"}; !slices.Equal(got, want) {
		t.Errorf("rejection = %q, want %q: the document's own first, each once", got, want)
	}
	if doc.status != finance.DocumentDraft {
		t.Errorf("rejected, yet the document is %s", doc.status)
	}
}

func TestADocumentSayingWhyItsJournalIsIncompleteIsNotAlsoRejectedAsUnbalanced(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, incomplete: true, violations: []finance.PostingViolation{
		{Field: "total", Message: "Total faktur harus lebih dari 0"},
	}}

	err := lifecycleWith(t, b, doc).SubmitDocument(ctx, b.by, doc.ref())

	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok {
		t.Fatalf("submit: %v, want a *finance.PostingRejectedError", err)
	}
	if want := []finance.PostingViolation{{Field: "total", Message: "Total faktur harus lebih dari 0"}}; !slices.Equal(rejected.Violations, want) {
		t.Errorf("rejection = %+v, want %+v alone: the document already says why its journal cannot balance", rejected.Violations, want)
	}
}

func TestAPostFailingAfterItsNumberGivesTheNumberBack(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, postedWrites: []int64{0}}
	ledger := lifecycleWith(t, b, doc)

	if err := ledger.PostDocument(ctx, b.by, doc.ref()); !errors.Is(err, core.ErrVersionConflict) {
		t.Fatalf("post whose status write changes nothing: %v, want a version conflict", err)
	}
	if err := ledger.PostDocument(ctx, b.by, doc.ref()); err != nil {
		t.Fatalf("post again: %v", err)
	}
	if doc.number != "JV/2026/03/0001" {
		t.Errorf("posted as %s, want JV/2026/03/0001: the failed post gave its number back", doc.number)
	}
}

func TestAPeriodRefusesToCloseNamingEachPendingKindByTheLabelItRegistered(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, submitted: 2}
	ledger := lifecycleWith(t, b, doc)
	years, err := ledger.FiscalYears(ctx, core.Page{Number: 1, Size: 1})
	if err != nil {
		t.Fatalf("list fiscal years: %v", err)
	}
	january := years.Items[0].Periods[0]

	_, err = ledger.CloseFiscalPeriod(ctx, b.by, january.ID, int(january.Version))

	pending, ok := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](err)
	if !ok {
		t.Fatalf("close January: %v, want it refused for the documents still submitted", err)
	}
	if want := []finance.PendingDocuments{{DocumentType: testDocument, Label: "Dokumen Uji", Count: 2}}; !slices.Equal(pending.Documents, want) {
		t.Errorf("pending = %+v, want %+v", pending.Documents, want)
	}
	if want := "Periode Fiskal masih memuat 2 Dokumen Uji berstatus Diajukan; posting atau kembalikan ke Draf dulu"; pending.Error() != want {
		t.Errorf("refusal = %q, want %q", pending.Error(), want)
	}
}

func TestOnlyADocumentRegisteringAControlAccountPostsToIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	receivables := b.mapReceivables(t)
	// Cash received against receivables.
	collection := b.salaryJournal("").JournalRequest
	collection.Lines[0].AccountID, collection.Lines[1].AccountID = b.cash.ID, receivables.ID

	for _, tc := range []struct {
		name     string
		controls []finance.AccountMappingCode
		want     string
	}{
		{"registered without it", nil, "lines.1.account_id CONTROL_ACCOUNT"},
		{"registered with AR_TRADE", []finance.AccountMappingCode{finance.AccountMappingARTrade}, "not rejected: <nil>"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, journal: &collection, controls: tc.controls}
			ledger := lifecycleWith(t, b, doc)
			if got := rejection(ledger.SubmitDocument(ctx, b.by, doc.ref())); got != tc.want {
				t.Fatalf("submit: %s, want %s", got, tc.want)
			}
			if doc.status != finance.DocumentSubmitted {
				return
			}
			if err := ledger.PostDocument(ctx, b.by, doc.ref()); err != nil {
				t.Errorf("post to the control account it registered: %v", err)
			}
		})
	}
}

func TestAControlAccountRefusalNamesTheDocumentsRegisteredForIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	receivables := b.mapReceivables(t)
	collection := b.salaryJournal("").JournalRequest
	collection.Lines[0].AccountID, collection.Lines[1].AccountID = b.cash.ID, receivables.ID
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, journal: &collection}
	poster := (&fakeDocument{controls: []finance.AccountMappingCode{finance.AccountMappingARTrade}}).registration(b)
	poster.Type, poster.Label = "TEST_RECEIVABLE", "Piutang Uji"
	ledger, err := finance.New(b.pool, b.core, time.Now, adapter(doc.registration(b)), adapter(poster))
	if err != nil {
		t.Fatalf("register the test documents: %v", err)
	}

	err = ledger.SubmitDocument(ctx, b.by, doc.ref())

	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok || len(rejected.Violations) != 1 {
		t.Fatalf("submit: %v, want one CONTROL_ACCOUNT violation", err)
	}
	if got, want := rejected.Violations[0].Message, "Akun 1201 adalah akun kontrol Piutang Usaha; hanya Piutang Uji yang dapat mempostingnya"; got != want {
		t.Errorf("message = %q, want %q", got, want)
	}
}
