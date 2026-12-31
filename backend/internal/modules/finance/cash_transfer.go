package finance

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// JournalSourceCashTransfer is a Cash Transfer (Transfer Kas/Bank): money moved from one Cash
// Account to another, with an optional transfer fee that either side bears.
const JournalSourceCashTransfer JournalSourceType = "CASH_TRANSFER"

// ErrCashTransferNotFound is returned when no Cash Transfer has the given id.
var ErrCashTransferNotFound = core.NotFound("transfer kas/bank tidak ditemukan")

// CashTransferFeeBearer is who pays the transfer fee: the source Cash Account on top of the amount,
// or the destination Cash Account out of the amount it receives.
type CashTransferFeeBearer string

const (
	FeeBearerSource      CashTransferFeeBearer = "SOURCE"
	FeeBearerDestination CashTransferFeeBearer = "DESTINATION"
)

// cashTransferNumbering numbers a Transfer per source Cash Account, every month from 1.
var cashTransferNumbering = core.SequenceTemplate{Format: "TRF/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

// CashTransfers is the Cash Transfers as finance.Service gives them out. The other actions of
// their Document Status run through SourceDocumentLifecycle on JournalSourceCashTransfer.
type CashTransfers interface {
	// List is the documents matching filter, latest date first.
	List(ctx context.Context, filter CashTransferFilter, page core.Page) (CashTransferPage, error)
	Get(ctx context.Context, id uuid.UUID) (CashTransfer, error)
	// FormOptions is what a document may choose from.
	FormOptions(ctx context.Context) (CashTransferFormOptions, error)
	// Create saves draft as a new DRAFT in the Base Currency at rate 1. A draft need not pass the
	// rules that depend on the masters yet; submit checks them.
	Create(ctx context.Context, by uuid.UUID, draft CashTransferDraft) (CashTransfer, error)
	// Update replaces everything of a DRAFT, provided version is still its current version;
	// otherwise it fails with ErrVersionConflict.
	Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashTransferDraft, version int) (CashTransfer, error)
}

// CashTransferDraft is everything a User writes on a Transfer. An empty Reference or Notes means
// none. Fee is left empty for a transfer without a fee.
type CashTransferDraft struct {
	SourceCashAccountID      uuid.UUID
	DestinationCashAccountID uuid.UUID
	DocumentDate             time.Time
	Amount                   decimal.Decimal
	Reference                string
	Notes                    string
	Fee                      CashTransferFeeDraft
}

// CashTransferFeeDraft is the transfer fee as written: its Account, amount and bearer come
// together, and a Cost Center may go with them. A draft with only some of them is refused.
type CashTransferFeeDraft struct {
	AccountID    uuid.UUID
	Amount       *decimal.Decimal
	CostCenterID *uuid.UUID
	Bearer       CashTransferFeeBearer
}

func (f CashTransferFeeDraft) isEmpty() bool {
	return f.AccountID == uuid.Nil && f.Amount == nil && f.CostCenterID == nil && f.Bearer == ""
}

// CashTransfer is a Transfer once read.
type CashTransfer struct {
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState          ApprovalState
	SourceCashAccount      CashAccountRef
	DestinationCashAccount CashAccountRef
	DocumentDate           time.Time
	Amount                 decimal.Decimal
	Reference              string
	Notes                  string
	Fee                    *CashTransferFee
	// Outflow is what leaves the source Cash Account, Inflow what the destination receives.
	Outflow      decimal.Decimal
	Inflow       decimal.Decimal
	Currency     Currency
	ExchangeRate decimal.Decimal
	Version      int32
	Trail        DocumentTrail
}

// CashTransferFee is the transfer fee of a saved Transfer.
type CashTransferFee struct {
	Account    AccountRef
	Amount     decimal.Decimal
	CostCenter *core.CostCenterRef
	Bearer     CashTransferFeeBearer
}

// CashTransferSummary is a Transfer as a list shows it.
type CashTransferSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned  bool
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState          ApprovalState
	SourceCashAccount      CashAccountRef
	DestinationCashAccount CashAccountRef
	DocumentDate           time.Time
	Reference              string
	Currency               Currency
	Amount                 decimal.Decimal
}

var cashTransferSortKeys = []string{"code", "date", "total"}

