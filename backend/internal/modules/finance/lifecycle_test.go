package finance_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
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
	// submitted is how many documents of its kind CountDated finds in any range.
	submitted int64
	// entryID is the Journal Entry it posted, once POSTED.
	entryID uuid.UUID
	// effects registers a Posting effect, a void check and a Void effect, each recording in
	// events what it was given; failPost and failVoid make the effects fail, and voidViolations
	// are what the void check finds.
	effects            bool
	failPost, failVoid error
	voidViolations     []finance.PostingViolation
	// events are the checks, effects and status writes, in the order the lifecycle ran them.
	events []string
	checks int
	// posted and voided are what the effects were last given.
	posted finance.PostedDocument
	voided finance.VoidedDocument
	// reversalID is the Reversing Journal Entry the document was last marked VOIDED with.
	reversalID uuid.UUID
	// voiding, when set, runs inside the void check, before the document's own findings.
	voiding func()
	// locked and submitting, when set, run in the lifecycle's tx as the document is locked and as
	// it is marked SUBMITTED.
	locked, submitting func(tx pgx.Tx)
	// numbered, when set, registers the document as numbered per scope under that template,
	// and scope is the one its post check says numbers it.
	numbered *core.SequenceTemplate
	scope    core.DocumentScope
}

// scopedDocument is the document type of the fakes that are numbered per scope: no migration
// gives it a Document Sequence.
const scopedDocument core.DocumentType = "TEST_DOCUMENT"

func (f *fakeDocument) registration(b books) finance.SourceDocument {
	sequence := core.DocumentTypeManualJournal
	if f.numbered != nil {
		sequence = scopedDocument
	}
	move := func(to finance.DocumentStatus) func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) {
		return func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) {
			f.status, f.version = to, f.version+1
			return 1, nil
		}
	}
	return finance.SourceDocument{
		Type: testDocument, Label: "Dokumen Uji", ControlAccounts: f.controls, Sequence: sequence, ScopedSequence: f.numbered, ErrNotFound: core.NotFound("dokumen uji tidak ditemukan"),
		Lock: func(_ context.Context, tx pgx.Tx, _ uuid.UUID) (finance.LockedDocument, error) {
			if f.locked != nil {
				f.locked(tx)
			}
			locked := finance.LockedDocument{Status: f.status, Version: f.version}
			if f.entryID != uuid.Nil {
				locked.JournalEntryID = &f.entryID
			}
			return locked, nil
		},
		Check: func(_ context.Context, _ pgx.Tx, _ uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
			f.checks++
			f.events = append(f.events, "check "+string(stage))
			journal := b.salaryJournal()
			if f.journal != nil {
				journal = *f.journal
			}
			if f.incomplete {
				journal.Lines = journal.Lines[:1]
			}
			check := finance.DocumentCheck{
				Journal: journal, Violations: f.violations, JournalIncomplete: f.incomplete,
				Describe: func(number string) string { return "Dokumen " + number },
				Scope:    f.scope,
			}
			if f.effects {
				// What the check worked out reaches the effect without being worked out again.
				workedOut := fmt.Sprintf("check #%d", f.checks)
				check.AfterPost = func(_ context.Context, _ pgx.Tx, posted finance.PostedDocument) error {
					f.posted = posted
					f.events = append(f.events, fmt.Sprintf("after post %s %s from %s", posted.Number, posted.JournalEntryID, workedOut))
					return f.failPost
				}
			}
			return check, nil
		},
		MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
			if f.submitting != nil {
				f.submitting(tx)
			}
			return move(finance.DocumentSubmitted)(ctx, tx, w)
		},
		MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
			return move(finance.DocumentDraft)(ctx, tx, w.DocumentWrite)
		},
		MarkPosted: func(_ context.Context, _ pgx.Tx, w finance.PostedWrite) (int64, error) {
			if len(f.postedWrites) > 0 {
				rows := f.postedWrites[0]
				f.postedWrites = f.postedWrites[1:]
				return rows, nil
			}
			f.events = append(f.events, fmt.Sprintf("mark posted %s %s", w.Number, w.JournalEntryID))
			f.status, f.version, f.number, f.entryID = finance.DocumentPosted, f.version+1, w.Number, w.JournalEntryID
			return 1, nil
		},
		MarkVoided: func(_ context.Context, _ pgx.Tx, w finance.VoidedWrite) (int64, error) {
			f.events = append(f.events, fmt.Sprintf("mark voided %s", w.ReversalID))
			f.status, f.version, f.reversalID = finance.DocumentVoided, f.version+1, w.ReversalID
			return 1, nil
		},
		Delete:       func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) { return 1, nil },
		MarkApproved: func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) { return 1, nil },
		CountDated: func(context.Context, pgx.Tx, finance.DocumentStatus, time.Time, time.Time) (int64, error) {
			return f.submitted, nil
		},
		CheckVoid: f.checkVoid(),
	}
}

