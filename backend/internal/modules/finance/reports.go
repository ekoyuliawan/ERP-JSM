package finance

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// Balance is an Account's balance and the side it lies on. Side is empty when Amount is zero.
type Balance struct {
	Amount decimal.Decimal
	Side   JournalSide
}

// balanceOf reads a signed sum (Debit positive) as a Balance.
func balanceOf(signed decimal.Decimal) Balance {
	switch {
	case signed.IsPositive():
		return Balance{Amount: signed, Side: JournalSideDebit}
	case signed.IsNegative():
		return Balance{Amount: signed.Neg(), Side: JournalSideCredit}
	}
	return Balance{Amount: decimal.Zero}
}

// ReportRange is the dates a report covers, both inclusive.
type ReportRange struct {
	From time.Time
	To   time.Time
}

func (r ReportRange) errors() []core.FieldError {
	if r.To.Before(r.From) {
		return []core.FieldError{{Field: "date_to", Message: "tidak boleh sebelum date_from"}}
	}
	return nil
}

type GeneralLedgerFilter struct {
	AccountID uuid.UUID
	Range     ReportRange
	// CostCenterID keeps only the lines of one Cost Center, for the opening balance too.
	CostCenterID *uuid.UUID
}

// GeneralLedger is one page of an Account's Journal Entry lines in a range.
type GeneralLedger struct {
	Account    AccountRef
	Currency   Currency
	CostCenter *core.CostCenterRef
	Range      ReportRange
	// Opening is the balance of every line before the range; Closing adds the whole range.
	Opening Balance
	Closing Balance
	// TotalDebit and TotalCredit add up every line in the range.
	TotalDebit  decimal.Decimal
	TotalCredit decimal.Decimal
	Items       []GeneralLedgerLine
	// Total counts every line in the range.
	Total int64
}

type GeneralLedgerLine struct {
	EntryDate    time.Time
	SourceType   JournalSourceType
	SourceID     uuid.UUID
	SourceNumber string
	Kind         JournalEntryKind
	Description  string
	Memo         string
	CostCenter   *core.CostCenterRef
	Side         JournalSide
	// Amount is in the Base Currency.
	Amount decimal.Decimal
	// Balance runs from the opening balance up to and including this line.
	Balance Balance
}

// GeneralLedgerOptions are what the Buku Besar may be filtered by: every leaf Account and
// every Cost Center, active or not, ordered by code.
type GeneralLedgerOptions struct {
	Accounts    []AccountRef
	CostCenters []core.CostCenterRef
}

// TrialBalanceAmounts are the columns of the Neraca Saldo. Each balance sits in its Debit or
// its Kredit column, the other being zero.
type TrialBalanceAmounts struct {
	OpeningDebit, OpeningCredit decimal.Decimal
	Debit, Credit               decimal.Decimal
	ClosingDebit, ClosingCredit decimal.Decimal
}

func (a TrialBalanceAmounts) add(b TrialBalanceAmounts) TrialBalanceAmounts {
	return TrialBalanceAmounts{
		OpeningDebit: a.OpeningDebit.Add(b.OpeningDebit), OpeningCredit: a.OpeningCredit.Add(b.OpeningCredit),
		Debit: a.Debit.Add(b.Debit), Credit: a.Credit.Add(b.Credit),
		ClosingDebit: a.ClosingDebit.Add(b.ClosingDebit), ClosingCredit: a.ClosingCredit.Add(b.ClosingCredit),
	}
}

type TrialBalanceRow struct {
	Account AccountRef
	TrialBalanceAmounts
}

// TrialBalance lists every leaf Account with a balance or a movement in Range, ordered by
// code. Totals always balance: each Debit column equals its Kredit column.
type TrialBalance struct {
	Currency Currency
	Range    ReportRange
	Rows     []TrialBalanceRow
	Totals   TrialBalanceAmounts
}

var zeroAmounts = TrialBalanceAmounts{
	OpeningDebit: decimal.Zero, OpeningCredit: decimal.Zero, Debit: decimal.Zero, Credit: decimal.Zero,
	ClosingDebit: decimal.Zero, ClosingCredit: decimal.Zero,
}

// debitCredit splits a signed balance into the Debit and Kredit columns of a report: one of
// them holds the balance, the other is zero.
func debitCredit(signed decimal.Decimal) (debit, credit decimal.Decimal) {
	b := balanceOf(signed)
	if b.Side == JournalSideCredit {
		return decimal.Zero, b.Amount
	}
	return b.Amount, decimal.Zero
}

