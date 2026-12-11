package finance

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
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
	Items   []GeneralLedgerLine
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
	fields := filter.Range.errors()
	ledger := GeneralLedger{Range: filter.Range}
	if filter.CostCenterID != nil {
		refs, err := s.core.CostCenterRefs(ctx, []uuid.UUID{*filter.CostCenterID})
		if err != nil {
			return GeneralLedger{}, fmt.Errorf("look up cost center: %w", err)
		}
		if ref, ok := refs[*filter.CostCenterID]; ok {
			ledger.CostCenter = &ref
		} else {
			fields = append(fields, core.FieldError{Field: "cost_center_id", Message: "Pusat Biaya tidak ditemukan"})
		}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return GeneralLedger{}, err
	}
	ledger.Currency = currency

	var (
		totals store.LedgerBalancesRow
		rows   []store.ListLedgerLinesRow
	)
	// One snapshot, so the page, the balances and the count agree.
	err = pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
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
		if totals, err = q.LedgerBalances(ctx, store.LedgerBalancesParams{
			AccountID: filter.AccountID, DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID,
		}); err != nil {
			return fmt.Errorf("sum ledger: %w", err)
		}
		rows, err = q.ListLedgerLines(ctx, store.ListLedgerLinesParams{
			AccountID: filter.AccountID, DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list ledger lines: %w", err)
		}
		return nil
	})
	if err != nil {
		return GeneralLedger{}, err
	}
	return s.toGeneralLedger(ctx, ledger, totals, rows)
}

func (s *service) toGeneralLedger(ctx context.Context, ledger GeneralLedger, totals store.LedgerBalancesRow, rows []store.ListLedgerLinesRow) (GeneralLedger, error) {
	opening, err := decimal.NewFromString(totals.Opening)
	if err != nil {
		return GeneralLedger{}, fmt.Errorf("read opening balance: %w", err)
	}
	movement, err := decimal.NewFromString(totals.Movement)
	if err != nil {
		return GeneralLedger{}, fmt.Errorf("read ledger movement: %w", err)
	}
	ledger.Opening, ledger.Closing, ledger.Total = balanceOf(opening), balanceOf(opening.Add(movement)), totals.Lines

	var costCenterIDs []uuid.UUID
	for _, row := range rows {
		if row.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *row.CostCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return GeneralLedger{}, fmt.Errorf("look up cost centers of ledger lines: %w", err)
	}
	ledger.Items = make([]GeneralLedgerLine, 0, len(rows))
	for _, row := range rows {
		amount, err := decimal.NewFromString(row.Amount)
		if err != nil {
			return GeneralLedger{}, fmt.Errorf("read ledger line amount: %w", err)
		}
		toDate, err := decimal.NewFromString(row.MovementToDate)
		if err != nil {
			return GeneralLedger{}, fmt.Errorf("read running balance: %w", err)
		}
		line := GeneralLedgerLine{
			EntryDate: row.EntryDate, SourceType: JournalSourceType(row.SourceType), SourceID: row.SourceID,
			SourceNumber: row.SourceNumber, Kind: JournalEntryKind(row.EntryKind), Description: row.Description,
			Memo: textOf(row.Memo), Side: JournalSide(row.Side), Amount: amount, Balance: balanceOf(opening.Add(toDate)),
		}
		if row.CostCenterID != nil {
			ref := costCenters[*row.CostCenterID]
			line.CostCenter = &ref
		}
		ledger.Items = append(ledger.Items, line)
	}
	return ledger, nil
}

func (s *service) TrialBalance(ctx context.Context, r ReportRange) (TrialBalance, error) {
	if fields := r.errors(); len(fields) > 0 {
		return TrialBalance{}, &core.ValidationError{Fields: fields}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return TrialBalance{}, err
	}
	rows, err := s.q.TrialBalance(ctx, store.TrialBalanceParams{DateFrom: r.From, DateTo: r.To})
	if err != nil {
		return TrialBalance{}, fmt.Errorf("read trial balance: %w", err)
	}
	report := TrialBalance{Currency: currency, Range: r, Rows: make([]TrialBalanceRow, 0, len(rows)), Totals: zeroAmounts}
	for _, row := range rows {
		opening, errOpening := decimal.NewFromString(row.Opening)
		debit, errDebit := decimal.NewFromString(row.Debit)
		credit, errCredit := decimal.NewFromString(row.Credit)
		if err := errors.Join(errOpening, errDebit, errCredit); err != nil {
			return TrialBalance{}, fmt.Errorf("read trial balance of account %s: %w", row.Code, err)
		}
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
