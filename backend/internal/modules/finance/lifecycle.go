package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// SourceDocumentLifecycle runs every Document Status action of a registered Source Document
// (ADR 0015). Each action locks the document FOR UPDATE in one transaction and needs ref.Version
// to still be its current version and the document to be in the status the action starts from;
// otherwise it fails with ErrVersionConflict, as it does when a status write changes no row. An
// invalid ref.Version is a *core.ValidationError before any transaction, and a document that
// does not exist is its own SourceDocument.ErrNotFound. Actions return nothing: callers read the
// document again once the transaction commits.
type SourceDocumentLifecycle interface {
	// SubmitDocument moves a DRAFT to SUBMITTED once it passes the document's submit check and
	// every Posting Engine rule, which holds its Fiscal Period FOR SHARE. A document breaking any
	// is one *PostingRejectedError naming every violation, the document's own first, and nothing
	// it wrote stays.
	SubmitDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error
	// ReturnDocumentToDraft sends a SUBMITTED document back to DRAFT, withdrawn by its submitter
	// or rejected by its reviewer, and records who did it, when, and why (the Return Reason).
	// reason is trimmed, at most core.MaxLongText characters, and required unless by submitted the
	// document; either failing is a *core.ValidationError on reason.
	ReturnDocumentToDraft(ctx context.Context, by uuid.UUID, ref DocumentRef, reason string) error
	// ApproveDocument records the Approval of a SUBMITTED document by by (ADR 0026), bumping its
	// version; its status stays SUBMITTED. It is a *PostingRejectedError when the kind needs no
	// Approval, or by submitted the document, and ErrVersionConflict when it is approved already.
	// Returning the document to DRAFT drops the Approval.
	ApproveDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error
	// PostDocument posts a SUBMITTED document that holds the Approval its kind needs, and that by
	// may post: not their own submission while the Approval Settings forbid it (otherwise a
	// *PostingRejectedError, and no number is taken): every submit check runs again, then the document
	// takes the next official number for its date, the Posting Engine writes its Journal Entry, and
	// the document's Posting effect runs (DocumentCheck.AfterPost). A document failing anywhere
	// stays SUBMITTED and its number is given back.
	PostDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error
	// PreviewDocument answers the Journal Entry PostDocument would write for the SUBMITTED document
	// id of type t, running the same post check and Posting Engine rules in a transaction that is
	// always rolled back: it takes no number, writes nothing, and runs no Posting effect. A
	// document PostDocument would reject is the same *PostingRejectedError, and one that is not
	// SUBMITTED is ErrVersionConflict.
	PreviewDocument(ctx context.Context, t JournalSourceType, id uuid.UUID) (JournalPreview, error)
	// VoidDocument voids a POSTED document: its void check runs (SourceDocument.CheckVoid),
	// the Posting Engine writes the Reversing Journal Entry of its Journal Entry on void.Date, with the
	// same refusals, the document's Void effect runs, and the document becomes VOIDED. The void
	// check's violations and the reversal's are one *PostingRejectedError.
	VoidDocument(ctx context.Context, by uuid.UUID, ref DocumentRef, void DocumentVoid) error
	// UpdateDraft runs write, the document's own change, on a locked DRAFT at its current version.
	// write answers how many documents it changed; anything but one is ErrVersionConflict.
	UpdateDraft(ctx context.Context, by uuid.UUID, ref DocumentRef, write func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error)) error
	// DeleteDraft deletes a DRAFT.
	DeleteDraft(ctx context.Context, by uuid.UUID, ref DocumentRef) error
}

// JournalPreview is a Journal Entry before its document is posted: it has no number, and no one
// has written it.
type JournalPreview struct {
	EntryDate time.Time
	Lines     []JournalEntryLine
}

// DocumentRef names a Source Document at the version its caller read.
type DocumentRef struct {
	Type    JournalSourceType
	ID      uuid.UUID
	Version int
}

// DocumentVoid is what voiding a Source Document asks for: the date of its Reversing Journal
// Entry and why it is voided.
type DocumentVoid struct {
	Date   time.Time
	Reason string
}