// checkVoid is the fake's void check: it finds nothing unless the fake registers effects.
func (f *fakeDocument) checkVoid() func(context.Context, pgx.Tx, uuid.UUID, finance.DocumentVoid) (finance.VoidCheck, error) {
	return func(context.Context, pgx.Tx, uuid.UUID, finance.DocumentVoid) (finance.VoidCheck, error) {
		if f.voiding != nil {
			f.voiding()
		}
		if !f.effects {
			return finance.VoidCheck{}, nil
		}
		f.events = append(f.events, "check void")
		return finance.VoidCheck{
			Violations: f.voidViolations,
			AfterVoid: func(_ context.Context, _ pgx.Tx, voided finance.VoidedDocument) error {
				f.voided = voided
				f.events = append(f.events, fmt.Sprintf("after void %s on %s", voided.ReversalID, voided.Date.Format(time.DateOnly)))
				return f.failVoid
			},
		}, nil
	}
}

// lifecycleWith is finance on b's database with doc registered beside the Manual Journal.
func lifecycleWith(t *testing.T, b books, doc *fakeDocument) finance.Service {
	t.Helper()
	ledger, err := finance.New(b.Pool, b.Core, time.Now, noReceivables, noTermReferenced, noVATDocuments, adapter(doc.registration(b)))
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
	salaries := b.Salaries
	if _, err := b.Finance.UpdateAccount(ctx, b.By(), salaries.ID, finance.AccountChange{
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

	err := lifecycleWith(t, b, doc).SubmitDocument(ctx, b.By(), doc.ref())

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

	err := lifecycleWith(t, b, doc).SubmitDocument(ctx, b.By(), doc.ref())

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

	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); !errors.Is(err, core.ErrVersionConflict) {
		t.Fatalf("post whose status write changes nothing: %v, want a version conflict", err)
	}
	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); err != nil {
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

	_, err = ledger.CloseFiscalPeriod(ctx, b.By(), january.ID, int(january.Version))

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
	receivables := b.Receivables
	// Cash received against receivables.
	collection := b.salaryJournal()
	collection.Lines[0].AccountID, collection.Lines[1].AccountID = b.Cash.ID, receivables.ID

	for _, tc := range []struct {
		name     string
		controls []finance.AccountMappingCode
		want     string
	}{
		// Every kind is refused unless it registers the control account, so a module added later
		// cannot reach Piutang Usaha by default (ADR 0013).
		{"registered without it", nil, "lines.1.account_id CONTROL_ACCOUNT"},
		{"registered with AR_TRADE", []finance.AccountMappingCode{finance.AccountMappingARTrade}, "not rejected: <nil>"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, journal: &collection, controls: tc.controls}
			ledger := lifecycleWith(t, b, doc)
			if got := rejection(ledger.SubmitDocument(ctx, b.By(), doc.ref())); got != tc.want {
				t.Fatalf("submit: %s, want %s", got, tc.want)
			}
			// Posting checks again: a document submitted before the control account was mapped is
			// refused all the same.
			doc.status, doc.version = finance.DocumentSubmitted, 2
			if got := rejection(ledger.PostDocument(ctx, b.By(), doc.ref())); got != tc.want {
				t.Fatalf("post: %s, want %s", got, tc.want)
			}
			if doc.status != finance.DocumentPosted {
				return
			}
			// Its reversal mirrors what was valid when it posted.
			if err := ledger.VoidDocument(ctx, b.By(), doc.ref(), finance.DocumentVoid{Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: "Faktur dibatalkan"}); err != nil {
				t.Errorf("void what posted to the control account it registered: %v", err)
			}
		})
	}
}

