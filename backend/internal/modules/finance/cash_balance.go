package finance

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// cashBalanceEffect is what a cash document does to the balance of a Cash Account's Account: it
// adds Change (negative for money going out) to the balance on and after Date.
type cashBalanceEffect struct {
	Date   time.Time
	Change decimal.Decimal
}

func (s *service) CashBalanceViolations(ctx context.Context, tx pgx.Tx, cash CashAccountRef, date time.Time, change decimal.Decimal) ([]PostingViolation, error) {
	return s.cashBalanceViolations(ctx, tx, cash, cashBalanceEffect{Date: date, Change: change})
}

// cashBalanceViolations is why the effect may not be made on cash: it would leave the balance of
// the Cash Account's Account below zero at the end of the effect's date or of any later date on
// which the Account moves, and the Cash Account may not overdraw. Only the dates from the
// effect's on are looked at: a Manual Journal, which is not held to this rule, may already have
// taken the balance below zero before it.
//
// The caller holds cash FOR UPDATE (lockCashAccountRefs with forUpdate) in tx, so the balance read
// here stays true until tx ends and a second action on the same Cash Account waits for the first.
// Only an effect that takes money out is checked: money coming in never makes a balance worse.
func (s *service) cashBalanceViolations(ctx context.Context, tx pgx.Tx, cash CashAccountRef, effect cashBalanceEffect) ([]PostingViolation, error) {
	if cash.AllowOverdraft || !effect.Change.IsNegative() {
		return nil, nil
	}
	q := s.q.WithTx(tx)
	opening, err := q.AccountBalancesAsOf(ctx, store.AccountBalancesAsOfParams{
		Ids: []uuid.UUID{cash.Account.ID}, AsOf: effect.Date.AddDate(0, 0, -1),
	})
	if err != nil {
		return nil, fmt.Errorf("read the balance of cash account %s: %w", cash.Code, err)
	}
	running := decimal.Zero
	if len(opening) == 1 {
		running = opening[0].Balance
	}
	moves, err := q.AccountMovementsFrom(ctx, store.AccountMovementsFromParams{AccountID: cash.Account.ID, FromDate: effect.Date})
	if err != nil {
		return nil, fmt.Errorf("read the movements of cash account %s: %w", cash.Code, err)
	}
	// The effect's own date is a date of the Account even where nothing else moved it.
	if !slices.ContainsFunc(moves, func(m store.AccountMovementsFromRow) bool { return m.EntryDate.Equal(effect.Date) }) {
		moves = append(moves, store.AccountMovementsFromRow{EntryDate: effect.Date, Movement: decimal.Zero})
		slices.SortFunc(moves, func(a, b store.AccountMovementsFromRow) int { return a.EntryDate.Compare(b.EntryDate) })
	}
	for _, m := range moves {
		running = running.Add(m.Movement)
		if m.EntryDate.Equal(effect.Date) {
			running = running.Add(effect.Change)
		}
		if running.IsNegative() {
			currency, err := s.DocumentCurrency(ctx, tx)
			if err != nil {
				return nil, err
			}
			return []PostingViolation{{
				Code: PostingCashBalanceNegative, Field: "cash_account_id",
				Message: fmt.Sprintf("saldo Rekening Kas/Bank %s menjadi negatif mulai tanggal %s, kurang %s",
					cash.Code, core.FormatDate(m.EntryDate), currency.Format(running.Neg())),
			}}, nil
		}
	}
	return nil, nil
}
