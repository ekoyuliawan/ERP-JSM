package finance

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// A Cash Disbursement (Kas Keluar) and a Cash Receipt (Kas Masuk) are one shape that moves money
// out of or into one Cash Account; they are kept in one table and run by one implementation,
// told apart by a cashMovementKind (ADR 0017).
const (
	// JournalSourceCashDisbursement is a Cash Disbursement (Kas Keluar).
	JournalSourceCashDisbursement JournalSourceType = "CASH_DISBURSEMENT"
	// JournalSourceCashReceipt is a Cash Receipt (Kas Masuk).
	JournalSourceCashReceipt JournalSourceType = "CASH_RECEIPT"
)

var (
	// ErrCashDisbursementNotFound is returned when no Cash Disbursement has the given id.
	ErrCashDisbursementNotFound = core.NotFound("kas keluar tidak ditemukan")
	// ErrCashReceiptNotFound is returned when no Cash Receipt has the given id.
	ErrCashReceiptNotFound = core.NotFound("kas masuk tidak ditemukan")
)

// cashMovementKind is everything that tells a Kas Keluar from a Kas Masuk; the rest of what they
// do is this file's and cash_movement_lifecycle.go's, written once.
type cashMovementKind struct {
	// source is the Source Document the kind is, and the kind column of its rows.
	source JournalSourceType
	// label is the kind as the User reads it, in a journal description.
	label string
	// name is the kind in errors, as in "cash receipt".
	name     string
	notFound error
	// sequence and numbering give the official number, per Cash Account, every month from 1.
	sequence  core.DocumentType
	numbering core.SequenceTemplate
	// draftSequence is the database sequence of the kind's draft codes.
	draftSequence string
	// defaultSide is the side of a line unless it says otherwise, the side its net total counts
	// up from; the Cash Account takes the other.
	defaultSide JournalSide
	// counterpartyField is the request field of who the money moved with; counterpartyJoin joins
	// that name to the number in a journal description.
	counterpartyField string
	counterpartyJoin  string
}