// CashTransferFilter keeps only documents with Status, leaving from or arriving at CashAccountID,
// dated from DateFrom to DateTo inclusive; a nil field does not filter.
type CashTransferFilter struct {
	Own           OwnFilter
	Status        *DocumentStatus
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
	// Search keeps those whose number, draft code, referensi, or a code or name of either Cash Account holds it, or whose
	// Nominal it writes.
	// While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *DocumentQueue
	// Sort is one of cashTransferSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

type CashTransferPage struct {
	Items   []CashTransferSummary
	Total   int64
	Summary ListSummary
}

// CashTransferFormOptions are the Base Currency, the active Cash Accounts, the Accounts a fee
// may be booked to (active Akun Detail Beban no Cash Account owns) and the active Cost Centers.
type CashTransferFormOptions struct {
	Currency     Currency
	CashAccounts []CashAccountRef
	FeeAccounts  []AccountRef
	CostCenters  []core.CostCenterRef
}

// cashTransferFlows is what a Transfer takes out of the source Cash Account and puts into the
// destination: the fee comes on top of the amount when the source bears it, and out of the amount
// when the destination does.
func cashTransferFlows(amount decimal.Decimal, fee *decimal.Decimal, bearer CashTransferFeeBearer) (outflow, inflow decimal.Decimal) {
	outflow, inflow = amount, amount
	if fee == nil {
		return outflow, inflow
	}
	if bearer == FeeBearerDestination {
		return outflow, inflow.Sub(*fee)
	}
	return outflow.Add(*fee), inflow
}

// savedTransferFlows is cashTransferFlows for the columns of a saved Transfer, so each place that
// reads one derives what moves the same way.
func savedTransferFlows(amount decimal.Decimal, fee decimal.NullDecimal, bearer *string) (outflow, inflow decimal.Decimal) {
	var feeAmount *decimal.Decimal
	if fee.Valid {
		feeAmount = &fee.Decimal
	}
	return cashTransferFlows(amount, feeAmount, CashTransferFeeBearer(db.TextOf(bearer)))
}

type cashTransfers struct{ s *service }

func (s *service) CashTransfers() CashTransfers { return cashTransfers{s: s} }

func (m cashTransfers) FormOptions(ctx context.Context) (CashTransferFormOptions, error) {
	journal, err := m.s.ManualJournals().FormOptions(ctx)
	if err != nil {
		return CashTransferFormOptions{}, err
	}
	cashAccounts, err := m.s.ActiveCashAccounts(ctx)
	if err != nil {
		return CashTransferFormOptions{}, err
	}
	fee, err := m.s.FeeAccounts(ctx)
	if err != nil {
		return CashTransferFormOptions{}, err
	}
	return CashTransferFormOptions{Currency: journal.Currency, CashAccounts: cashAccounts, FeeAccounts: fee, CostCenters: journal.CostCenters}, nil
}

func (m cashTransfers) Create(ctx context.Context, by uuid.UUID, draft CashTransferDraft) (CashTransfer, error) {
	s := m.s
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
		n, err := q.NextCashTransferDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCashTransfer(ctx, store.InsertCashTransferParams{
			DraftCode: DraftCode(n), SourceCashAccountID: draft.SourceCashAccountID, DestinationCashAccountID: draft.DestinationCashAccountID,
			DocumentDate: draft.DocumentDate, Amount: draft.Amount, Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes),
			FeeAccountID: idOrNil(draft.Fee.AccountID), FeeAmount: nullDecimalOf(draft.Fee.Amount), FeeCostCenterID: draft.Fee.CostCenterID,
			FeeBearer: optionalBearer(draft.Fee.Bearer), CurrencyCode: currency.Code, ExchangeRate: currency.ExchangeRate, Now: s.now(), By: by,
		})
		if err != nil {
			return fmt.Errorf("insert cash transfer: %w", err)
		}
		return nil
	})
	if err != nil {
		return CashTransfer{}, fmt.Errorf("create cash transfer: %w", err)
	}
	return m.Get(ctx, id)
}

