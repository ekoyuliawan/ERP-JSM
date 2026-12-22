package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

// CustomerReceivable is what one Customer owes net on a date: positive for what it owes, negative when it
// holds Kredit Pelanggan (ADR 0016).
type CustomerReceivable struct {
	CustomerID uuid.UUID
	Balance    decimal.Decimal
}

// ReceivableSubledger answers the receivable of every Customer with a balance on asOf, reading inside tx.
// finance cannot read the tables of the module that owns Customers (ADR 0012), so the composition root
// injects the answer; the Neraca asks it in its own snapshot, so the ledger and the subledger are of one
// moment. The sum of what it answers is the balance of AR_TRADE in the General Ledger.
type ReceivableSubledger func(ctx context.Context, tx pgx.Tx, asOf time.Time) ([]CustomerReceivable, error)

// ReceivableSubledgerMismatchError says the receivables of the Customers do not add up to the balance of
// AR_TRADE, so the Neraca would show a wrong figure; it is reported instead of one.
type ReceivableSubledgerMismatchError struct {
	AsOf time.Time
	// Ledger is the balance of AR_TRADE in the General Ledger, Debit positive.
	Ledger decimal.Decimal
	// Subledger is the sum of the receivables of the Customers.
	Subledger decimal.Decimal
	// Currency is the Base Currency of both amounts.
	Currency Currency
}

func (e *ReceivableSubledgerMismatchError) Error() string {
	return fmt.Sprintf("piutang per Pelanggan %s tidak sama dengan saldo Piutang Usaha %s per %s",
		e.Subledger, e.Ledger, e.AsOf.Format(time.DateOnly))
}

// receivablesOn reads what Customers owe on a date, in the snapshot the Neraca is built in.
type receivablesOn func(asOf time.Time) ([]CustomerReceivable, error)

// receivableControl is how the Neraca reclassifies the Account mapped to AR_TRADE (ADR 0016): it is shown
// as what Customers owe, and what Customers hold as credit goes to a liability. There is none until
// an Account is mapped to AR_TRADE.
type receivableControl struct {
	account AccountRef
	// row is the row of the Neraca the Account sits in: its Report Line, or the unmapped Assets.
	row         string
	receivables receivablesOn
	currency    Currency
}

// reclassify turns the ledger balance of the control Account on asOf into what Customers owe and what they
// hold as credit, after checking that the receivables of the Customers add up to the ledger.
func (c receivableControl) reclassify(asOf time.Time, ledger decimal.Decimal) (owed, credit decimal.Decimal, err error) {
	customers, err := c.receivables(asOf)
	if err != nil {
		return decimal.Zero, decimal.Zero, fmt.Errorf("read receivables of customers: %w", err)
	}
	for _, customer := range customers {
		if customer.Balance.IsNegative() {
			credit = credit.Add(customer.Balance.Neg())
		} else {
			owed = owed.Add(customer.Balance)
		}
	}
	if net := owed.Sub(credit); !net.Equal(ledger) {
		return decimal.Zero, decimal.Zero, &ReceivableSubledgerMismatchError{AsOf: asOf, Ledger: ledger, Subledger: net, Currency: c.currency}
	}
	return owed, credit, nil
}