// cashDisbursementKind: money going out is spent on Accounts debited, and credited to the Cash
// Account.
var cashDisbursementKind = cashMovementKind{
	source:            JournalSourceCashDisbursement,
	label:             "Kas Keluar",
	name:              "cash disbursement",
	notFound:          ErrCashDisbursementNotFound,
	sequence:          core.DocumentTypeCashDisbursement,
	numbering:         core.SequenceTemplate{Format: "BKK/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly},
	draftSequence:     "fin_cash_disbursement_draft_seq",
	defaultSide:       JournalSideDebit,
	counterpartyField: "payee",
	counterpartyJoin:  "kepada",
}

// cashReceiptKind: money coming in is earned on Accounts credited, and debited to the Cash
// Account.
var cashReceiptKind = cashMovementKind{
	source:            JournalSourceCashReceipt,
	label:             "Kas Masuk",
	name:              "cash receipt",
	notFound:          ErrCashReceiptNotFound,
	sequence:          core.DocumentTypeCashReceipt,
	numbering:         core.SequenceTemplate{Format: "BKM/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly},
	draftSequence:     "fin_cash_receipt_draft_seq",
	defaultSide:       JournalSideCredit,
	counterpartyField: "payer",
	counterpartyJoin:  "dari",
}

// cashAccountSide is the side the net total posts to the Cash Account's own Account.
func (k cashMovementKind) cashAccountSide() JournalSide {
	if k.defaultSide == JournalSideDebit {
		return JournalSideCredit
	}
	return JournalSideDebit
}

// takesMoneyOutOnPost is true for a Kas Keluar, whose Posting lowers the balance of its Cash
// Account; the other kind lowers it when it is voided instead, so that is where it is checked.
func (k cashMovementKind) takesMoneyOutOnPost() bool {
	return k.cashAccountSide() == JournalSideCredit
}

func (k cashMovementKind) description(number, counterparty string) string {
	if counterparty == "" {
		return k.label + " " + number
	}
	return fmt.Sprintf("%s %s %s %s", k.label, number, k.counterpartyJoin, counterparty)
}

// CashMovements is one kind of cash document, Kas Keluar or Kas Masuk, as finance.Service gives
// it out (CashDisbursements, CashReceipts). The other actions of its Document Status run
// through SourceDocumentLifecycle on its JournalSourceType.
type CashMovements interface {
	// Source is the kind's JournalSourceType, the Type of a DocumentRef to one of its documents.
	Source() JournalSourceType
	// List is the documents matching filter, latest date first.
	List(ctx context.Context, filter CashMovementFilter, page core.Page) (CashMovementPage, error)
	Get(ctx context.Context, id uuid.UUID) (CashMovement, error)
	// FormOptions is what a document may choose from.
	FormOptions(ctx context.Context) (CashMovementFormOptions, error)
	// Create saves draft as a new DRAFT in the Base Currency at rate 1. A draft need not pass
	// the rules of the document yet; submit checks them.
	Create(ctx context.Context, by uuid.UUID, draft CashMovementDraft) (CashMovement, error)
	// Update replaces the header and every line of a DRAFT, provided version is still its
	// current version; otherwise it fails with ErrVersionConflict.
	Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashMovementDraft, version int) (CashMovement, error)
}

// CashMovementDraft is everything a User writes on a Kas Keluar or Kas Masuk; saving it replaces
// the header and all lines. Counterparty is the payee (Penerima) of a Kas Keluar and the payer
// (Pemberi) of a Kas Masuk. An empty Counterparty, Reference, Notes or Description means none.
type CashMovementDraft struct {
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	Counterparty  string
	Reference     string
	Notes         string
	Lines         []CashMovementDraftLine
}

type CashMovementDraftLine struct {
	// AccountID is uuid.Nil and Amount invalid while the line has none yet (ADR 0019).
	AccountID    uuid.UUID
	Side         JournalSide
	Amount       decimal.NullDecimal
	Description  string
	CostCenterID *uuid.UUID
}

// CashMovement is a Kas Keluar or Kas Masuk once read.
type CashMovement struct {
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState ApprovalState
	CashAccount   CashAccountRef
	DocumentDate  time.Time
	Counterparty  string
	Reference     string
	Notes         string
	Currency      Currency
	ExchangeRate  decimal.Decimal
	Lines         []CashMovementLine
	// Provisional says a DRAFT is not complete yet, so its NetTotal is that of its complete lines.
	Provisional bool
	NetTotal    decimal.Decimal
	Version     int32
	Trail       DocumentTrail
}

type CashMovementLine struct {
	// Account is the zero value and Amount invalid on a line without one, which only a DRAFT has.
	Account     AccountRef
	AccountType AccountType
	Side        JournalSide
	Amount      decimal.NullDecimal
	Description string
	CostCenter  *core.CostCenterRef
	// Incomplete says the line lacks an Account or an Amount, so it is in no total.
	Incomplete bool
}

// CashMovementSummary is a Kas Keluar or Kas Masuk as a list shows it, without its lines.
type CashMovementSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned bool
	// Provisional says a DRAFT is not complete yet, so its NetTotal is that of its complete lines.
	Provisional bool
	ID          uuid.UUID
	DraftCode   string
	Number      *string
	Status      DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState ApprovalState
	CashAccount   CashAccountRef
	DocumentDate  time.Time
	Counterparty  string
	Reference     string
	Currency      Currency
	NetTotal      decimal.Decimal
}

var cashMovementSortKeys = []string{"code", "counterparty", "date", "total"}

