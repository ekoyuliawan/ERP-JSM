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

// JournalSourceCashDisbursement is a Cash Disbursement (Kas Keluar).
const JournalSourceCashDisbursement JournalSourceType = "CASH_DISBURSEMENT"

// ErrCashDisbursementNotFound is returned when no Cash Disbursement has the given id.
var ErrCashDisbursementNotFound = core.NotFound("kas keluar tidak ditemukan")

// cashDisbursementDefaultSide is the side of a Cash Disbursement's lines unless a line says
// otherwise: money going out is spent on Accounts debited.
const cashDisbursementDefaultSide = JournalSideDebit

// CashDisbursementDraft is everything a User writes on a Cash Disbursement; saving it replaces
// the header and all lines. An empty Payee, Reference, Notes or Description means none.
type CashDisbursementDraft struct {
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	Payee         string
	Reference     string
	Notes         string
	Lines         []CashDisbursementDraftLine
}

type CashDisbursementDraftLine struct {
	AccountID    uuid.UUID
	Side         JournalSide
	Amount       decimal.Decimal
	Description  string
	CostCenterID *uuid.UUID
}

// CashDisbursement is a Kas Keluar once read: it shares everything but Payee, who it paid, with
// a Cash Receipt.
type CashDisbursement struct {
	cashMovementDoc
	Payee string
}

// CashDisbursementLine is a Cash Disbursement line: the same shape a Cash Receipt line holds.
type CashDisbursementLine = CashMovementLine

// CashDisbursementSummary is a Cash Disbursement as a list shows it, without its lines.
type CashDisbursementSummary struct {
	cashMovementSummary
	Payee string
}

// CashDisbursementFilter keeps only documents with Status, of CashAccountID, dated from DateFrom
// to DateTo inclusive; a nil field does not filter.
type CashDisbursementFilter struct {
	Status        *DocumentStatus
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
}

type CashDisbursementPage struct {
	Items []CashDisbursementSummary
	Total int64
}

// CashDisbursementFormOptions are the Base Currency, the active Cash Accounts to pay from, the
// Accounts a line may name (active leaves) and the Cost Centers it may name (active), all by code.
type CashDisbursementFormOptions struct {
	Currency     Currency
	CashAccounts []CashAccountRef
	Accounts     []AccountRef
	CostCenters  []core.CostCenterRef
}

// cashDisbursementSequence numbers Kas Keluar per Cash Account, every month from 1 again.
var cashDisbursementSequence = core.SequenceTemplate{Format: "BKK/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

func cashDisbursementSideAmounts(lines []CashDisbursementDraftLine) []sideAmount {
	out := make([]sideAmount, len(lines))
	for i, l := range lines {
		out[i] = sideAmount{Side: l.Side, Amount: l.Amount}
	}
	return out
}

func (s *service) CashDisbursementFormOptions(ctx context.Context) (CashDisbursementFormOptions, error) {
	journal, err := s.ManualJournalFormOptions(ctx)
	if err != nil {
		return CashDisbursementFormOptions{}, err
	}
	cashAccounts, err := s.ActiveCashAccounts(ctx)
	if err != nil {
		return CashDisbursementFormOptions{}, err
	}
	return CashDisbursementFormOptions{
		Currency: journal.Currency, CashAccounts: cashAccounts, Accounts: journal.Accounts, CostCenters: journal.CostCenters,
	}, nil
}

func (s *service) CreateCashDisbursement(ctx context.Context, by uuid.UUID, draft CashDisbursementDraft) (CashDisbursement, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		draft, err := s.checkCashDisbursementDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		n, err := q.NextCashDisbursementDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCashDisbursement(ctx, store.InsertCashDisbursementParams{
			DraftCode:     DraftCode(n),
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Payee:         optionalText(draft.Payee),
			Reference:     optionalText(draft.Reference),
			Notes:         optionalText(draft.Notes),
			CurrencyCode:  currency.Code,
			ExchangeRate:  currency.ExchangeRate,
			NetTotal:      netCashTotal(cashDisbursementDefaultSide, cashDisbursementSideAmounts(draft.Lines)),
			Now:           s.now(),
			By:            by,
		})
		if err != nil {
			return fmt.Errorf("insert cash disbursement: %w", err)
		}
		return insertCashDisbursementLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashDisbursement{}, fmt.Errorf("create cash disbursement: %w", err)
	}
	return s.CashDisbursement(ctx, id)
}