func (m cashTransfers) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashTransferDraft, version int) (CashTransfer, error) {
	s := m.s
	ref := DocumentRef{Type: JournalSourceCashTransfer, ID: id, Version: version}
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
		rows, err := s.q.WithTx(tx).UpdateCashTransfer(ctx, store.UpdateCashTransferParams{
			ID: id, Version: w.Version, SourceCashAccountID: draft.SourceCashAccountID, DestinationCashAccountID: draft.DestinationCashAccountID,
			DocumentDate: draft.DocumentDate, Amount: draft.Amount, Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes),
			FeeAccountID: idOrNil(draft.Fee.AccountID), FeeAmount: nullDecimalOf(draft.Fee.Amount), FeeCostCenterID: draft.Fee.CostCenterID,
			FeeBearer: optionalBearer(draft.Fee.Bearer), Now: w.At, By: w.By,
		})
		if err != nil {
			return 0, fmt.Errorf("update cash transfer: %w", err)
		}
		return rows, nil
	})
	if err != nil {
		return CashTransfer{}, err
	}
	return m.Get(ctx, id)
}

func idOrNil(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

func nullDecimalOf(d *decimal.Decimal) decimal.NullDecimal {
	if d == nil {
		return decimal.NullDecimal{}
	}
	return decimal.NullDecimal{Decimal: *d, Valid: true}
}

func optionalBearer(b CashTransferFeeBearer) *string {
	return core.OptionalText(string(b))
}

// checkDraft trims draft and rejects what no draft may hold, with every problem at once, reading
// in tx. Whether the Cash Accounts are active, the fee Account an expense and its Cost Center
// given wait for submit.
func (m cashTransfers) checkDraft(ctx context.Context, tx pgx.Tx, draft CashTransferDraft, currency Currency) (CashTransferDraft, error) {
	var fields []core.FieldError
	draft.Reference, draft.Notes = strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if message := amountError(draft.Amount, currency); message != "" {
		fields = append(fields, core.FieldError{Field: "amount", Message: message})
	}
	cashFields, err := m.checkCashAccounts(ctx, tx, draft)
	if err != nil {
		return draft, err
	}
	feeFields, err := m.checkFee(ctx, tx, draft, currency)
	if err != nil {
		return draft, err
	}
	fields = append(append(fields, cashFields...), feeFields...)
	if len(fields) > 0 {
		return draft, &core.ValidationError{Fields: fields}
	}
	return draft, nil
}

func (m cashTransfers) checkCashAccounts(ctx context.Context, tx pgx.Tx, draft CashTransferDraft) ([]core.FieldError, error) {
	sides := []struct {
		field string
		id    uuid.UUID
	}{{"source_cash_account_id", draft.SourceCashAccountID}, {"destination_cash_account_id", draft.DestinationCashAccountID}}
	var fields []core.FieldError
	var ids []uuid.UUID
	for _, side := range sides {
		if side.id == uuid.Nil {
			fields = append(fields, core.FieldError{Field: side.field, Message: "wajib diisi"})
			continue
		}
		ids = append(ids, side.id)
	}
	found, err := m.s.LockCashAccountRefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	for _, side := range sides {
		if _, ok := found[side.id]; side.id != uuid.Nil && !ok {
			fields = append(fields, core.FieldError{Field: side.field, Message: ErrCashAccountNotFound.Error()})
		}
	}
	if draft.SourceCashAccountID != uuid.Nil && draft.SourceCashAccountID == draft.DestinationCashAccountID {
		fields = append(fields, core.FieldError{Field: "destination_cash_account_id", Message: "tidak boleh sama dengan rekening asal"})
	}
	return fields, nil
}

// TransferFee is the parts every transfer fee names, whichever document bears it.
type TransferFee struct {
	AccountID    uuid.UUID
	Amount       *decimal.Decimal
	CostCenterID *uuid.UUID
}

// TransferFeeErrors is what a transfer fee must satisfy to be saved at all: an Account and a
// positive amount that exist together, and references that exist.
func (s *service) TransferFeeErrors(ctx context.Context, tx pgx.Tx, fee TransferFee, currency Currency) ([]core.FieldError, error) {
	var fields []core.FieldError
	if fee.AccountID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "fee_account_id", Message: "wajib diisi"})
	}
	switch {
	case fee.Amount == nil:
		fields = append(fields, core.FieldError{Field: "fee_amount", Message: "wajib diisi"})
	case amountError(*fee.Amount, currency) != "":
		fields = append(fields, core.FieldError{Field: "fee_amount", Message: amountError(*fee.Amount, currency)})
	}
	missing, err := s.missingReferences(ctx, tx, []lineRefs{{AccountID: fee.AccountID, CostCenterID: fee.CostCenterID}})
	if err != nil {
		return nil, err
	}
	for _, f := range missing {
		f.Field = strings.Replace(strings.Replace(f.Field, "lines.0.account_id", "fee_account_id", 1), "lines.0.cost_center_id", "fee_cost_center_id", 1)
		fields = append(fields, f)
	}
	return fields, nil
}