// DocumentStatus is where a Source Document is in DRAFT → SUBMITTED → POSTED → VOIDED.
type DocumentStatus string

const (
	DocumentDraft     DocumentStatus = "DRAFT"
	DocumentSubmitted DocumentStatus = "SUBMITTED"
	DocumentPosted    DocumentStatus = "POSTED"
	DocumentVoided    DocumentStatus = "VOIDED"
)

// CheckStage says which action a SourceDocument.Check runs for. A submit check may write, such
// as freezing what the document names; a post check only reads.
type CheckStage string

const (
	CheckSubmit CheckStage = "SUBMIT"
	CheckPost   CheckStage = "POST"
)

// LockedDocument is a Source Document as its row lock reads it.
type LockedDocument struct {
	Status  DocumentStatus
	Version int32
	// JournalEntryID is the Journal Entry a POSTED document posted; nil before.
	JournalEntryID *uuid.UUID
	// SubmittedByUserID is who submitted a document that has left DRAFT; nil in DRAFT.
	SubmittedByUserID *uuid.UUID
	// Approved says the document holds an Approval.
	Approved bool
}

// DocumentCheck is what a SourceDocument.Check finds: the journal the document posts, each field
// names as the document does, and the violations only the document itself can see.
type DocumentCheck struct {
	Journal    JournalRequest
	Violations []PostingViolation
	// JournalIncomplete says the document lacks what its journal needs to balance, e.g. a line or
	// a Total above zero, and Violations already say so; the Posting Engine's JOURNAL_UNBALANCED
	// is then not repeated.
	JournalIncomplete bool
	// Scope is the scope whose Document Sequence numbers the document when posted: set by the post
	// check of a document registered with SourceDocument.ScopedSequence, zero otherwise.
	Scope core.DocumentScope
	// Describe is the description of the Journal Entry posted under number; required.
	Describe func(number string) string
	// AfterPost, when a post check sets it, is the document's Posting effect: what posting does
	// besides its journal, such as writing the Stock Ledger, through the Service of the book's
	// owner. It runs in the post's tx once the Journal Entry is written and before MarkPosted, and
	// carries what the check worked out under its locks, so nothing is worked out twice. An error
	// undoes the whole post: the document stays SUBMITTED and its number is given back. A submit
	// check's AfterPost is never run.
	AfterPost func(ctx context.Context, tx pgx.Tx, posted PostedDocument) error
}

// PostedDocument is what posting gave a document by the time its Posting effect runs.
type PostedDocument struct {
	Number         string
	JournalEntryID uuid.UUID
}

// VoidCheck is what a SourceDocument.CheckVoid finds: the prerequisites voiding the document
// breaks, such as a payment still POSTED against it, and its Void effect.
type VoidCheck struct {
	// Violations each carry their own stable Code. They are rejected together with whatever
	// refuses the reversal itself, e.g. a void date in a closed Fiscal Period, the document's own
	// first, as one *PostingRejectedError.
	Violations []PostingViolation
	// AfterVoid, when set, is the document's Void effect, e.g. cancelling the Withholding
	// Certificate it made. It runs in the void's tx once the Reversing Journal Entry is written and
	// before MarkVoided; an error undoes the whole void.
	AfterVoid func(ctx context.Context, tx pgx.Tx, voided VoidedDocument) error
}

// VoidedDocument is what voiding gave a document by the time its Void effect runs.
type VoidedDocument struct {
	ReversalID uuid.UUID
	Date       time.Time
}

// DocumentWrite is a status write on the document ID, at its locked Version, by the User By at At.
type DocumentWrite struct {
	ID      uuid.UUID
	Version int32
	At      time.Time
	By      uuid.UUID
}

// ReturnedWrite marks a document DRAFT again, returned by the User of its DocumentWrite for
// Reason, which is nil when the submitter withdrew it without one.
type ReturnedWrite struct {
	DocumentWrite
	Reason *string
}

