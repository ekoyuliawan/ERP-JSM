package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// cashTransferDocument is a Transfer Kas/Bank as a Source Document of the lifecycle. It names no
// control account: only the documents of the receivables and payables change those.
func cashTransferDocument(s *service) SourceDocument {
	q := s.q
	statusWrite := func(from, to DocumentStatus) func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
		return func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := store.ChangeCashTransferStatusParams{
				ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
			}
			if to == DocumentSubmitted {
				change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			}
			return q.WithTx(tx).ChangeCashTransferStatus(ctx, change)
		}
	}
	return SourceDocument{
		Type:           JournalSourceCashTransfer,
		Label:          "Transfer Kas/Bank",
		Sequence:       core.DocumentTypeCashTransfer,
		ScopedSequence: &cashTransferNumbering,
		ErrNotFound:    ErrCashTransferNotFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockCashTransfer(ctx, id)
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
		},
		Check:         s.checkCashTransfer,
		MarkSubmitted: statusWrite(DocumentDraft, DocumentSubmitted),
		MarkDraft:     statusWrite(DocumentSubmitted, DocumentDraft),
		MarkPosted: func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error) {
			return q.WithTx(tx).PostCashTransfer(ctx, store.PostCashTransferParams{
				ID: w.ID, Version: w.Version, Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By,
			})
		},
		MarkVoided: func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error) {
			return q.WithTx(tx).VoidCashTransfer(ctx, store.VoidCashTransferParams{
				Now: w.At, By: w.By, VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID, ID: w.ID, Version: w.Version,
			})
		},
		Delete: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).DeleteCashTransfer(ctx, store.DeleteCashTransferParams{ID: w.ID, Version: w.Version})
		},
		CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountPendingCashTransfers(ctx, store.CountPendingCashTransfersParams{FromDate: from, ToDate: to})
		},
		CheckVoid: s.checkCashTransferVoid,
	}
}

// checkCashTransfer is the check of a Transfer at stage: what the document itself must satisfy,
// and its journal, which debits the destination, debits the fee's Account and credits the source.
// Submit and post check the same rules, since the Cash Accounts and the Accounts may change while
// the document waits; only posting also holds the balance of the source to its rule.
func (s *service) checkCashTransfer(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
	q := s.q.WithTx(tx)
	header, err := q.GetCashTransfer(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read cash transfer: %w", err)
	}
	// Both accounts at once, in id order, FOR UPDATE when posting: a transfer one way and another
	// the other way round then never wait on each other.
	forUpdate := stage == CheckPost
	cashAccounts, err := s.lockCashAccountRefs(ctx, tx, []uuid.UUID{header.SourceCashAccountID, header.DestinationCashAccountID}, forUpdate)
	if err != nil {
		return DocumentCheck{}, err
	}
	source, destination := cashAccounts[header.SourceCashAccountID], cashAccounts[header.DestinationCashAccountID]
	if source.ID == uuid.Nil || destination.ID == uuid.Nil {
		return DocumentCheck{}, fmt.Errorf("cash transfer %s: %w", id, ErrCashAccountNotFound)
	}

	var violations []PostingViolation
	for _, side := range []struct {
		field string
		ref   CashAccountRef
	}{{"source_cash_account_id", source}, {"destination_cash_account_id", destination}} {
		if !side.ref.IsActive {
			violations = append(violations, PostingViolation{Field: side.field, Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", side.ref.Code)})
		}
	}

	var feeAmount *decimal.Decimal
	request := JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
		Lines: make([]JournalRequestLine, 0, 3),
	}
	bearer := CashTransferFeeBearer(textOf(header.FeeBearer))
	if header.FeeAmount.Valid {
		feeAmount = &header.FeeAmount.Decimal
	}
	outflow, inflow := cashTransferFlows(header.Amount, feeAmount, bearer)
	request.Lines = append(request.Lines, JournalRequestLine{
		AccountID: destination.Account.ID, Side: JournalSideDebit, AmountTx: inflow,
		Fields: JournalLineFields{Account: "destination_cash_account_id"},
	})
	if header.FeeAccountID != nil && feeAmount != nil {
		feeViolations, err := s.cashTransferFeeViolations(ctx, tx, *header.FeeAccountID)
		if err != nil {
			return DocumentCheck{}, err
		}
		violations = append(violations, feeViolations...)
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: *header.FeeAccountID, Side: JournalSideDebit, AmountTx: *feeAmount, CostCenterID: header.FeeCostCenterID,
			Memo: "Biaya transfer", Fields: JournalLineFields{Account: "fee_account_id", CostCenter: "fee_cost_center_id"},
		})
	}
	request.Lines = append(request.Lines, JournalRequestLine{
		AccountID: source.Account.ID, Side: JournalSideCredit, AmountTx: outflow,
		Fields: JournalLineFields{Account: "source_cash_account_id"},
	})

	if forUpdate {
		overdrawn, err := s.cashBalanceViolations(ctx, tx, source, cashBalanceEffect{Date: header.DocumentDate, Change: outflow.Neg()})
		if err != nil {
			return DocumentCheck{}, err
		}
		violations = append(violations, onField("source_cash_account_id", overdrawn)...)
	}

	check := DocumentCheck{
		Journal: request, Violations: violations,
		Describe: func(number string) string {
			return fmt.Sprintf("Transfer Kas/Bank %s dari %s ke %s", number, source.Code, destination.Code)
		},
	}
	if stage == CheckPost {
		check.Scope = core.DocumentScope{ID: source.ID, Code: source.Code}
	}
	return check, nil
}