// checkFee is what the fee of a draft must satisfy to be saved at all: what any transfer fee must,
// a bearer, and for the destination to bear it, an amount below the transfer's, so that the
// destination does not receive nothing or less.
func (m cashTransfers) checkFee(ctx context.Context, tx pgx.Tx, draft CashTransferDraft, currency Currency) ([]core.FieldError, error) {
	fee := draft.Fee
	if fee.isEmpty() {
		return nil, nil
	}
	fields, err := m.s.TransferFeeErrors(ctx, tx, TransferFee{AccountID: fee.AccountID, Amount: fee.Amount, CostCenterID: fee.CostCenterID}, currency)
	if err != nil {
		return nil, err
	}
	switch fee.Bearer {
	case FeeBearerSource:
	case FeeBearerDestination:
		if !core.HasFieldError(fields, "fee_amount") && draft.Amount.IsPositive() && fee.Amount.GreaterThanOrEqual(draft.Amount) {
			fields = append(fields, core.FieldError{Field: "fee_amount", Message: "harus lebih kecil dari nominal bila ditanggung rekening tujuan"})
		}
	case "":
		fields = append(fields, core.FieldError{Field: "fee_bearer", Message: "wajib diisi"})
	default:
		fields = append(fields, core.FieldError{Field: "fee_bearer", Message: "harus SOURCE atau DESTINATION"})
	}
	return fields, nil
}

func (m cashTransfers) Get(ctx context.Context, id uuid.UUID) (CashTransfer, error) {
	return readDocumentOf(ctx, m.s, documentReader[store.GetCashTransferRow, struct{}, CashTransfer]{
		kind:     "cash transfer",
		notFound: ErrCashTransferNotFound,
		header: func(q *store.Queries) (store.GetCashTransferRow, error) {
			return q.GetCashTransfer(ctx, id)
		},
		lines: func(*store.Queries) ([]struct{}, error) { return nil, nil },
		build: func(tx pgx.Tx, row store.GetCashTransferRow, _ []struct{}) (CashTransfer, error) {
			return m.build(ctx, tx, row)
		},
	})
}