// PostedWrite marks a document POSTED under Number with the Journal Entry it posted.
type PostedWrite struct {
	DocumentWrite
	Number         string
	JournalEntryID uuid.UUID
}

// VoidedWrite marks a document VOIDED on VoidDate for Reason, reversed by ReversalID.
type VoidedWrite struct {
	DocumentWrite
	VoidDate   time.Time
	Reason     string
	ReversalID uuid.UUID
}

// SourceDocument is the adapter one Source Document gives the lifecycle, over its owner's store
// (ADR 0015). Every function runs inside the lifecycle's tx. Each status write writes only the
// status and its audit columns, provided the document still has w.Version and the status the
// action starts from, and answers how many documents it changed.
type SourceDocument struct {
	Type JournalSourceType
	// Label is the document kind as the User reads it, as a Fiscal Period refusing to close over
	// documents still SUBMITTED names them.
	Label string
	// ControlAccounts are the control account mappings the document may post to (ADR 0013), e.g.
	// AR_TRADE for a receivables document; a control account it does not name is closed to it.
	ControlAccounts []AccountMappingCode
	// CashFlowLine, when set, is the Laporan Arus Kas line that the whole of the document's cash
	// counts on (CashFlowFromCustomers or CashFlowToVendors). Without it each counterpart line
	// counts by its Account's Report Line.
	CashFlowLine CashFlowLine
	// Sequence is the Document Sequence numbering the document when it is posted.
	Sequence core.DocumentType
	// ScopedSequence, when set, says the document is numbered per scope (e.g. per Cash Account)
	// and gives the template each scope's Document Sequence is created from. Its post check then
	// names the scope in DocumentCheck.Scope; without it the document has one Document Sequence.
	ScopedSequence *core.SequenceTemplate
	// ErrNotFound is the document's own "not found" error.
	ErrNotFound error
	// Lock locks the document id FOR UPDATE; pgx.ErrNoRows when there is none.
	Lock func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error)
	// Check runs the document's own checks for stage and builds its journal. A submit check may
	// write, e.g. freezing what the document names; a rejection rolls that back with tx.
	Check         func(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error)
	MarkSubmitted func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error)
	MarkDraft     func(ctx context.Context, tx pgx.Tx, w ReturnedWrite) (int64, error)
	MarkPosted    func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error)
	MarkVoided    func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error)
	Delete        func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error)
	// CountDated counts the documents in status dated from from to to, by the date they post on: what
	// closing a Fiscal Period refuses over or warns of.
	CountDated func(ctx context.Context, tx pgx.Tx, status DocumentStatus, from, to time.Time) (int64, error)
	// CountAwaitingTaxInvoice, optional, counts the POSTED documents dated from from to to whose
	// Faktur Pajak is not recorded, as their own list queues them.
	CountAwaitingTaxInvoice func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error)
	// MarkApproved records the Approval of a SUBMITTED document (ADR 0026), and Lock reads it as
	// Approved. MarkDraft drops it.
	MarkApproved func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error)
	// CheckVoid, optional, checks what voiding the locked POSTED document id as void asks needs
	// besides its reversal. It runs before the reversal; a document without it voids on the
	// reversal alone.
	CheckVoid func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void DocumentVoid) (VoidCheck, error)
}

// DocumentAdapter builds the SourceDocument of another module once finance exists, so that its
// checks may go through finance too, e.g. to lock the Tax Codes the document names. finance.New
// calls it with the Service it returns.
type DocumentAdapter func(ledger Service) SourceDocument

// missingParts names what a registration lacks.
func (d SourceDocument) missingParts() []string {
	var missing []string
	if d.Type == "" {
		missing = append(missing, "Type")
	}
	if d.Label == "" {
		missing = append(missing, "Label")
	}
	if d.CountDated == nil {
		missing = append(missing, "CountDated")
	}
	if d.Sequence == "" {
		missing = append(missing, "Sequence")
	}
	if d.ErrNotFound == nil {
		missing = append(missing, "ErrNotFound")
	}
	for name, isNil := range map[string]bool{
		"Lock": d.Lock == nil, "Check": d.Check == nil, "MarkSubmitted": d.MarkSubmitted == nil, "MarkDraft": d.MarkDraft == nil,
		"MarkApproved": d.MarkApproved == nil, "MarkPosted": d.MarkPosted == nil, "MarkVoided": d.MarkVoided == nil, "Delete": d.Delete == nil,
	} {
		if isNil {
			missing = append(missing, name)
		}
	}
	slices.Sort(missing)
	return missing
}

