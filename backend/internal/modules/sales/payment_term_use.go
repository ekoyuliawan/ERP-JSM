package sales

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// PaymentTermReferenced is what finance asks of sales before it changes the numbers of a Payment
// Term: whether a Customer or a submitted Sales Invoice holds it.
func PaymentTermReferenced(pool *pgxpool.Pool) finance.PaymentTermReferenced {
	q := store.New(pool)
	return func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (bool, error) {
		used, err := q.WithTx(tx).PaymentTermReferenced(ctx, id)
		if err != nil {
			return false, fmt.Errorf("check the customers and invoices of the payment term: %w", err)
		}
		return used, nil
	}
}