// build is the document of its row: the Currency, the Document Trail, the Cash Account snapshots
// and the fee's Cost Center, read in tx.
func (m cashTransfers) build(ctx context.Context, tx pgx.Tx, row store.GetCashTransferRow) (CashTransfer, error) {
	s := m.s
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CashTransfer{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
	}
	required, err := s.ApprovalRequiredIn(ctx, tx, JournalSourceCashTransfer)
	if err != nil {
		return CashTransfer{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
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
		return CashTransfer{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
	}
	source, err := s.cashAccountIn(ctx, tx, row.SourceCashAccountID)
	if err != nil {
		return CashTransfer{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
	}
	destination, err := s.cashAccountIn(ctx, tx, row.DestinationCashAccountID)
	if err != nil {
		return CashTransfer{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
	}
	document := CashTransfer{
		ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(required, DocumentStatus(row.Status), row.ApprovedAt != nil),
		SourceCashAccount: source, DestinationCashAccount: destination, DocumentDate: row.DocumentDate, Amount: row.Amount,
		Reference: db.TextOf(row.Reference), Notes: db.TextOf(row.Notes), Currency: currency, ExchangeRate: row.ExchangeRate,
		Version: row.Version, Trail: trail,
	}
	if row.FeeAccountID != nil {
		fee := CashTransferFee{
			Account: AccountRef{ID: *row.FeeAccountID, Code: db.TextOf(row.FeeAccountCode), Name: db.TextOf(row.FeeAccountName)},
			Bearer:  CashTransferFeeBearer(db.TextOf(row.FeeBearer)),
		}
		if row.FeeAmount.Valid {
			fee.Amount = row.FeeAmount.Decimal
		}
		if row.FeeCostCenterID != nil {
			centers, err := s.core.CostCenterRefsIn(ctx, tx, []uuid.UUID{*row.FeeCostCenterID})
			if err != nil {
				return CashTransfer{}, fmt.Errorf("look up the fee cost center of cash transfer %s: %w", row.ID, err)
			}
			center := centers[*row.FeeCostCenterID]
			fee.CostCenter = &center
		}
		document.Fee = &fee
	}
	document.Outflow, document.Inflow = savedTransferFlows(row.Amount, row.FeeAmount, row.FeeBearer)
	return document, nil
}

func (m cashTransfers) List(ctx context.Context, filter CashTransferFilter, page core.Page) (CashTransferPage, error) {
	pattern, amount := Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return CashTransferPage{}, err
	}
	if err := CheckListOrder(filter.Queue, UnowedQueues, filter.Sort, cashTransferSortKeys...); err != nil {
		return CashTransferPage{}, err
	}
	match := store.SummarizeCashTransfersParams{
		Status: statusFilterOf(filter.Status), CashAccountID: filter.CashAccountID,
		DateFrom: filter.DateFrom, DateTo: filter.DateTo, SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	var (
		rows    []store.ListCashTransfersRow
		summary store.SummarizeCashTransfersRow
		refs    map[uuid.UUID]CashAccountRef
	)
	// One snapshot for the queries, so the counts and totals always describe the listed items.
	err := db.ReadSnapshot(ctx, m.s.pool, func(tx pgx.Tx) error {
		q := m.s.q.WithTx(tx)
		var err error
		if match.ApprovalRequired, match.ForbidOwnPosting, err = m.s.QueueRulesIn(ctx, tx, JournalSourceCashTransfer); err != nil {
			return err
		}
		rows, err = q.ListCashTransfers(ctx, store.ListCashTransfersParams{
			Status: match.Status, CashAccountID: match.CashAccountID, DateFrom: match.DateFrom, DateTo: match.DateTo,
			SearchPattern: match.SearchPattern, SearchAmount: match.SearchAmount,
			CreatedBy: match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, ApprovalRequired: match.ApprovalRequired, Sort: filter.Sort,
			PageOffset: page.Offset(), PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list cash transfers: %w", err)
		}
		if summary, err = q.SummarizeCashTransfers(ctx, match); err != nil {
			return fmt.Errorf("summarize cash transfers: %w", err)
		}
		ids := make([]uuid.UUID, 0, 2*len(rows))
		for _, r := range rows {
			ids = append(ids, r.SourceCashAccountID, r.DestinationCashAccountID)
		}
		accounts, err := q.ListCashAccountRefs(ctx, ids)
		if err != nil {
			return fmt.Errorf("read the cash accounts of cash transfers: %w", err)
		}
		refs = make(map[uuid.UUID]CashAccountRef, len(accounts))
		for _, a := range accounts {
			refs[a.ID] = toCashAccountRef(a)
		}
		return nil
	})
	if err != nil {
		return CashTransferPage{}, fmt.Errorf("read cash transfer page: %w", err)
	}
	items := make([]CashTransferSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CashTransferPage{}, fmt.Errorf("cash transfer %s: %w", row.ID, err)
		}
		items = append(items, CashTransferSummary{
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: DocumentStatus(row.Status), ApprovalState: ApprovalStateOf(match.ApprovalRequired, DocumentStatus(row.Status), row.Approved),
			SourceCashAccount: refs[row.SourceCashAccountID], DestinationCashAccount: refs[row.DestinationCashAccountID],
			DocumentDate: row.DocumentDate, Reference: db.TextOf(row.Reference), Currency: currency, Amount: row.Amount,
		})
	}
	totals := ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return CashTransferPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

func (s *service) FeeAccounts(ctx context.Context) ([]AccountRef, error) {
	rows, err := s.q.ListFeeAccountRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list fee accounts: %w", err)
	}
	accounts := make([]AccountRef, len(rows))
	for i, row := range rows {
		accounts[i] = AccountRef(row)
	}
	return accounts, nil
}
