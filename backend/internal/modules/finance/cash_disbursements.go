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

type CashDisbursement struct {
	ID        uuid.UUID
	DraftCode string
	// Number is the official number, nil until the document is POSTED.
	Number       *string
	Status       DocumentStatus
	CashAccount  CashAccountRef
	DocumentDate time.Time
	Payee        string
	Reference    string
	Notes        string
	Currency     Currency
	ExchangeRate decimal.Decimal
	Lines        []CashDisbursementLine
	// NetTotal is what leaves the Cash Account: the lines on the default side less those on the
	// other.
	NetTotal decimal.Decimal
	Version  int32
	Trail    DocumentTrail
}

type CashDisbursementLine struct {
	Account     AccountRef
	Side        JournalSide
	Amount      decimal.Decimal
	Description string
	CostCenter  *core.CostCenterRef
}

// CashDisbursementSummary is a Cash Disbursement as a list shows it, without its lines.
type CashDisbursementSummary struct {
	ID           uuid.UUID
	DraftCode    string
	Number       *string
	Status       DocumentStatus
	CashAccount  CashAccountRef
	DocumentDate time.Time
	Payee        string
	Reference    string
	Currency     Currency
	NetTotal     decimal.Decimal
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

// netCashTotal is what a cash document moves through its Cash Account: the lines on defaultSide
// less those on the other.
func netCashTotal(defaultSide JournalSide, lines []CashDisbursementDraftLine) decimal.Decimal {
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
			NetTotal:      netCashTotal(cashDisbursementDefaultSide, draft.Lines),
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
			NetTotal:      netCashTotal(cashDisbursementDefaultSide, draft.Lines),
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
	currency, err := CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CashDisbursement{}, fmt.Errorf("cash disbursement %s: %w", row.ID, err)
	}
	trail, err := s.DocumentTrail(ctx, tx, DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
	})
	if err != nil {
		return CashDisbursement{}, fmt.Errorf("cash disbursement %s: %w", row.ID, err)
	}
	cashAccount, err := s.cashAccountIn(ctx, tx, row.CashAccountID)
	if err != nil {
		return CashDisbursement{}, fmt.Errorf("cash disbursement %s: %w", row.ID, err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range rows {
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefsIn(ctx, tx, costCenterIDs)
	if err != nil {
		return CashDisbursement{}, fmt.Errorf("look up cost centers of cash disbursement %s: %w", row.ID, err)
	}
	document := CashDisbursement{
		ID:           row.ID,
		DraftCode:    row.DraftCode,
		Number:       row.Number,
		Status:       DocumentStatus(row.Status),
		CashAccount:  cashAccount,
		DocumentDate: row.DocumentDate,
		Payee:        textOf(row.Payee),
		Reference:    textOf(row.Reference),
		Notes:        textOf(row.Notes),
		Currency:     currency,
		ExchangeRate: row.ExchangeRate,
		Lines:        make([]CashDisbursementLine, 0, len(rows)),
		NetTotal:     row.NetTotal,
		Version:      row.Version,
		Trail:        trail,
	}
	for _, l := range rows {
		line := CashDisbursementLine{
			Account:     AccountRef{ID: l.AccountID, Code: l.AccountCode, Name: l.AccountName},
			Side:        JournalSide(l.Side),
			Amount:      l.Amount,
			Description: textOf(l.Description),
		}
		if l.CostCenterID != nil {
			ref := costCenters[*l.CostCenterID]
			line.CostCenter = &ref
		}
		document.Lines = append(document.Lines, line)
	}
	return document, nil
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

func (s *service) CashDisbursements(ctx context.Context, filter CashDisbursementFilter, page core.Page) (CashDisbursementPage, error) {
	if err := CheckDocumentFilter(filter.Status, DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo}); err != nil {
		return CashDisbursementPage{}, err
	}
	var status *string
	if filter.Status != nil {
		st := string(*filter.Status)
		status = &st
	}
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
		currency, err := CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CashDisbursementPage{}, fmt.Errorf("cash disbursement %s: %w", row.ID, err)
		}
		items = append(items, CashDisbursementSummary{
			ID:        row.ID,
			DraftCode: row.DraftCode,
			Number:    row.Number,
			Status:    DocumentStatus(row.Status),
			CashAccount: toCashAccountRef(store.ListCashAccountRefsRow{
				ID: row.CashAccountID, Code: row.CashAccountCode, Name: row.CashAccountName, Kind: row.CashAccountKind,
				AccountID: row.AccountID, AccountCode: row.AccountCode, AccountName: row.AccountName,
				AllowOverdraft: row.AllowOverdraft, IsActive: row.IsActive,
			}),
			DocumentDate: row.DocumentDate,
			Payee:        textOf(row.Payee),
			Reference:    textOf(row.Reference),
			Currency:     currency,
			NetTotal:     row.NetTotal,
		})
	}
	return CashDisbursementPage{Items: items, Total: total}, nil
}