func TestAControlAccountRefusalNamesTheDocumentsRegisteredForIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	receivables := b.Receivables
	collection := b.salaryJournal()
	collection.Lines[0].AccountID, collection.Lines[1].AccountID = b.Cash.ID, receivables.ID
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, journal: &collection}
	poster := (&fakeDocument{controls: []finance.AccountMappingCode{finance.AccountMappingARTrade}}).registration(b)
	poster.Type, poster.Label = "TEST_RECEIVABLE", "Piutang Uji"
	ledger, err := finance.New(b.Pool, b.Core, time.Now, noReceivables, noTermReferenced, noVATDocuments, adapter(doc.registration(b)), adapter(poster))
	if err != nil {
		t.Fatalf("register the test documents: %v", err)
	}

	err = ledger.SubmitDocument(ctx, b.By(), doc.ref())

	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok || len(rejected.Violations) != 1 {
		t.Fatalf("submit: %v, want one CONTROL_ACCOUNT violation", err)
	}
	if got, want := rejected.Violations[0].Message, "Akun 1201 adalah akun kontrol Piutang Usaha; hanya Piutang Uji yang dapat mempostingnya"; got != want {
		t.Errorf("message = %q, want %q", got, want)
	}
}

var errEffectFailed = errors.New("the effect failed")

// postedWithEffects is a fake document with effects, posted through ledger, its events cleared.
func postedWithEffects(t *testing.T, b books) (*fakeDocument, finance.Service) {
	t.Helper()
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, effects: true}
	ledger := lifecycleWith(t, b, doc)
	if err := ledger.PostDocument(context.Background(), b.By(), doc.ref()); err != nil {
		t.Fatalf("post: %v", err)
	}
	doc.events = nil
	return doc, ledger
}

func TestAPostingEffectRunsWithTheNumberAndJournalEntryBeforeTheStatusWrite(t *testing.T) {
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, effects: true}

	if err := lifecycleWith(t, b, doc).PostDocument(context.Background(), b.By(), doc.ref()); err != nil {
		t.Fatalf("post: %v", err)
	}

	if doc.entryID == uuid.Nil {
		t.Fatal("posted without a Journal Entry")
	}
	want := []string{
		"check POST",
		fmt.Sprintf("after post JV/2026/03/0001 %s from check #1", doc.entryID),
		fmt.Sprintf("mark posted JV/2026/03/0001 %s", doc.entryID),
	}
	if !slices.Equal(doc.events, want) {
		t.Errorf("events = %q, want %q", doc.events, want)
	}
}

func TestAFailingPostingEffectUndoesThePostAndGivesTheNumberBack(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, effects: true, failPost: errEffectFailed}
	ledger := lifecycleWith(t, b, doc)

	err := ledger.PostDocument(ctx, b.By(), doc.ref())

	if !errors.Is(err, errEffectFailed) {
		t.Fatalf("post: %v, want the effect's error", err)
	}
	if doc.status != finance.DocumentSubmitted || doc.posted.JournalEntryID == uuid.Nil {
		t.Fatalf("document %s, effect given %+v; want it still SUBMITTED after the effect ran", doc.status, doc.posted)
	}
	if _, err := ledger.JournalEntry(ctx, doc.posted.JournalEntryID); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("the Journal Entry of the undone post: %v, want it gone", err)
	}
	doc.failPost = nil
	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); err != nil {
		t.Fatalf("post again: %v", err)
	}
	if doc.number != "JV/2026/03/0001" {
		t.Errorf("posted as %s, want JV/2026/03/0001: the undone post gave its number back", doc.number)
	}
}

func TestAVoidEffectRunsWithTheReversalBeforeTheStatusWrite(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc, ledger := postedWithEffects(t, b)
	voidDate := time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC)

	if err := ledger.VoidDocument(ctx, b.By(), doc.ref(), finance.DocumentVoid{Date: voidDate, Reason: "Salah input"}); err != nil {
		t.Fatalf("void: %v", err)
	}

	reversal, err := ledger.JournalEntry(ctx, doc.voided.ReversalID)
	if err != nil || reversal.ReversesJournalEntryID == nil || *reversal.ReversesJournalEntryID != doc.entryID {
		t.Fatalf("the effect was given %s: %+v, %v; want the Reversing Journal Entry of %s", doc.voided.ReversalID, reversal, err, doc.entryID)
	}
	want := []string{
		"check void",
		fmt.Sprintf("after void %s on 2026-04-02", reversal.ID),
		fmt.Sprintf("mark voided %s", reversal.ID),
	}
	if !slices.Equal(doc.events, want) {
		t.Errorf("events = %q, want %q", doc.events, want)
	}
}

