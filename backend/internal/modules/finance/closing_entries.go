package finance

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// closeYearOf posts the Jurnal Penutup when fiscalPeriodID is the last period of its Fiscal
// Year, in tx and before the period closes, so its date is still open (ADR 0003, ADR 0010).
// It zeroes what is left on every Revenue and Expense Account per Cost Center into the
// Account mapped to RETAINED_EARNINGS. The balances already count any earlier Jurnal
// Penutup, so closing again posts only what is new, and nothing at all when nothing is left.
func (s *service) closeYearOf(ctx context.Context, tx pgx.Tx, by, fiscalPeriodID uuid.UUID) error {
	q := s.q.WithTx(tx)
	year, err := q.ClosingYearOfPeriod(ctx, fiscalPeriodID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find the fiscal year the period ends: %w", err)
	}
	retained, err := q.MappedAccount(ctx, string(AccountMappingRetainedEarnings))
	if errors.Is(err, pgx.ErrNoRows) {
		return &AccountMappingMissingError{Code: AccountMappingRetainedEarnings}
	}
	if err != nil {
		return fmt.Errorf("find retained earnings account: %w", err)
	}
	balances, err := q.ClosingBalances(ctx, year.EndDate)
	if err != nil {
		return fmt.Errorf("sum balances to close: %w", err)
	}
	if len(balances) == 0 {
		return nil
	}
	lines, err := closingLines(balances, retained.ID)
	if err != nil {
		return err
	}

	code, err := s.core.BaseCurrencyCode(ctx, tx)
	if err != nil {
		return err
	}
	number, err := s.core.NextDocumentNumber(ctx, tx, core.DocumentTypeClosingEntry, year.EndDate)
	if err != nil {
		return fmt.Errorf("number closing entry: %w", err)
	}
	id, err := q.InsertClosingEntry(ctx, store.InsertClosingEntryParams{
		FiscalYearID: year.ID, ClosingNumber: number, ClosingDate: year.EndDate, Now: s.now(), By: by,
	})
	if err != nil {
		return fmt.Errorf("write closing entry: %w", err)
	}
	_, err = s.PostJournal(ctx, tx, PostJournalRequest{
		JournalRequest: JournalRequest{
			Date: year.EndDate, CurrencyCode: code, ExchangeRate: decimal.NewFromInt(1), Lines: lines,
		},
		SourceType:   JournalSourceClosingEntry,
		SourceID:     id,
		SourceNumber: number,
		Description:  "Jurnal Penutup " + year.Name,
		By:           by,
	})
	if err != nil {
		return fmt.Errorf("post closing entry %s: %w", number, err)
	}
	return nil
}

// closingLines puts each balance on the other side, then the net into Laba Ditahan without a
// Cost Center: Kredit for a profit, Debit for a loss, and no line when the year broke even.
func closingLines(balances []store.ClosingBalancesRow, retainedID uuid.UUID) ([]JournalRequestLine, error) {
	lines := make([]JournalRequestLine, 0, len(balances)+1)
	// Debit positive, so a profit leaves it negative.
	net := decimal.Zero
	for _, b := range balances {
		balance, err := decimal.NewFromString(b.Balance)
		if err != nil {
			return nil, fmt.Errorf("read balance to close of account %s: %w", b.AccountID, err)
		}
		net = net.Add(balance)
		side := JournalSideCredit
		if balance.IsNegative() {
			side = JournalSideDebit
		}
		lines = append(lines, JournalRequestLine{
			AccountID: b.AccountID, Side: side, AmountTx: balance.Abs(), CostCenterID: b.CostCenterID, ClosesBalance: true,
		})
	}
	switch {
	case net.IsNegative():
		lines = append(lines, JournalRequestLine{AccountID: retainedID, Side: JournalSideCredit, AmountTx: net.Neg()})
	case net.IsPositive():
		lines = append(lines, JournalRequestLine{AccountID: retainedID, Side: JournalSideDebit, AmountTx: net})
	}
	return lines, nil
}
