package sales

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// ReceivableSubledger is the receivable of every Customer that owes or holds credit on a date, for finance to
// reconcile with AR_TRADE and to split in the Neraca (ADR 0016); the composition root hands it to
// finance.New (ADR 0012). It is read inside the transaction finance gives it, with the definition Umur
// Piutang has of what a Customer owes: what its open invoices still owed, less its Kredit Pelanggan.
func ReceivableSubledger(pool *pgxpool.Pool) finance.ReceivableSubledger {
	q := store.New(pool)
	return func(ctx context.Context, tx pgx.Tx, asOf time.Time) ([]finance.CustomerReceivable, error) {
		inTx := q.WithTx(tx)
		invoices, err := inTx.ListAgingInvoices(ctx, asOf)
		if err != nil {
			return nil, fmt.Errorf("list the invoices owed: %w", err)
		}
		credits, err := inTx.ListAgingCredits(ctx, asOf)
		if err != nil {
			return nil, fmt.Errorf("list the customer credit: %w", err)
		}
		customers := agingOf(finance.Currency{}, asOf, invoices, credits).Customers
		receivables := make([]finance.CustomerReceivable, 0, len(customers))
		for _, c := range customers {
			receivables = append(receivables, finance.CustomerReceivable{CustomerID: c.Customer.ID, Balance: c.Balance})
		}
		return receivables, nil
	}
}