// CashMovementFilter keeps only documents with Status, of CashAccountID, dated from DateFrom to
// DateTo inclusive; a nil field does not filter.
type CashMovementFilter struct {
	Own           OwnFilter
	Status        *DocumentStatus
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
	// Search keeps those whose number, draft code, counterparty, referensi, or a line description holds it, or whose Total it writes.
	// While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *DocumentQueue
	// Sort is one of cashMovementSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

type CashMovementPage struct {
	Items   []CashMovementSummary
	Total   int64
	Summary ListSummary
}

// CashMovementFormOptions are the Base Currency, the active Cash Accounts to pay from or receive
// into, the Accounts a line may name (active leaves) and the Cost Centers it may name (active),
// all by code.
type CashMovementFormOptions struct {
	Currency     Currency
	CashAccounts []CashAccountRef
	Accounts     []AccountRef
	CostCenters  []core.CostCenterRef
}

type cashMovements struct {
	s    *service
	kind cashMovementKind
}

func (s *service) CashDisbursements() CashMovements {
	return cashMovements{s: s, kind: cashDisbursementKind}
}

func (s *service) CashReceipts() CashMovements { return cashMovements{s: s, kind: cashReceiptKind} }

func (m cashMovements) Source() JournalSourceType { return m.kind.source }

func (m cashMovements) FormOptions(ctx context.Context) (CashMovementFormOptions, error) {
	journal, err := m.s.ManualJournals().FormOptions(ctx)
	if err != nil {
		return CashMovementFormOptions{}, err
	}
	cashAccounts, err := m.s.ActiveCashAccounts(ctx)
	if err != nil {
		return CashMovementFormOptions{}, err
	}
	return CashMovementFormOptions{
		Currency: journal.Currency, CashAccounts: cashAccounts, Accounts: journal.Accounts, CostCenters: journal.CostCenters,
	}, nil
}

func (m cashMovements) Create(ctx context.Context, by uuid.UUID, draft CashMovementDraft) (CashMovement, error) {
	s, kind := m.s, m.kind
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		draft, err := m.checkDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		n, err := q.NextCashMovementDraftNumber(ctx, kind.draftSequence)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCashMovement(ctx, store.InsertCashMovementParams{
			Kind:          string(kind.source),
			DraftCode:     DraftCode(n),
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Counterparty:  core.OptionalText(draft.Counterparty),
			Reference:     core.OptionalText(draft.Reference),
			Notes:         core.OptionalText(draft.Notes),
			CurrencyCode:  currency.Code,
			ExchangeRate:  currency.ExchangeRate,
			NetTotal:      netCashTotal(kind.defaultSide, draftSideAmounts(draft.Lines)),
			Now:           s.now(),
			By:            by,
		})
		if err != nil {
			return fmt.Errorf("insert %s: %w", kind.name, err)
		}
		return m.insertLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashMovement{}, fmt.Errorf("create %s: %w", kind.name, err)
	}
	return m.Get(ctx, id)
}

func (m cashMovements) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashMovementDraft, version int) (CashMovement, error) {
	s, kind := m.s, m.kind
	ref := DocumentRef{Type: kind.source, ID: id, Version: version}
	// The draft is checked once the document is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err := s.UpdateDraft(ctx, by, ref, func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		draft, err := m.checkDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		q := s.q.WithTx(tx)
		rows, err := q.UpdateCashMovement(ctx, store.UpdateCashMovementParams{
			Kind:          string(kind.source),
			ID:            id,
			Version:       w.Version,
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Counterparty:  core.OptionalText(draft.Counterparty),
			Reference:     core.OptionalText(draft.Reference),
			Notes:         core.OptionalText(draft.Notes),
			NetTotal:      netCashTotal(kind.defaultSide, draftSideAmounts(draft.Lines)),
			Now:           w.At,
			By:            w.By,
		})
		if err != nil {
			return 0, fmt.Errorf("update %s: %w", kind.name, err)
		}
		if rows != 1 {
			return rows, nil
		}
		err = q.DeleteCashMovementLines(ctx, store.DeleteCashMovementLinesParams{Kind: string(kind.source), CashMovementID: id})
		if err != nil {
			return 0, fmt.Errorf("delete %s lines: %w", kind.name, err)
		}
		return rows, m.insertLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashMovement{}, err
	}
	return m.Get(ctx, id)
}

func (m cashMovements) insertLines(ctx context.Context, q *store.Queries, documentID uuid.UUID, lines []CashMovementDraftLine) error {
	no := 0
	for _, l := range lines {
		if isBlankCashLine(l) {
			continue
		}
		no++
		rows, err := q.InsertCashMovementLine(ctx, store.InsertCashMovementLineParams{
			CashMovementID: documentID,
			LineNo:         int32(no), //nolint:gosec // the draft check caps lines far below int32.
			AccountID:      idOrNil(l.AccountID),
			Description:    core.OptionalText(l.Description),
			Side:           string(l.Side),
			Amount:         l.Amount,
			CostCenterID:   l.CostCenterID,
		})
		if err != nil {
			return fmt.Errorf("insert %s line %d: %w", m.kind.name, no, err)
		}
		if rows != 1 {
			return fmt.Errorf("insert %s line %d: document %s not found", m.kind.name, no, documentID)
		}
	}
	return nil
}