func (s *service) GeneralLedgerOptions(ctx context.Context) (GeneralLedgerOptions, error) {
	rows, err := s.q.ListLedgerAccountRefs(ctx)
	if err != nil {
		return GeneralLedgerOptions{}, fmt.Errorf("list ledger accounts: %w", err)
	}
	accounts := make([]AccountRef, 0, len(rows))
	for _, row := range rows {
		accounts = append(accounts, AccountRef(row))
	}
	costCenters, err := s.core.AllCostCenters(ctx)
	if err != nil {
		return GeneralLedgerOptions{}, fmt.Errorf("list cost centers: %w", err)
	}
	return GeneralLedgerOptions{Accounts: accounts, CostCenters: costCenters}, nil
}

func (s *service) GeneralLedger(ctx context.Context, filter GeneralLedgerFilter, page core.Page) (GeneralLedger, error) {
	var ledger GeneralLedger
	err := s.readLedger(ctx, filter, func(q *store.Queries, head GeneralLedger, opening decimal.Decimal) error {
		rows, err := q.ListLedgerLines(ctx, ledgerPage(filter, page))
		if err != nil {
			return fmt.Errorf("list ledger lines: %w", err)
		}
		head.Items, err = s.ledgerLines(ctx, opening, rows)
		ledger = head
		return err
	})
	return ledger, err
}

// ledgerExportBatch is how many lines GeneralLedgerAll reads at a time; tests shrink it.
var ledgerExportBatch = 5000

func (s *service) GeneralLedgerAll(
	ctx context.Context, filter GeneralLedgerFilter, write func(GeneralLedger, iter.Seq2[GeneralLedgerLine, error]) error,
) error {
	return s.readLedger(ctx, filter, func(q *store.Queries, head GeneralLedger, opening decimal.Decimal) error {
		return write(head, func(yield func(GeneralLedgerLine, error) bool) {
			params := store.LedgerLinesAfterParams{
				AccountID: filter.AccountID, DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID,
				BatchSize: int32(ledgerExportBatch), //nolint:gosec // a small constant.
			}
			movement := decimal.Zero
			for {
				batch, err := q.LedgerLinesAfter(ctx, params)
				if err != nil {
					yield(GeneralLedgerLine{}, fmt.Errorf("list ledger lines: %w", err))
					return
				}
				rows := make([]store.ListLedgerLinesRow, 0, len(batch))
				for _, row := range batch {
					amount := row.Amount
					if row.Side == string(JournalSideCredit) {
						amount = amount.Neg()
					}
					movement = movement.Add(amount)
					rows = append(rows, store.ListLedgerLinesRow{
						EntryDate: row.EntryDate, SourceType: row.SourceType, SourceID: row.SourceID, SourceNumber: row.SourceNumber,
						EntryKind: row.EntryKind, Description: row.Description, Memo: row.Memo, CostCenterID: row.CostCenterID,
						Side: row.Side, Amount: row.Amount, MovementToDate: movement,
					})
				}
				lines, err := s.ledgerLines(ctx, opening, rows)
				if err != nil {
					yield(GeneralLedgerLine{}, err)
					return
				}
				for _, l := range lines {
					if !yield(l, nil) {
						return
					}
				}
				if len(batch) < ledgerExportBatch {
					return
				}
				last := batch[len(batch)-1]
				params.AfterDate, params.AfterCreatedAt, params.AfterJournalEntryID = &last.EntryDate, &last.CreatedAt, &last.JournalEntryID
				params.AfterLineNo = pgtype.Int4{Int32: last.LineNo, Valid: true}
			}
		})
	})
}

func ledgerPage(filter GeneralLedgerFilter, page core.Page) store.ListLedgerLinesParams {
	return store.ListLedgerLinesParams{
		AccountID: filter.AccountID, DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID,
		PageOffset: page.Offset(),
		PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
	}
}

