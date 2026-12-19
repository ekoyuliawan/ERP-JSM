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

// JournalSourceCashReceipt is a Cash Receipt (Kas Masuk).
const JournalSourceCashReceipt JournalSourceType = "CASH_RECEIPT"

// ErrCashReceiptNotFound is returned when no Cash Receipt has the given id.
var ErrCashReceiptNotFound = core.NotFound("kas masuk tidak ditemukan")

// cashReceiptDefaultSide is the side of a Cash Receipt's lines unless a line says otherwise:
// money coming in is earned on Accounts credited.
const cashReceiptDefaultSide = JournalSideCredit

// CashReceiptDraft is everything a User writes on a Cash Receipt; saving it replaces the header
// and all lines. An empty Payer, Reference, Notes or Description means none.
type CashReceiptDraft struct {
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	Payer         string
	Reference     string
	Notes         string
	Lines         []CashReceiptDraftLine
}

type CashReceiptDraftLine struct {
	AccountID    uuid.UUID
	Side         JournalSide
	Amount       decimal.Decimal
	Description  string
	CostCenterID *uuid.UUID
}

// CashReceipt is a Kas Masuk once read: it shares everything but Payer, who gave it, with a
// Cash Disbursement.
type CashReceipt struct {
	cashMovementDoc
	Payer string
}

// CashReceiptLine is a Cash Receipt line: the same shape a Cash Disbursement line holds.
type CashReceiptLine = CashMovementLine

// CashReceiptSummary is a Cash Receipt as a list shows it, without its lines.
type CashReceiptSummary struct {
	cashMovementSummary
	Payer string
}

// CashReceiptFilter keeps only documents with Status, of CashAccountID, dated from DateFrom
// to DateTo inclusive; a nil field does not filter.
type CashReceiptFilter struct {
	Status        *DocumentStatus
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
}

type CashReceiptPage struct {
	Items []CashReceiptSummary
	Total int64
}

// CashReceiptFormOptions are the Base Currency, the active Cash Accounts to receive into, the
// Accounts a line may name (active leaves) and the Cost Centers it may name (active), all by
// code.
type CashReceiptFormOptions struct {
	Currency     Currency
	CashAccounts []CashAccountRef
	Accounts     []AccountRef
	CostCenters  []core.CostCenterRef
}

// cashReceiptSequence numbers Kas Masuk per Cash Account, every month from 1 again.
var cashReceiptSequence = core.SequenceTemplate{Format: "BKM/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

func cashReceiptSideAmounts(lines []CashReceiptDraftLine) []sideAmount {
	out := make([]sideAmount, len(lines))
	for i, l := range lines {
		out[i] = sideAmount{Side: l.Side, Amount: l.Amount}
	}
	return out
}

func (s *service) CashReceiptFormOptions(ctx context.Context) (CashReceiptFormOptions, error) {
	journal, err := s.ManualJournalFormOptions(ctx)
	if err != nil {
		return CashReceiptFormOptions{}, err
	}
	cashAccounts, err := s.ActiveCashAccounts(ctx)
	if err != nil {
		return CashReceiptFormOptions{}, err
	}
	return CashReceiptFormOptions{
		Currency: journal.Currency, CashAccounts: cashAccounts, Accounts: journal.Accounts, CostCenters: journal.CostCenters,
	}, nil
}

func (s *service) CreateCashReceipt(ctx context.Context, by uuid.UUID, draft CashReceiptDraft) (CashReceipt, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		draft, err := s.checkCashReceiptDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return err
		}
		q := s.q.WithTx(tx)
		n, err := q.NextCashReceiptDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCashReceipt(ctx, store.InsertCashReceiptParams{
			DraftCode:     DraftCode(n),
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Payer:         optionalText(draft.Payer),
			Reference:     optionalText(draft.Reference),
			Notes:         optionalText(draft.Notes),
			CurrencyCode:  currency.Code,
			ExchangeRate:  currency.ExchangeRate,
			NetTotal:      netCashTotal(cashReceiptDefaultSide, cashReceiptSideAmounts(draft.Lines)),
			Now:           s.now(),
			By:            by,
		})
		if err != nil {
			return fmt.Errorf("insert cash receipt: %w", err)
		}
		return insertCashReceiptLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashReceipt{}, fmt.Errorf("create cash receipt: %w", err)
	}
	return s.CashReceipt(ctx, id)
}

func (s *service) UpdateCashReceipt(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CashReceiptDraft, version int) (CashReceipt, error) {
	ref := DocumentRef{Type: JournalSourceCashReceipt, ID: id, Version: version}
	// The draft is checked once the document is locked at its current version, so a stale edit is
	// a version conflict before anything it holds is.
	err := s.UpdateDraft(ctx, by, ref, func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		currency, err := s.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		draft, err := s.checkCashReceiptDraft(ctx, tx, draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		q := s.q.WithTx(tx)
		rows, err := q.UpdateCashReceipt(ctx, store.UpdateCashReceiptParams{
			ID:            id,
			Version:       w.Version,
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			Payer:         optionalText(draft.Payer),
			Reference:     optionalText(draft.Reference),
			Notes:         optionalText(draft.Notes),
			NetTotal:      netCashTotal(cashReceiptDefaultSide, cashReceiptSideAmounts(draft.Lines)),
			Now:           w.At,
			By:            w.By,
		})
		if err != nil {
			return 0, fmt.Errorf("update cash receipt: %w", err)
		}
		if rows != 1 {
			return rows, nil
		}
		if err := q.DeleteCashReceiptLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete cash receipt lines: %w", err)
		}
		return rows, insertCashReceiptLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return CashReceipt{}, err
	}
	return s.CashReceipt(ctx, id)
}