// cashTransferFeeViolations is what the fee's Account must be: an expense that no Cash Account
// owns, since a fee that moves money between Cash Accounts is no fee.
func (s *service) cashTransferFeeViolations(ctx context.Context, tx pgx.Tx, accountID uuid.UUID) ([]PostingViolation, error) {
	rows, err := s.q.WithTx(tx).ListPostingAccountRefs(ctx, []uuid.UUID{accountID})
	if err != nil {
		return nil, fmt.Errorf("read the fee account: %w", err)
	}
	owners, err := s.cashAccountOwners(ctx, tx, []uuid.UUID{accountID})
	if err != nil {
		return nil, err
	}
	var violations []PostingViolation
	for _, row := range rows {
		if owner, owned := owners[row.ID]; owned {
			violations = append(violations, PostingViolation{
				Field: "fee_account_id", Message: fmt.Sprintf("Akun %s milik Rekening Kas/Bank %s, bukan Akun biaya", row.Code, owner),
			})
		} else if AccountType(row.AccountType) != AccountTypeExpense {
			violations = append(violations, PostingViolation{
				Field: "fee_account_id", Message: fmt.Sprintf("Akun %s bukan Akun Beban", row.Code),
			})
		}
	}
	return violations, nil
}

// checkCashTransferVoid is what voiding a Transfer needs besides its reversal: the reversal takes
// what the destination received out of it again on the void date, so the destination may not go
// below zero from there on. The void already holds both Cash Accounts FOR UPDATE
// (LockCashAccountsOfEntry); locking them here again waits for nothing and only reads their flags.
func (s *service) checkCashTransferVoid(ctx context.Context, tx pgx.Tx, id uuid.UUID, void DocumentVoid) (VoidCheck, error) {
	header, err := s.q.WithTx(tx).GetCashTransfer(ctx, id)
	if err != nil {
		return VoidCheck{}, fmt.Errorf("read cash transfer: %w", err)
	}
	cashAccounts, err := s.lockCashAccountRefs(ctx, tx, []uuid.UUID{header.SourceCashAccountID, header.DestinationCashAccountID}, true)
	if err != nil {
		return VoidCheck{}, err
	}
	destination, ok := cashAccounts[header.DestinationCashAccountID]
	if !ok {
		return VoidCheck{}, fmt.Errorf("cash transfer %s: %w", id, ErrCashAccountNotFound)
	}
	var feeAmount *decimal.Decimal
	if header.FeeAmount.Valid {
		feeAmount = &header.FeeAmount.Decimal
	}
	_, inflow := cashTransferFlows(header.Amount, feeAmount, CashTransferFeeBearer(textOf(header.FeeBearer)))
	violations, err := s.cashBalanceViolations(ctx, tx, destination, cashBalanceEffect{Date: void.Date, Change: inflow.Neg()})
	if err != nil {
		return VoidCheck{}, err
	}
	return VoidCheck{Violations: onField("destination_cash_account_id", violations)}, nil
}

// onField names field as what each of violations is about, in place of the Cash Account field of a
// document with a single one.
func onField(field string, violations []PostingViolation) []PostingViolation {
	for i := range violations {
		violations[i].Field = field
	}
	return violations
}