// readLedger checks filter, then hands read the ledger without its lines, and its signed
// opening balance (Debit positive), in one snapshot so lines, balances and count agree.
func (s *service) readLedger(
	ctx context.Context, filter GeneralLedgerFilter, read func(q *store.Queries, head GeneralLedger, opening decimal.Decimal) error,
) error {
	fields := filter.Range.errors()
	ledger := GeneralLedger{Range: filter.Range}
	if filter.CostCenterID != nil {
		refs, err := s.core.CostCenterRefs(ctx, []uuid.UUID{*filter.CostCenterID})
		if err != nil {
			return fmt.Errorf("look up cost center: %w", err)
		}
		if ref, ok := refs[*filter.CostCenterID]; ok {
			ledger.CostCenter = &ref
		} else {
			fields = append(fields, core.FieldError{Field: "cost_center_id", Message: "Pusat Biaya tidak ditemukan"})
		}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return err
	}
	ledger.Currency = currency

	return db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		account, err := q.GetLedgerAccountRef(ctx, filter.AccountID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			fields = append([]core.FieldError{{Field: "account_id", Message: "Akun tidak ditemukan"}}, fields...)
		case err != nil:
			return fmt.Errorf("read account: %w", err)
		case !account.IsPostable:
			// Only a leaf is posted to; a header sums its leaves and has no ledger of its own.
			fields = append([]core.FieldError{{Field: "account_id", Message: "harus Akun Detail, bukan Akun Header"}}, fields...)
		}
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		ledger.Account = AccountRef{ID: account.ID, Code: account.Code, Name: account.Name}
		totals, err := q.LedgerBalances(ctx, store.LedgerBalancesParams{
			AccountID: filter.AccountID, DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID,
		})
		if err != nil {
			return fmt.Errorf("sum ledger: %w", err)
		}
		opening, movement := totals.Opening, totals.Movement
		ledger.Opening, ledger.Closing, ledger.Total = balanceOf(opening), balanceOf(opening.Add(movement)), totals.Lines
		ledger.TotalDebit, ledger.TotalCredit = totals.Debit, totals.Credit
		return read(q, ledger, opening)
	})
}

// ledgerLines reads rows, each balance running on from opening.
func (s *service) ledgerLines(ctx context.Context, opening decimal.Decimal, rows []store.ListLedgerLinesRow) ([]GeneralLedgerLine, error) {
	var costCenterIDs []uuid.UUID
	for _, row := range rows {
		if row.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *row.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("look up cost centers of ledger lines: %w", err)
	}
	lines := make([]GeneralLedgerLine, 0, len(rows))
	for _, row := range rows {
		line := GeneralLedgerLine{
			EntryDate: row.EntryDate, SourceType: JournalSourceType(row.SourceType), SourceID: row.SourceID,
			SourceNumber: row.SourceNumber, Kind: JournalEntryKind(row.EntryKind), Description: row.Description,
			Memo: db.TextOf(row.Memo), Side: JournalSide(row.Side), Amount: row.Amount, Balance: balanceOf(opening.Add(row.MovementToDate)),
		}
		if row.CostCenterID != nil {
			ref := costCenters[*row.CostCenterID]
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	return lines, nil
}

func (s *service) TrialBalance(ctx context.Context, r ReportRange) (TrialBalance, error) {
	if fields := r.errors(); len(fields) > 0 {
		return TrialBalance{}, &core.ValidationError{Fields: fields}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return TrialBalance{}, err
	}
	return inSnapshot(ctx, s, func(q *store.Queries) (TrialBalance, error) {
		return trialBalanceOf(ctx, q, currency, r)
	})
}

// inSnapshot runs build on one read-only snapshot of the books, so every query of a report, and
// of its export, sees the same Journal Entries: no column is read before a post and another after.
// build gets only the snapshot's queries, never the pool.
func inSnapshot[T any](ctx context.Context, s *service, build func(q *store.Queries) (T, error)) (T, error) {
	return inSnapshotWith(ctx, s, func(q *store.Queries, _ pgx.Tx) (T, error) { return build(q) })
}

// inSnapshotWith is inSnapshot for a report that also asks another module through an injected interface
// (the Neraca asks the receivables of Customers): build gets the snapshot's transaction to hand it on, so
// what the other module reads is of the same moment as the books.
func inSnapshotWith[T any](ctx context.Context, s *service, build func(q *store.Queries, tx pgx.Tx) (T, error)) (T, error) {
	var report T
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		report, err = build(s.q.WithTx(tx), tx)
		return err
	})
	return report, err
}

func trialBalanceOf(ctx context.Context, q *store.Queries, currency Currency, r ReportRange) (TrialBalance, error) {
	rows, err := q.TrialBalance(ctx, store.TrialBalanceParams{DateFrom: r.From, DateTo: r.To})
	if err != nil {
		return TrialBalance{}, fmt.Errorf("read trial balance: %w", err)
	}
	report := TrialBalance{Currency: currency, Range: r, Rows: make([]TrialBalanceRow, 0, len(rows)), Totals: zeroAmounts}
	for _, row := range rows {
		opening, debit, credit := row.Opening, row.Debit, row.Credit
		var line TrialBalanceAmounts
		line.OpeningDebit, line.OpeningCredit = debitCredit(opening)
		line.Debit, line.Credit = debit, credit
		line.ClosingDebit, line.ClosingCredit = debitCredit(opening.Add(debit).Sub(credit))
		report.Rows = append(report.Rows, TrialBalanceRow{
			Account:             AccountRef{ID: row.ID, Code: row.Code, Name: row.Name},
			TrialBalanceAmounts: line,
		})
		report.Totals = report.Totals.add(line)
	}
	return report, nil
}