func insertCashReceiptLines(ctx context.Context, q *store.Queries, documentID uuid.UUID, lines []CashReceiptDraftLine) error {
	for i, l := range lines {
		rows, err := q.InsertCashReceiptLine(ctx, store.InsertCashReceiptLineParams{
			CashReceiptID: documentID,
			LineNo:        int32(i + 1), //nolint:gosec // the draft check caps lines far below int32.
			AccountID:     l.AccountID,
			Description:   optionalText(l.Description),
			Side:          string(l.Side),
			Amount:        l.Amount,
			CostCenterID:  l.CostCenterID,
		})
		if err != nil {
			return fmt.Errorf("insert cash receipt line %d: %w", i+1, err)
		}
		if rows != 1 {
			return fmt.Errorf("insert cash receipt line %d: document %s not found", i+1, documentID)
		}
	}
	return nil
}

// checkCashReceiptDraft trims draft and rejects what no draft may hold, with every problem
// at once, reading in tx. Whether the Cash Account is active, the total above zero and the lines
// fit the rules of a Cash Receipt wait for submit.
func (s *service) checkCashReceiptDraft(ctx context.Context, tx pgx.Tx, draft CashReceiptDraft, currency Currency) (CashReceiptDraft, error) {
	var fields []core.FieldError
	draft.Payer, draft.Reference, draft.Notes = strings.TrimSpace(draft.Payer), strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "payer", draft.Payer, core.MaxShortText)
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
	lines := make([]CashReceiptDraftLine, len(draft.Lines))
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

func (s *service) CashReceipt(ctx context.Context, id uuid.UUID) (CashReceipt, error) {
	return readDocumentOf(ctx, s, documentReader[store.GetCashReceiptRow, store.ListCashReceiptLinesRow, CashReceipt]{
		kind:     "cash receipt",
		notFound: ErrCashReceiptNotFound,
		header:   func(q *store.Queries) (store.GetCashReceiptRow, error) { return q.GetCashReceipt(ctx, id) },
		lines: func(q *store.Queries) ([]store.ListCashReceiptLinesRow, error) {
			return q.ListCashReceiptLines(ctx, id)
		},
		build: func(tx pgx.Tx, row store.GetCashReceiptRow, lines []store.ListCashReceiptLinesRow) (CashReceipt, error) {
			return s.toCashReceipt(ctx, tx, row, lines)
		},
	})
}

func (s *service) toCashReceipt(ctx context.Context, tx pgx.Tx, row store.GetCashReceiptRow, rows []store.ListCashReceiptLinesRow) (CashReceipt, error) {
	lines := make([]cashMovementLineRow, len(rows))
	for i, l := range rows {
		lines[i] = cashMovementLineRow{
			accountID: l.AccountID, accountCode: l.AccountCode, accountName: l.AccountName,
			side: l.Side, amount: l.Amount, description: l.Description, costCenterID: l.CostCenterID,
		}
	}
	doc, err := s.toCashMovement(ctx, tx, "cash receipt", cashMovementRow{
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
		return CashReceipt{}, err
	}
	return CashReceipt{cashMovementDoc: doc, Payer: textOf(row.Payer)}, nil
}

func (s *service) CashReceipts(ctx context.Context, filter CashReceiptFilter, page core.Page) (CashReceiptPage, error) {
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return CashReceiptPage{}, err
	}
	status := statusFilterOf(filter.Status)
	var (
		rows  []store.ListCashReceiptsRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListCashReceipts(ctx, store.ListCashReceiptsParams{
			Status:        status,
			CashAccountID: filter.CashAccountID,
			DateFrom:      filter.DateFrom,
			DateTo:        filter.DateTo,
			PageOffset:    page.Offset(),
			PageSize:      int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list cash receipts: %w", err)
		}
		total, err = q.CountCashReceipts(ctx, store.CountCashReceiptsParams{
			Status: status, CashAccountID: filter.CashAccountID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		})
		if err != nil {
			return fmt.Errorf("count cash receipts: %w", err)
		}
		return nil
	})
	if err != nil {
		return CashReceiptPage{}, fmt.Errorf("read cash receipt page: %w", err)
	}
	items := make([]CashReceiptSummary, 0, len(rows))
	for _, row := range rows {
		summary, err := toCashMovementSummary("cash receipt", cashMovementSummaryRow{
			id: row.ID, draftCode: row.DraftCode, number: row.Number, status: row.Status,
			cashAccountRow: store.ListCashAccountRefsRow{
				ID: row.CashAccountID, Code: row.CashAccountCode, Name: row.CashAccountName, Kind: row.CashAccountKind,
				AccountID: row.AccountID, AccountCode: row.AccountCode, AccountName: row.AccountName,
				AllowOverdraft: row.AllowOverdraft, IsActive: row.IsActive,
			},
			documentDate: row.DocumentDate, reference: row.Reference, currencyCode: row.CurrencyCode, netTotal: row.NetTotal,
		})
		if err != nil {
			return CashReceiptPage{}, err
		}
		items = append(items, CashReceiptSummary{cashMovementSummary: summary, Payer: textOf(row.Payer)})
	}
	return CashReceiptPage{Items: items, Total: total}, nil
}