// registerDocuments is documents checked for registration: each complete, and no type twice.
func registerDocuments(documents []SourceDocument) ([]SourceDocument, error) {
	seen := map[JournalSourceType]bool{}
	for _, d := range documents {
		if missing := d.missingParts(); len(missing) > 0 {
			return nil, fmt.Errorf("register source document %q: missing %s", d.Type, strings.Join(missing, ", "))
		}
		if !errors.Is(d.ErrNotFound, core.ErrNotFound) {
			return nil, fmt.Errorf("register source document %q: ErrNotFound does not wrap core.ErrNotFound", d.Type)
		}
		if d.ScopedSequence != nil {
			if err := d.ScopedSequence.Validate(); err != nil {
				return nil, fmt.Errorf("register source document %q: ScopedSequence: %w", d.Type, err)
			}
		}
		for _, code := range d.ControlAccounts {
			if demand, ok := demandOf(code); !ok || !demand.isControlAccount() {
				return nil, fmt.Errorf("register source document %q: %s is not a control account", d.Type, code)
			}
		}
		if seen[d.Type] {
			return nil, fmt.Errorf("register source document %q: registered twice", d.Type)
		}
		seen[d.Type] = true
	}
	return documents, nil
}

func (s *service) document(t JournalSourceType) (SourceDocument, error) {
	i := slices.IndexFunc(s.documents, func(d SourceDocument) bool { return d.Type == t })
	if i < 0 {
		return SourceDocument{}, fmt.Errorf("source document %q is not registered with the lifecycle", t)
	}
	return s.documents[i], nil
}

// lockedAction is an action on a document locked at its current version, inside tx.
type lockedAction func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error

// act runs action on ref's document, provided it is still at ref.Version and in status from.
func (s *service) act(ctx context.Context, by uuid.UUID, ref DocumentRef, from DocumentStatus, action lockedAction) error {
	if err := requireVersion(ref.Version); err != nil {
		return err
	}
	doc, err := s.document(ref.Type)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		locked, err := doc.Lock(ctx, tx, ref.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			return doc.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("lock %s: %w", ref.Type, err)
		}
		// Moving on from a status bumps the version too, so either mismatch means the document
		// changed since it was read.
		if !core.IsCurrentVersion(ref.Version, locked.Version) || locked.Status != from {
			return ErrVersionConflict
		}
		return action(tx, doc, locked, DocumentWrite{ID: ref.ID, Version: locked.Version, At: s.now(), By: by})
	})
}

// changedOne is the outcome of a write meant to change exactly the one document.
func changedOne(rows int64, err error, what string) error {
	if err != nil {
		return fmt.Errorf("%s: %w", what, err)
	}
	if rows != 1 {
		return ErrVersionConflict
	}
	return nil
}

func (s *service) SubmitDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error {
	return s.act(ctx, by, ref, DocumentDraft, func(tx pgx.Tx, doc SourceDocument, _ LockedDocument, w DocumentWrite) error {
		if _, _, err := s.checkDocument(ctx, tx, doc, ref.ID, CheckSubmit); err != nil {
			return err
		}
		rows, err := doc.MarkSubmitted(ctx, tx, w)
		return changedOne(rows, err, fmt.Sprintf("mark %s submitted", doc.Type))
	})
}

