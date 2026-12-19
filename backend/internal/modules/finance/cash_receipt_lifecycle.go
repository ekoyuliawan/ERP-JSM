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

// cashReceiptDocument is the Cash Receipt as a Source Document of the lifecycle. It names no
// control account: only the documents of the receivables and payables change those.
func cashReceiptDocument(s *service) SourceDocument {
	q := s.q
	statusWrite := func(from, to DocumentStatus) func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		return func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := store.ChangeCashReceiptStatusParams{
				ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
			}
			if to == DocumentSubmitted {
				change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			}
			return q.WithTx(tx).ChangeCashReceiptStatus(ctx, change)
		}
	}
	return SourceDocument{
		Type:           JournalSourceCashReceipt,
		Label:          "Kas Masuk",
		Sequence:       core.DocumentTypeCashReceipt,
		ScopedSequence: &cashReceiptSequence,
		ErrNotFound:    ErrCashReceiptNotFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockCashReceipt(ctx, id)
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
		},
		Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
			return s.checkCashReceipt(ctx, tx, id, stage)
		},
		MarkSubmitted: statusWrite(DocumentDraft, DocumentSubmitted),
		MarkDraft:     statusWrite(DocumentSubmitted, DocumentDraft),
		MarkPosted: func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error) {
			return q.WithTx(tx).PostCashReceipt(ctx, store.PostCashReceiptParams{
				ID: w.ID, Version: w.Version, Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By,
			})
		},
		MarkVoided: func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error) {
			return q.WithTx(tx).VoidCashReceipt(ctx, store.VoidCashReceiptParams{
				Now: w.At, By: w.By, VoidDate: w.VoidDate, VoidReason: w.Reason,
				ReversalJournalEntryID: w.ReversalID, ID: w.ID, Version: w.Version,
			})
		},
		Delete: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).DeleteCashReceipt(ctx, store.DeleteCashReceiptParams{ID: w.ID, Version: w.Version})
		},
		CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountPendingCashReceipts(ctx, store.CountPendingCashReceiptsParams{FromDate: from, ToDate: to})
		},
	}
}

// checkCashReceipt is the check of a Cash Receipt at stage: what the document itself must
// satisfy, and its journal, which takes what the lines say and debits the Cash Account's
// Account with their net total. The rules themselves are checkCashMovement's, shared with a Cash
// Disbursement, which instead credits its Cash Account.
func (s *service) checkCashReceipt(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
	q := s.q.WithTx(tx)
	header, err := q.GetCashReceipt(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read cash receipt: %w", err)
	}
	rows, err := q.ListCashReceiptLines(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read cash receipt lines: %w", err)
	}
	lines := make([]cashMovementCheckLine, len(rows))
	for i, row := range rows {
		lines[i] = cashMovementCheckLine{
			accountID: row.AccountID, accountCode: row.AccountCode, side: JournalSide(row.Side),
			amount: row.Amount, costCenterID: row.CostCenterID, description: row.Description,
		}
	}
	return s.checkCashMovement(ctx, tx, stage, "cash receipt", cashReceiptDefaultSide, JournalSideDebit, cashMovementCheck{
		id: id, cashAccountID: header.CashAccountID, documentDate: header.DocumentDate, currencyCode: header.CurrencyCode,
		exchangeRate: header.ExchangeRate, netTotal: header.NetTotal, lines: lines,
		describe: func(number string) string { return cashReceiptDescription(number, textOf(header.Payer)) },
	})
}

func cashReceiptDescription(number, payer string) string {
	if payer == "" {
		return "Kas Masuk " + number
	}
	return fmt.Sprintf("Kas Masuk %s dari %s", number, payer)
}