// isBlankCashLine says whether nothing at all is filled in on l, which a save does not keep. Its
// Sisi is not something the User filled in: every line starts with one.
func isBlankCashLine(l CashMovementDraftLine) bool {
	return l.AccountID == uuid.Nil && !l.Amount.Valid && l.CostCenterID == nil && l.Description == ""
}

// checkDraft trims draft and rejects what no draft may hold, with every problem at once, reading
// in tx. A Draf may be saved incomplete (ADR 0019): a line may lack its Account or Nominal.
// Whether the Cash Account is active, the document complete, the total above zero and the lines fit
// the rules of the document wait for submit.
func (m cashMovements) checkDraft(ctx context.Context, tx pgx.Tx, draft CashMovementDraft, currency Currency) (CashMovementDraft, error) {
	var fields []core.FieldError
	draft.Counterparty, draft.Reference, draft.Notes = strings.TrimSpace(draft.Counterparty), strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, m.kind.counterpartyField, draft.Counterparty, core.MaxShortText)
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.CashAccountID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "cash_account_id", Message: "wajib diisi"})
	} else {
		found, err := m.s.LockCashAccountRefs(ctx, tx, []uuid.UUID{draft.CashAccountID})
		if err != nil {
			return draft, err
		}
		if _, ok := found[draft.CashAccountID]; !ok {
			fields = append(fields, core.FieldError{Field: "cash_account_id", Message: ErrCashAccountNotFound.Error()})
		}
	}
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return draft, &core.ValidationError{Fields: fields}
	}
	lines := make([]CashMovementDraftLine, len(draft.Lines))
	refs := make([]lineRefs, len(draft.Lines))
	for i, l := range draft.Lines {
		l.Description = strings.TrimSpace(l.Description)
		lines[i], refs[i] = l, lineRefs{AccountID: l.AccountID, CostCenterID: l.CostCenterID}
		at := func(field string) string { return LineField(i, field) }
		if l.Side != JournalSideDebit && l.Side != JournalSideCredit {
			fields = append(fields, core.FieldError{Field: at("side"), Message: "harus DEBIT atau CREDIT"})
		}
		if l.Amount.Valid {
			if message := amountError(l.Amount.Decimal, currency); message != "" {
				fields = append(fields, core.FieldError{Field: at("amount"), Message: message})
			}
		}
		fields = core.AppendTooLong(fields, at("description"), l.Description, core.MaxLongText)
	}
	draft.Lines = lines
	missing, err := m.s.missingReferences(ctx, tx, refs)
	if err != nil {
		return draft, err
	}
	fields = append(fields, missing...)
	if len(fields) > 0 {
		return draft, &core.ValidationError{Fields: fields}
	}
	return draft, nil
}

func (m cashMovements) Get(ctx context.Context, id uuid.UUID) (CashMovement, error) {
	kind := string(m.kind.source)
	return readDocumentOf(ctx, m.s, documentReader[store.GetCashMovementRow, store.ListCashMovementLinesRow, CashMovement]{
		kind:     m.kind.name,
		notFound: m.kind.notFound,
		header: func(q *store.Queries) (store.GetCashMovementRow, error) {
			return q.GetCashMovement(ctx, store.GetCashMovementParams{Kind: kind, ID: id})
		},
		lines: func(q *store.Queries) ([]store.ListCashMovementLinesRow, error) {
			return q.ListCashMovementLines(ctx, id)
		},
		build: func(tx pgx.Tx, row store.GetCashMovementRow, lines []store.ListCashMovementLinesRow) (CashMovement, error) {
			return m.build(ctx, tx, row, lines)
		},
	})
}