func TestAFailingVoidEffectUndoesTheVoid(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc, ledger := postedWithEffects(t, b)
	doc.failVoid = errEffectFailed
	void := finance.DocumentVoid{Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: "Salah input"}

	err := ledger.VoidDocument(ctx, b.By(), doc.ref(), void)

	if !errors.Is(err, errEffectFailed) {
		t.Fatalf("void: %v, want the effect's error", err)
	}
	if doc.status != finance.DocumentPosted || doc.voided.ReversalID == uuid.Nil {
		t.Fatalf("document %s, effect given %+v; want it still POSTED after the effect ran", doc.status, doc.voided)
	}
	if _, err := ledger.JournalEntry(ctx, doc.voided.ReversalID); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("the Reversing Journal Entry of the undone void: %v, want it gone", err)
	}
	doc.failVoid = nil
	if err := ledger.VoidDocument(ctx, b.By(), doc.ref(), void); err != nil {
		t.Errorf("void again, the Journal Entry no longer reversed: %v", err)
	}
}

func TestAVoidCheckIsRefusedTogetherWithTheReversalsOwnRefusal(t *testing.T) {
	paid := finance.PostingViolation{Code: "INVOICE_PAID", Field: "payments", Message: "Faktur sudah dilunasi"}
	for _, tc := range []struct {
		name   string
		closed bool
		want   []string
	}{
		{"in an open period", false, []string{"payments INVOICE_PAID"}},
		{"dated in a closed period", true, []string{"payments INVOICE_PAID", "void_date FISCAL_PERIOD_CLOSED"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			b := newBooks(t)
			doc, ledger := postedWithEffects(t, b)
			doc.voidViolations = []finance.PostingViolation{paid}
			if tc.closed {
				b.CloseThrough(t, time.March)
			}

			err := ledger.VoidDocument(ctx, b.By(), doc.ref(), finance.DocumentVoid{Date: time.Date(2026, time.March, 31, 0, 0, 0, 0, time.UTC), Reason: "Salah input"})

			if got := rejection(err); got != strings.Join(tc.want, ", ") {
				t.Errorf("void: %s, want one rejection naming %s, the document's own first", got, strings.Join(tc.want, ", "))
			}
			if want := []string{"check void"}; !slices.Equal(doc.events, want) || doc.status != finance.DocumentPosted {
				t.Errorf("document %s after %q; want it still POSTED, its Void effect not run", doc.status, doc.events)
			}
			doc.voidViolations = nil
			if err := ledger.VoidDocument(ctx, b.By(), doc.ref(), finance.DocumentVoid{Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: "Salah input"}); err != nil {
				t.Errorf("void once nothing refuses it: %v, want the refused void to have reversed nothing", err)
			}
		})
	}
}

// Only the documents of payables post to Utang Usaha, and none is built yet, so a fake one stands
// for them here.
func TestTheAPTradeMappingLocksOnceItsAccountHasJournalEntryLines(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	bill := b.salaryJournal()
	bill.Lines[1].AccountID = b.Payables.ID
	doc := &fakeDocument{id: uuid.New(), status: finance.DocumentSubmitted, version: 2, journal: &bill, controls: []finance.AccountMappingCode{finance.AccountMappingAPTrade}}
	ledger := lifecycleWith(t, b, doc)
	if err := ledger.PostDocument(ctx, b.By(), doc.ref()); err != nil {
		t.Fatalf("post to Utang Usaha: %v", err)
	}
	other := b.Leaf(t, "2002", "Utang Usaha Lain", finance.AccountTypeLiability, "TRADE_PAYABLES")

	_, err := ledger.MapAccount(ctx, b.By(), finance.AccountMappingAPTrade, other.ID, 1)

	if _, locked := errors.AsType[*finance.AccountMappingLockedError](err); !locked {
		t.Fatalf("move a used AP_TRADE: %v, want it locked", err)
	}
	if want := "pemetaan Utang Usaha terkunci"; !strings.Contains(err.Error(), want) {
		t.Errorf("error = %q, want it to say %q", err, want)
	}
}