func (s *service) ReturnDocumentToDraft(ctx context.Context, by uuid.UUID, ref DocumentRef, reason string) error {
	reason = strings.TrimSpace(reason)
	if fields := core.AppendTooLong(nil, "reason", reason, core.MaxLongText); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return s.act(ctx, by, ref, DocumentSubmitted, func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error {
		why := core.OptionalText(reason)
		if why == nil && (locked.SubmittedByUserID == nil || *locked.SubmittedByUserID != by) {
			return core.InvalidField("reason", "wajib diisi karena bukan Anda yang mengajukan")
		}
		rows, err := doc.MarkDraft(ctx, tx, ReturnedWrite{DocumentWrite: w, Reason: why})
		return changedOne(rows, err, fmt.Sprintf("return %s to draft", doc.Type))
	})
}

func (s *service) PostDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error {
	return s.act(ctx, by, ref, DocumentSubmitted, func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error {
		if err := s.holdToApprovalSettings(ctx, tx, by, doc, locked); err != nil {
			return err
		}
		check, _, err := s.checkDocument(ctx, tx, doc, ref.ID, CheckPost)
		if err != nil {
			return err
		}
		// The number is taken in this transaction: if posting fails, it is given back.
		number, err := s.numberDocument(ctx, tx, doc, check)
		if err != nil {
			return fmt.Errorf("number %s: %w", doc.Type, err)
		}
		entryID, err := s.postJournal(ctx, tx, postJournalRequest{
			JournalRequest: check.Journal, SourceType: doc.Type, SourceID: ref.ID, SourceNumber: number,
			Description: check.Describe(number), By: by,
		})
		if err != nil {
			return err
		}
		if check.AfterPost != nil {
			if err := check.AfterPost(ctx, tx, PostedDocument{Number: number, JournalEntryID: entryID}); err != nil {
				return fmt.Errorf("posting effect of %s: %w", doc.Type, err)
			}
		}
		rows, err := doc.MarkPosted(ctx, tx, PostedWrite{DocumentWrite: w, Number: number, JournalEntryID: entryID})
		return changedOne(rows, err, fmt.Sprintf("mark %s posted", doc.Type))
	})
}

