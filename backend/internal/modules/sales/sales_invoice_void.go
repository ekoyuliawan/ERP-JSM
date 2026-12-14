package sales

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// SalesInvoiceVoid is why and on which date a POSTED invoice is voided.
type SalesInvoiceVoid struct {
	Date   time.Time
	Reason string
}

func (s *service) VoidSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void SalesInvoiceVoid) (SalesInvoice, error) {
	err := s.changeInvoice(ctx, id, version, SalesInvoiceStatusPosted, func(tx pgx.Tx, q *store.Queries, current int32) error {
		header, err := q.GetSalesInvoice(ctx, id)
		if err != nil {
			return fmt.Errorf("read sales invoice: %w", err)
		}
		if header.JournalEntryID == nil {
			return fmt.Errorf("posted sales invoice %s has no journal entry", id)
		}
		// The reversal mirrors lines that were valid when posted, so no Customer, Item, Account
		// or Cost Center is checked again; only the void date's period and the reason are.
		reversalID, err := s.finance.ReverseJournal(ctx, tx, finance.ReverseJournalRequest{
			JournalEntryID: *header.JournalEntryID, Date: void.Date, Reason: void.Reason, By: by,
		})
		if err != nil {
			return err
		}
		rows, err := q.VoidSalesInvoice(ctx, store.VoidSalesInvoiceParams{
			VoidDate: void.Date, VoidReason: strings.TrimSpace(void.Reason), ReversalJournalEntryID: reversalID,
			Now: s.now(), By: by, ID: id, Version: current,
		})
		return changedOne(rows, err, "void sales invoice")
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.SalesInvoice(ctx, id)
}
