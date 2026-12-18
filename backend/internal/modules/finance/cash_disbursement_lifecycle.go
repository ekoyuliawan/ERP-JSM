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
// Account with their net total. Submit and post check the same rules, since the Cash Account and
// the Accounts may change while the document waits.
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
	cashAccounts, err := s.LockCashAccountRefs(ctx, tx, []uuid.UUID{header.CashAccountID})
	if err != nil {
		return DocumentCheck{}, err
	}
	cashAccount, ok := cashAccounts[header.CashAccountID]
	if !ok {
		return DocumentCheck{}, fmt.Errorf("cash disbursement %s: %w", id, ErrCashAccountNotFound)
	}

	var violations []PostingViolation
	if !cashAccount.IsActive {
		violations = append(violations, PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cashAccount.Code)})
	}
	owners, err := s.cashAccountOwners(ctx, tx, rows)
	if err != nil {
		return DocumentCheck{}, err
	}
	lines := make([]CashDisbursementDraftLine, 0, len(rows))
	request := JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
		Lines: make([]JournalRequestLine, 0, len(rows)+1),
	}
	for i, row := range rows {
		lines = append(lines, CashDisbursementDraftLine{Side: JournalSide(row.Side), Amount: row.Amount})
		if owner, owned := owners[row.AccountID]; owned {
			violations = append(violations, PostingViolation{
				Field:   lineField(i, "account_id"),
				Message: fmt.Sprintf("Akun %s milik Rekening Kas/Bank %s; pindahkan dana antarrekening lewat Transfer Kas/Bank", row.AccountCode, owner),
			})
		}
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: row.AccountID, Side: JournalSide(row.Side), AmountTx: row.Amount,
			CostCenterID: row.CostCenterID, Memo: textOf(row.Description),
		})
	}
	net := netCashTotal(cashDisbursementDefaultSide, lines)
	if !net.Equal(header.NetTotal) {
		return DocumentCheck{}, fmt.Errorf("cash disbursement %s: its lines sum to %s, but it holds a net total of %s", id, net, header.NetTotal)
	}
	incomplete := !net.IsPositive()
	if incomplete {
		violations = append(violations, PostingViolation{Field: "net_total", Message: "Total bersih harus lebih dari 0"})
	} else {
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: cashAccount.Account.ID, Side: JournalSideCredit, AmountTx: net,
			Fields: JournalLineFields{Account: "cash_account_id"},
		})
	}

	check := DocumentCheck{
		Journal: request, Violations: violations, JournalIncomplete: incomplete,
		Describe: func(number string) string { return cashDisbursementDescription(number, textOf(header.Payee)) },
	}
	if stage == CheckPost {
		check.Scope = core.DocumentScope{ID: cashAccount.ID, Code: cashAccount.Code}
	}
	return check, nil
}

// cashAccountOwners is the code of the Cash Account that owns each of the Accounts the lines
// name, for the Accounts that have one.
func (s *service) cashAccountOwners(ctx context.Context, tx pgx.Tx, rows []store.ListCashDisbursementLinesRow) (map[uuid.UUID]string, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.AccountID)
	}
	owned, err := s.q.WithTx(tx).CashAccountsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("find the cash accounts of the lines' accounts: %w", err)
	}
	owners := make(map[uuid.UUID]string, len(owned))
	for _, o := range owned {
		owners[o.AccountID] = o.Code
	}
	return owners, nil
}

func cashDisbursementDescription(number, payee string) string {
	if payee == "" {
		return "Kas Keluar " + number
	}
	return fmt.Sprintf("Kas Keluar %s kepada %s", number, payee)
}

func lineField(i int, field string) string {
	return fmt.Sprintf("lines.%d.%s", i, field)
}
