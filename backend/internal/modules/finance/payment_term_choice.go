package finance

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// The modules that name a Payment Term in their records, such as a Customer or a Vendor, choose
// and show it the same way.

// RequireActivePaymentTerm fails with a validation error on payment_term_id unless the term
// exists and is active, and keeps it so until tx ends.
func RequireActivePaymentTerm(ctx context.Context, terms Service, tx pgx.Tx, id uuid.UUID) error {
	refs, err := terms.LockPaymentTermRefs(ctx, tx, []uuid.UUID{id})
	if err != nil {
		return fmt.Errorf("lock payment term: %w", err)
	}
	term, found := refs[id]
	switch {
	case !found:
		return &core.ValidationError{Fields: []core.FieldError{{Field: "payment_term_id", Message: "harus Termin pembayaran yang terdaftar"}}}
	case !term.IsActive:
		return &core.ValidationError{Fields: []core.FieldError{{Field: "payment_term_id", Message: "harus Termin pembayaran yang aktif"}}}
	}
	return nil
}

// HeldPaymentTerms resolves the Payment Term of each of ids, which records hold, in one call; an
// id finance does not hold is an error.
func HeldPaymentTerms(ctx context.Context, terms Service, ids []uuid.UUID) (map[uuid.UUID]PaymentTermRef, error) {
	refs, err := terms.PaymentTermRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve payment terms: %w", err)
	}
	for _, id := range ids {
		if _, ok := refs[id]; !ok {
			return nil, fmt.Errorf("payment term %s of a record is not one finance holds", id)
		}
	}
	return refs, nil
}

// AnyPaymentTermReferenced is the check of several modules as the one finance asks: whether any
// of them holds the term.
func AnyPaymentTermReferenced(checks ...PaymentTermReferenced) PaymentTermReferenced {
	return func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (bool, error) {
		for _, referenced := range checks {
			used, err := referenced(ctx, tx, id)
			if err != nil || used {
				return used, err
			}
		}
		return false, nil
	}
}