func (s *service) UpdateCashDisbursement(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashDisbursementDraft, version int) (CashDisbursement, error) {
	ref := DocumentRef{Type: JournalSourceCashDisbursement, ID: id, Version: version}
	// The draft is checked once the document is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err := s.UpdateDraft(ctx, by, ref, func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		draft, err := s.checkCashDisbursementDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		q := s.q.WithTx(tx)
		rows, err := q.UpdateCashDisbursement(ctx, store.UpdateCashDisbursementParams{
			ID:            id,
			Version:       w.Version,
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Payee:         optionalText(draft.Payee),
			Reference:     optionalText(draft.Reference),
			Notes:         optionalText(draft.Notes),
			NetTotal:      netCashTotal(cashDisbursementDefaultSide, cashDisbursementSideAmounts(draft.Lines)),
			Now:           w.At,
			By:            w.By,
		})
		if err != nil {
			return 0, fmt.Errorf("update cash disbursement: %w", err)
		}
		if rows != 1 {
			return rows, nil
		}
		if err := q.DeleteCashDisbursementLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete cash disbursement lines: %w", err)
		}
		return rows, insertCashDisbursementLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashDisbursement{}, err
	}
	return s.CashDisbursement(ctx, id)
}

func insertCashDisbursementLines(ctx context.Context, q *store.Queries, documentID uuid.UUID, lines []CashDisbursementDraftLine) error {
	for i, l := range lines {
		rows, err := q.InsertCashDisbursementLine(ctx, store.InsertCashDisbursementLineParams{
			CashDisbursementID: documentID,
			LineNo:             int32(i + 1), //nolint:gosec // the draft check caps lines far below int32.
			AccountID:          l.AccountID,
			Description:        optionalText(l.Description),
			Side:               string(l.Side),
			Amount:             l.Amount,
			CostCenterID:       l.CostCenterID,
		})
		if err != nil {
			return fmt.Errorf("insert cash disbursement line %d: %w", i+1, err)
		}
		if rows != 1 {
			return fmt.Errorf("insert cash disbursement line %d: document %s not found", i+1, documentID)
		}
	}
	return nil
}

// checkCashDisbursementDraft trims draft and rejects what no draft may hold, with every problem
// at once, reading in tx. Whether the Cash Account is active, the total above zero and the lines
// fit the rules of a Cash Disbursement wait for submit.
func (s *service) checkCashDisbursementDraft(ctx context.Context, tx pgx.Tx, draft CashDisbursementDraft, currency Currency) (CashDisbursementDraft, error) {
	var fields []core.FieldError
	draft.Payee, draft.Reference, draft.Notes = strings.TrimSpace(draft.Payee), strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "payee", draft.Payee, core.MaxShortText)
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.CashAccountID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "cash_account_id", Message: "wajib diisi"})
	} else {
		found, err := s.LockCashAccountRefs(ctx, tx, []uuid.UUID{draft.CashAccountID})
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
	lines := make([]CashDisbursementDraftLine, len(draft.Lines))
	refs := make([]lineRefs, len(draft.Lines))
	for i, l := range draft.Lines {
		l.Description = strings.TrimSpace(l.Description)
		lines[i], refs[i] = l, lineRefs{AccountID: l.AccountID, CostCenterID: l.CostCenterID}
		at := func(field string) string { return lineField(i, field) }
		if l.AccountID == uuid.Nil {
			fields = append(fields, core.FieldError{Field: at("account_id"), Message: "wajib diisi"})
		}
		if l.Side != JournalSideDebit && l.Side != JournalSideCredit {
			fields = append(fields, core.FieldError{Field: at("side"), Message: "harus DEBIT atau CREDIT"})
		}
		if message := amountError(l.Amount, currency); message != "" {
			fields = append(fields, core.FieldError{Field: at("amount"), Message: message})
		}
		fields = core.AppendTooLong(fields, at("description"), l.Description, core.MaxLongText)
	}
	draft.Lines = lines
	missing, err := s.missingReferences(ctx, tx, refs)
	if err != nil {
		return draft, err
	}
	fields = append(fields, missing...)
	if len(fields) > 0 {
		return draft, &core.ValidationError{Fields: fields}
	}
	return draft, nil
}