func (s *service) PreviewDocument(ctx context.Context, t JournalSourceType, id uuid.UUID) (JournalPreview, error) {
	doc, err := s.document(t)
	if err != nil {
		return JournalPreview{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return JournalPreview{}, fmt.Errorf("begin preview of %s: %w", t, err)
	}
	// Never committed: it takes the Posting Engine's locks of a Posting, in the same order, and keeps
	// nothing. It asks for no Approval, so it leaves the Approval Settings alone.
	defer func() { _ = tx.Rollback(ctx) }()
	locked, err := doc.Lock(ctx, tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return JournalPreview{}, doc.ErrNotFound
	}
	if err != nil {
		return JournalPreview{}, fmt.Errorf("lock %s: %w", t, err)
	}
	if locked.Status != DocumentSubmitted {
		return JournalPreview{}, ErrVersionConflict
	}
	check, lines, err := s.checkDocument(ctx, tx, doc, id, CheckPost)
	if err != nil {
		return JournalPreview{}, err
	}
	if fields := lineErrors(check.Journal); len(fields) > 0 {
		return JournalPreview{}, &core.ValidationError{Fields: fields}
	}
	return s.previewOf(ctx, tx, check.Journal, lines)
}

// previewOf is req, whose lines the Posting Engine resolved as lines, as the Journal Entry it
// would write, naming the Accounts and Cost Centers inside tx.
func (s *service) previewOf(ctx context.Context, tx pgx.Tx, req JournalRequest, lines []JournalRequestLine) (JournalPreview, error) {
	accountIDs := make([]uuid.UUID, 0, len(lines))
	var costCenterIDs []uuid.UUID
	for _, l := range lines {
		accountIDs = append(accountIDs, l.AccountID)
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	rows, err := s.q.WithTx(tx).ListAccountRefs(ctx, accountIDs)
	if err != nil {
		return JournalPreview{}, fmt.Errorf("name the accounts of the journal preview: %w", err)
	}
	accounts := make(map[uuid.UUID]AccountRef, len(rows))
	for _, row := range rows {
		accounts[row.ID] = AccountRef(row)
	}
	costCenters, err := s.core.CostCenterRefsIn(ctx, tx, costCenterIDs)
	if err != nil {
		return JournalPreview{}, fmt.Errorf("look up cost centers of the journal preview: %w", err)
	}
	preview := JournalPreview{EntryDate: req.Date, Lines: make([]JournalEntryLine, 0, len(lines))}
	for _, l := range lines {
		line := JournalEntryLine{
			Account: accounts[l.AccountID], Side: l.Side, CurrencyCode: req.CurrencyCode, ExchangeRate: req.ExchangeRate,
			AmountTx: l.AmountTx, AmountBase: amountBase(l.AmountTx, req.ExchangeRate),
			Memo: db.TextOf(core.OptionalText(l.Memo)),
		}
		if l.CostCenterID != nil {
			ref := costCenters[*l.CostCenterID]
			line.CostCenter = &ref
		}
		preview.Lines = append(preview.Lines, line)
	}
	return preview, nil
}

// numberDocument numbers doc by its one sequence, or by that of the scope its post check names
// when it is registered with ScopedSequence; the two must agree.
func (s *service) numberDocument(ctx context.Context, tx pgx.Tx, doc SourceDocument, check DocumentCheck) (string, error) {
	if doc.ScopedSequence == nil {
		if check.Scope != (core.DocumentScope{}) {
			return "", fmt.Errorf("its post check names scope %s, but it is not registered with ScopedSequence", check.Scope.Code)
		}
		return s.core.NextDocumentNumber(ctx, tx, doc.Sequence, check.Journal.Date)
	}
	if check.Scope == (core.DocumentScope{}) {
		return "", errors.New("registered with ScopedSequence, its post check names no scope")
	}
	return s.core.NextScopedDocumentNumber(ctx, tx, core.ScopedNumbering{
		Type: doc.Sequence, Scope: check.Scope, Template: *doc.ScopedSequence,
	}, check.Journal.Date)
}

func (s *service) VoidDocument(ctx context.Context, by uuid.UUID, ref DocumentRef, void DocumentVoid) error {
	return s.act(ctx, by, ref, DocumentPosted, func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error {
		if locked.JournalEntryID == nil {
			return fmt.Errorf("posted %s %s has no journal entry", doc.Type, ref.ID)
		}
		// Locked before anything is read, so a Selesai cannot commit between the check and the
		// reversal, and the check's answer stays true until the void commits.
		if err := s.q.WithTx(tx).LockCashAccountsOfEntry(ctx, *locked.JournalEntryID); err != nil {
			return fmt.Errorf("lock cash accounts of journal entry %s: %w", *locked.JournalEntryID, err)
		}
		var check VoidCheck
		if doc.CheckVoid != nil {
			var err error
			if check, err = doc.CheckVoid(ctx, tx, ref.ID, void); err != nil {
				return fmt.Errorf("check void of %s: %w", doc.Type, err)
			}
		}
		reconciled, err := s.reconciledViolations(ctx, tx, *locked.JournalEntryID)
		if err != nil {
			return err
		}
		check.Violations = append(slices.Clone(check.Violations), reconciled...)
		reversalID, err := s.reverseJournal(ctx, tx, reverseJournalRequest{
			JournalEntryID: *locked.JournalEntryID, Date: void.Date, Reason: void.Reason, By: by,
		})
		// A reversal written despite the document's own violations is undone with tx.
		if err := withViolations(check.Violations, err); err != nil {
			return err
		}
		if check.AfterVoid != nil {
			if err := check.AfterVoid(ctx, tx, VoidedDocument{ReversalID: reversalID, Date: void.Date}); err != nil {
				return fmt.Errorf("void effect of %s: %w", doc.Type, err)
			}
		}
		rows, err := doc.MarkVoided(ctx, tx, VoidedWrite{
			DocumentWrite: w, VoidDate: void.Date, Reason: strings.TrimSpace(void.Reason), ReversalID: reversalID,
		})
		return changedOne(rows, err, fmt.Sprintf("mark %s voided", doc.Type))
	})
}

func (s *service) UpdateDraft(ctx context.Context, by uuid.UUID, ref DocumentRef, write func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error)) error {
	return s.act(ctx, by, ref, DocumentDraft, func(tx pgx.Tx, doc SourceDocument, _ LockedDocument, w DocumentWrite) error {
		rows, err := write(ctx, tx, w)
		return changedOne(rows, err, fmt.Sprintf("save %s", doc.Type))
	})
}

func (s *service) DeleteDraft(ctx context.Context, by uuid.UUID, ref DocumentRef) error {
	return s.act(ctx, by, ref, DocumentDraft, func(tx pgx.Tx, doc SourceDocument, _ LockedDocument, w DocumentWrite) error {
		rows, err := doc.Delete(ctx, tx, w)
		return changedOne(rows, err, fmt.Sprintf("delete %s", doc.Type))
	})
}

// reconciledViolations is why the Journal Entry may not be reversed while a completed Bank
// Reconciliation holds one of its lines as matched with the statement: reversing it would change
// a balance the statement was agreed to. Owned here rather than by each document's void check, so
// every Source Document is held to it. A Draft's ticks are only intentions and hold nothing.
func (s *service) reconciledViolations(ctx context.Context, tx pgx.Tx, entryID uuid.UUID) ([]PostingViolation, error) {
	completed, err := s.q.WithTx(tx).ListCompletedReconciliationsOfEntry(ctx, entryID)
	if err != nil {
		return nil, fmt.Errorf("read reconciliations of journal entry %s: %w", entryID, err)
	}
	violations := make([]PostingViolation, 0, len(completed))
	for _, r := range completed {
		violations = append(violations, PostingViolation{
			Code: PostingDocumentReconciled, Field: "bank_reconciliation", BankReconciliationID: r.ID,
			Message: "Dokumen ini sudah tercocokkan di rekonsiliasi rekening " + r.CashAccountName + " per " + core.FormatDate(r.StatementDate) + ". Buka kembali rekonsiliasi itu lebih dulu.",
		})
	}
	return violations, nil
}

// withViolations is err, what refused a reversal, with the document's own violations before it
// in one *PostingRejectedError. An err that is no such refusal, e.g. a void reason left empty,
// stands alone, since what the request lacks is fixed first.
func withViolations(own []PostingViolation, err error) error {
	rejected, isRejection := errors.AsType[*PostingRejectedError](err)
	switch {
	case err != nil && !isRejection, len(own) == 0:
		return err
	case isRejection:
		return &PostingRejectedError{Violations: append(slices.Clone(own), rejected.Violations...)}
	default:
		return &PostingRejectedError{Violations: slices.Clone(own)}
	}
}

// checkDocument runs the document's own check for stage and then every Posting Engine rule on its
// journal, holding its Fiscal Period FOR SHARE, and rejects with both sets of violations at once.
// Lines are the journal's, each Account Mapping resolved, as the Posting Engine would write them.
func (s *service) checkDocument(ctx context.Context, tx pgx.Tx, doc SourceDocument, id uuid.UUID, stage CheckStage) (DocumentCheck, []JournalRequestLine, error) {
	check, err := doc.Check(ctx, tx, id, stage)
	if err != nil {
		return DocumentCheck{}, nil, err
	}
	violations := slices.Clone(check.Violations)
	lines, err := s.checkJournal(ctx, tx, doc.Type, check.Journal)
	if rejected, ok := errors.AsType[*PostingRejectedError](err); ok {
		for _, v := range rejected.Violations {
			if !check.JournalIncomplete || v.Code != PostingJournalUnbalanced {
				violations = append(violations, v)
			}
		}
	} else if err != nil {
		return DocumentCheck{}, nil, fmt.Errorf("check %s journal: %w", doc.Type, err)
	}
	if violations = withoutRepeats(violations); len(violations) > 0 {
		return DocumentCheck{}, nil, &PostingRejectedError{Violations: violations}
	}
	if check.Describe == nil {
		return DocumentCheck{}, nil, fmt.Errorf("check of %s %s describes no Journal Entry", doc.Type, id)
	}
	return check, lines, nil
}
