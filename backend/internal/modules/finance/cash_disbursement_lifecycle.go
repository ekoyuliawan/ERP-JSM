package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// cashDisbursementDocument is the Cash Disbursement as a Source Document of the lifecycle. It
// names no control account: only the documents of the receivables and payables change those.
func cashDisbursementDocument(s *service) SourceDocument {
	q := s.q
	statusWrite := func(from, to DocumentStatus) func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		return func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := store.ChangeCashDisbursementStatusParams{
				ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
			}
			if to == DocumentSubmitted {
				change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			}
			return q.WithTx(tx).ChangeCashDisbursementStatus(ctx, change)
		}
	}
	return SourceDocument{
		Type:           JournalSourceCashDisbursement,
		Label:          "Kas Keluar",
		Sequence:       core.DocumentTypeCashDisbursement,
		ScopedSequence: &cashDisbursementSequence,
		ErrNotFound:    ErrCashDisbursementNotFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockCashDisbursement(ctx, id)
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
		},
		Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
			return s.checkCashDisbursement(ctx, tx, id, stage)
		},
		MarkSubmitted: statusWrite(DocumentDraft, DocumentSubmitted),
		MarkDraft:     statusWrite(DocumentSubmitted, DocumentDraft),
		MarkPosted: func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error) {
			return q.WithTx(tx).PostCashDisbursement(ctx, store.PostCashDisbursementParams{
				ID: w.ID, Version: w.Version, Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By,
			})
		},
		MarkVoided: func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error) {
			return q.WithTx(tx).VoidCashDisbursement(ctx, store.VoidCashDisbursementParams{
				Now: w.At, By: w.By, VoidDate: w.VoidDate, VoidReason: w.Reason,
				ReversalJournalEntryID: w.ReversalID, ID: w.ID, Version: w.Version,
			})
		},
		Delete: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).DeleteCashDisbursement(ctx, store.DeleteCashDisbursementParams{ID: w.ID, Version: w.Version})
		},
		CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountPendingCashDisbursements(ctx, store.CountPendingCashDisbursementsParams{FromDate: from, ToDate: to})
		},
	}
}

// checkCashDisbursement is the check of a Cash Disbursement at stage: what the document itself
// must satisfy, and its journal, which takes what the lines say and credits the Cash Account's
// Account with their net total. The rules themselves are checkCashMovement's, shared with a Cash
// Receipt, which instead debits its Cash Account.
func (s *service) checkCashDisbursement(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
	q := s.q.WithTx(tx)
	header, err := q.GetCashDisbursement(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read cash disbursement: %w", err)
	}
	rows, err := q.ListCashDisbursementLines(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read cash disbursement lines: %w", err)
	}
	lines := make([]cashMovementCheckLine, len(rows))
	for i, row := range rows {
		lines[i] = cashMovementCheckLine{
			accountID: row.AccountID, accountCode: row.AccountCode, side: JournalSide(row.Side),
			amount: row.Amount, costCenterID: row.CostCenterID, description: row.Description,
		}
	}
	return s.checkCashMovement(ctx, tx, stage, "cash disbursement", cashDisbursementDefaultSide, JournalSideCredit, cashMovementCheck{
		id: id, cashAccountID: header.CashAccountID, documentDate: header.DocumentDate, currencyCode: header.CurrencyCode,
		exchangeRate: header.ExchangeRate, netTotal: header.NetTotal, lines: lines,
		describe: func(number string) string { return cashDisbursementDescription(number, textOf(header.Payee)) },
	})
}

func cashDisbursementDescription(number, payee string) string {
	if payee == "" {
		return "Kas Keluar " + number
	}
	return fmt.Sprintf("Kas Keluar %s kepada %s", number, payee)
}