// build is the document of its rows: the Currency, the Document Trail, the Cash Account snapshot
// and every line's Cost Center, read in tx.
func (m cashMovements) build(ctx context.Context, tx pgx.Tx, row store.GetCashMovementRow, rows []store.ListCashMovementLinesRow) (CashMovement, error) {
	s := m.s
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CashMovement{}, fmt.Errorf("%s %s: %w", m.kind.name, row.ID, err)
	}
	required, err := s.ApprovalRequiredIn(ctx, tx, m.kind.source)
	if err != nil {
		return CashMovement{}, fmt.Errorf("%s %s: %w", m.kind.name, row.ID, err)
	}
	trail, err := s.DocumentTrail(ctx, tx, DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		ApprovedAt: row.ApprovedAt, ApprovedByUserID: row.ApprovedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
		ReturnedAt:             row.ReturnedAt, ReturnedByUserID: row.ReturnedByUserID, ReturnReason: row.ReturnReason,
	})
	if err != nil {
		return CashMovement{}, fmt.Errorf("%s %s: %w", m.kind.name, row.ID, err)
	}
	cashAccount, err := s.cashAccountIn(ctx, tx, row.CashAccountID)
	if err != nil {
		return CashMovement{}, fmt.Errorf("%s %s: %w", m.kind.name, row.ID, err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range rows {
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefsIn(ctx, tx, costCenterIDs)
	if err != nil {
		return CashMovement{}, fmt.Errorf("look up cost centers of %s %s: %w", m.kind.name, row.ID, err)
	}
	document := CashMovement{
		ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(required, DocumentStatus(row.Status), row.ApprovedAt != nil),
		CashAccount: cashAccount, DocumentDate: row.DocumentDate, Counterparty: db.TextOf(row.Counterparty),
		Reference: db.TextOf(row.Reference), Notes: db.TextOf(row.Notes), Currency: currency, ExchangeRate: row.ExchangeRate,
		Lines: make([]CashMovementLine, 0, len(rows)), NetTotal: row.NetTotal, Version: row.Version, Trail: trail,
	}
	for _, l := range rows {
		line := CashMovementLine{
			Side: JournalSide(l.Side), Amount: l.Amount, Description: db.TextOf(l.Description),
			Incomplete: l.AccountID == nil || !l.Amount.Valid,
		}
		if l.AccountID != nil {
			line.Account = AccountRef{ID: *l.AccountID, Code: l.AccountCode, Name: l.AccountName}
			line.AccountType = AccountType(l.AccountType)
		}
		if l.CostCenterID != nil {
			ref := costCenters[*l.CostCenterID]
			line.CostCenter = &ref
		}
		document.Lines = append(document.Lines, line)
	}
	document.Provisional = isProvisionalCashMovement(document)
	return document, nil
}

// isProvisionalCashMovement says whether a DRAFT could not be submitted as it stands: it has no line,
// or an incomplete one. fin_cash_movement_list works it out the same way.
func isProvisionalCashMovement(document CashMovement) bool {
	return document.Status == DocumentDraft && (len(document.Lines) == 0 ||
		slices.ContainsFunc(document.Lines, func(l CashMovementLine) bool { return l.Incomplete }))
}

// cashAccountIn reads the Cash Account through the caller's transaction, so a document is shown
// with the Cash Account as of the same snapshot as its own rows.
func (s *service) cashAccountIn(ctx context.Context, tx pgx.Tx, id uuid.UUID) (CashAccountRef, error) {
	rows, err := s.q.WithTx(tx).ListCashAccountRefs(ctx, []uuid.UUID{id})
	if err != nil {
		return CashAccountRef{}, fmt.Errorf("read cash account: %w", err)
	}
	if len(rows) != 1 {
		return CashAccountRef{}, fmt.Errorf("cash account %s: %w", id, ErrCashAccountNotFound)
	}
	return toCashAccountRef(rows[0]), nil
}

func (m cashMovements) List(ctx context.Context, filter CashMovementFilter, page core.Page) (CashMovementPage, error) {
	pattern, amount := Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return CashMovementPage{}, err
	}
	if err := CheckListOrder(filter.Queue, UnowedQueues, filter.Sort, cashMovementSortKeys...); err != nil {
		return CashMovementPage{}, err
	}
	match := store.SummarizeCashMovementsParams{
		Kind: string(m.kind.source), Status: statusFilterOf(filter.Status), CashAccountID: filter.CashAccountID,
		DateFrom: filter.DateFrom, DateTo: filter.DateTo, SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, m.s.pool,
		func(tx pgx.Tx) ([]store.ListCashMovementsRow, error) {
			var err error
			if match.ApprovalRequired, match.ForbidOwnPosting, err = m.s.QueueRulesIn(ctx, tx, m.kind.source); err != nil {
				return nil, err
			}
			rows, err := m.s.q.WithTx(tx).ListCashMovements(ctx, store.ListCashMovementsParams{
				ApprovalRequired: match.ApprovalRequired,
				Kind:             match.Kind, Status: match.Status, CashAccountID: match.CashAccountID,
				DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
				SearchAmount: match.SearchAmount,
				CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list %ss: %w", m.kind.name, err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeCashMovementsRow, error) {
			summary, err := m.s.q.WithTx(tx).SummarizeCashMovements(ctx, match)
			if err != nil {
				return summary, fmt.Errorf("summarize %ss: %w", m.kind.name, err)
			}
			return summary, nil
		},
	)
	if err != nil {
		return CashMovementPage{}, fmt.Errorf("read %s page: %w", m.kind.name, err)
	}
	items := make([]CashMovementSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CashMovementPage{}, fmt.Errorf("%s %s: %w", m.kind.name, row.ID, err)
		}
		items = append(items, CashMovementSummary{
			Returned: row.Returned, Provisional: row.Provisional,
			ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(match.ApprovalRequired, DocumentStatus(row.Status), row.Approved),
			CashAccount: toCashAccountRef(store.ListCashAccountRefsRow{
				ID: row.CashAccountID, Code: row.CashAccountCode, Name: row.CashAccountName, Kind: row.CashAccountKind,
				AccountID: row.AccountID, AccountCode: row.AccountCode, AccountName: row.AccountName,
				AllowOverdraft: row.AllowOverdraft, IsActive: row.IsActive,
			}),
			DocumentDate: row.DocumentDate, Counterparty: db.TextOf(row.Counterparty), Reference: db.TextOf(row.Reference),
			Currency: currency, NetTotal: row.NetTotal,
		})
	}
	totals := ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return CashMovementPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// statusFilterOf is a document status filter as the store layer expects it: nil unless set.
func statusFilterOf(status *DocumentStatus) *string {
	if status == nil {
		return nil
	}
	st := string(*status)
	return &st
}

// sideAmount is a line's side and amount, whether of a draft or of saved rows, so netCashTotal
// sums both.
type sideAmount struct {
	Side   JournalSide
	Amount decimal.Decimal
}

// draftSideAmounts is what the complete lines of a draft move; an incomplete one moves nothing.
func draftSideAmounts(lines []CashMovementDraftLine) []sideAmount {
	out := make([]sideAmount, 0, len(lines))
	for _, l := range lines {
		if l.AccountID != uuid.Nil && l.Amount.Valid {
			out = append(out, sideAmount{Side: l.Side, Amount: l.Amount.Decimal})
		}
	}
	return out
}

// netCashTotal is what a cash document moves through its Cash Account: the lines on defaultSide
// less those on the other.
func netCashTotal(defaultSide JournalSide, lines []sideAmount) decimal.Decimal {
	total := decimal.Zero
	for _, l := range lines {
		if l.Side == defaultSide {
			total = total.Add(l.Amount)
		} else {
			total = total.Sub(l.Amount)
		}
	}
	return total
}

// cashAccountOwners is the code of the Cash Account that owns each of ids, for the Accounts
// that have one; a cash document may not name another Cash Account's Account.
func (s *service) cashAccountOwners(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	owned, err := s.q.WithTx(tx).CashAccountsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("find the cash accounts of the lines' accounts: %w", err)
	}
	owners := make(map[uuid.UUID]string, len(owned))
	for _, o := range owned {
		owners[o.AccountID] = o.Code
	}
	return owners, nil
}

// LineField names field of a document's line at index i, e.g. "lines.2.account_id".
func LineField(i int, field string) string {
	return fmt.Sprintf("lines.%d.%s", i, field)
}