func (s *service) CashDisbursement(ctx context.Context, id uuid.UUID) (CashDisbursement, error) {
	return readDocumentOf(ctx, s, documentReader[store.GetCashDisbursementRow, store.ListCashDisbursementLinesRow, CashDisbursement]{
		kind:     "cash disbursement",
		notFound: ErrCashDisbursementNotFound,
		header:   func(q *store.Queries) (store.GetCashDisbursementRow, error) { return q.GetCashDisbursement(ctx, id) },
		lines: func(q *store.Queries) ([]store.ListCashDisbursementLinesRow, error) {
			return q.ListCashDisbursementLines(ctx, id)
		},
		build: func(tx pgx.Tx, row store.GetCashDisbursementRow, lines []store.ListCashDisbursementLinesRow) (CashDisbursement, error) {
			return s.toCashDisbursement(ctx, tx, row, lines)
		},
	})
}

func (s *service) toCashDisbursement(ctx context.Context, tx pgx.Tx, row store.GetCashDisbursementRow, rows []store.ListCashDisbursementLinesRow) (CashDisbursement, error) {
	lines := make([]cashMovementLineRow, len(rows))
	for i, l := range rows {
		lines[i] = cashMovementLineRow{
			accountID: l.AccountID, accountCode: l.AccountCode, accountName: l.AccountName,
			side: l.Side, amount: l.Amount, description: l.Description, costCenterID: l.CostCenterID,
		}
	}
	doc, err := s.toCashMovement(ctx, tx, "cash disbursement", cashMovementRow{
		id: row.ID, cashAccountID: row.CashAccountID, draftCode: row.DraftCode, number: row.Number, status: row.Status,
		documentDate: row.DocumentDate, reference: row.Reference, notes: row.Notes, currencyCode: row.CurrencyCode,
		exchangeRate: row.ExchangeRate, netTotal: row.NetTotal, version: row.Version,
		trail: DocumentTrailRecord{
			CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
			UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
			SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
			PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
			VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
			ReversalJournalEntryID: row.ReversalJournalEntryID,
		},
	}, lines)
	if err != nil {
		return CashDisbursement{}, err
	}
	return CashDisbursement{cashMovementDoc: doc, Payee: textOf(row.Payee)}, nil
}

func (s *service) CashDisbursements(ctx context.Context, filter CashDisbursementFilter, page core.Page) (CashDisbursementPage, error) {
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return CashDisbursementPage{}, err
	}
	status := statusFilterOf(filter.Status)
	var (
		rows  []store.ListCashDisbursementsRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListCashDisbursements(ctx, store.ListCashDisbursementsParams{
			Status:        status,
			CashAccountID: filter.CashAccountID,
			DateFrom:      filter.DateFrom,
			DateTo:        filter.DateTo,
			PageOffset:    page.Offset(),
			PageSize:      int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list cash disbursements: %w", err)
		}
		total, err = q.CountCashDisbursements(ctx, store.CountCashDisbursementsParams{
			Status: status, CashAccountID: filter.CashAccountID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		})
		if err != nil {
			return fmt.Errorf("count cash disbursements: %w", err)
		}
		return nil
	})
	if err != nil {
		return CashDisbursementPage{}, fmt.Errorf("read cash disbursement page: %w", err)
	}
	items := make([]CashDisbursementSummary, 0, len(rows))
	for _, row := range rows {
		summary, err := toCashMovementSummary("cash disbursement", cashMovementSummaryRow{
			id: row.ID, draftCode: row.DraftCode, number: row.Number, status: row.Status,
			cashAccountRow: store.ListCashAccountRefsRow{
				ID: row.CashAccountID, Code: row.CashAccountCode, Name: row.CashAccountName, Kind: row.CashAccountKind,
				AccountID: row.AccountID, AccountCode: row.AccountCode, AccountName: row.AccountName,
				AllowOverdraft: row.AllowOverdraft, IsActive: row.IsActive,
			},
			documentDate: row.DocumentDate, reference: row.Reference, currencyCode: row.CurrencyCode, netTotal: row.NetTotal,
		})
		if err != nil {
			return CashDisbursementPage{}, err
		}
		items = append(items, CashDisbursementSummary{cashMovementSummary: summary, Payee: textOf(row.Payee)})
	}
	return CashDisbursementPage{Items: items, Total: total}, nil
}
