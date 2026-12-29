package sales

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// JournalSourceCustomerRefund is the kind a Customer Refund registers with the finance lifecycle, and
// the source of every Journal Entry it posts.
const JournalSourceCustomerRefund finance.JournalSourceType = "CUSTOMER_REFUND"

// customerRefundNumbering counts a Cash Account's refunds from 1 again every month: the voucher of a
// bank, as Penerimaan Pelanggan is numbered.
var customerRefundNumbering = core.SequenceTemplate{Format: "PDP/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

func refundRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceCustomerRefund, ID: id, Version: version}
}

// refundAfter is the document id read again once the action that answered err committed, or err.
func (s *service) refundAfter(ctx context.Context, id uuid.UUID, err error) (CustomerRefund, error) {
	if err != nil {
		return CustomerRefund{}, err
	}
	return s.CustomerRefund(ctx, id)
}

func (s *service) SubmitCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerRefund, error) {
	return s.refundAfter(ctx, id, s.finance.SubmitDocument(ctx, by, refundRef(id, version)))
}

func (s *service) PostCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerRefund, error) {
	return s.refundAfter(ctx, id, s.finance.PostDocument(ctx, by, refundRef(id, version)))
}

func (s *service) VoidCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (CustomerRefund, error) {
	return s.refundAfter(ctx, id, s.finance.VoidDocument(ctx, by, refundRef(id, version), void))
}

func (s *service) ReturnCustomerRefundToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (CustomerRefund, error) {
	return s.refundAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, refundRef(id, version), reason))
}

func (s *service) DeleteCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, refundRef(id, version))
}

// CustomerRefundDocument is the Customer Refund as a Source Document of the finance lifecycle (ADR
// 0015). It posts to AR_TRADE, a control account only the documents of receivables may touch (ADR 0013).
func CustomerRefundDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := refundChecker{q: q, finance: ledger}
		// statusChange is the status write that moves the document from one status to another.
		statusChange := func(from, to finance.DocumentStatus, w finance.DocumentWrite) store.ChangeCustomerRefundStatusParams {
			return store.ChangeCustomerRefundStatusParams{
				ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
			}
		}
		return finance.SourceDocument{
			Type:            JournalSourceCustomerRefund,
			Label:           "Pengembalian Dana Pelanggan",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			CashFlowLine:    finance.CashFlowFromCustomers,
			Sequence:        core.DocumentTypeCustomerRefund,
			ScopedSequence:  &customerRefundNumbering,
			ErrNotFound:     ErrCustomerRefundNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockCustomerRefund(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: checker.check,
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				change := statusChange(finance.DocumentDraft, finance.DocumentSubmitted, w)
				change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
				return q.WithTx(tx).ChangeCustomerRefundStatus(ctx, change)
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				change := statusChange(finance.DocumentSubmitted, finance.DocumentDraft, w.DocumentWrite)
				change.ReturnedAt, change.ReturnedByUserID, change.ReturnReason = &w.At, &w.By, w.Reason
				return q.WithTx(tx).ChangeCustomerRefundStatus(ctx, change)
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostCustomerRefund(ctx, store.PostCustomerRefundParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidCustomerRefund(ctx, store.VoidCustomerRefundParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteCustomerRefund(ctx, store.DeleteCustomerRefundParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedCustomerRefunds(ctx, store.CountSubmittedCustomerRefundsParams{FromDate: from, ToDate: to})
			},
			CheckVoid: checker.checkVoid,
		}
	}
}

// refundChecker runs the Customer Refund's own checks for the lifecycle, with only what they need.
type refundChecker struct {
	q       *store.Queries
	finance finance.Service
}

// insufficientRefundViolation is why a refund of amount is more than the Customer has available on the
// refund's date, or false when it suffices.
func insufficientRefundViolation(amount, available decimal.Decimal, date time.Time) (finance.PostingViolation, bool) {
	if !amount.GreaterThan(available) {
		return finance.PostingViolation{}, false
	}
	return finance.PostingViolation{
		Code:    finance.PostingCustomerCreditInsufficient,
		Field:   "amount",
		Message: fmt.Sprintf("Pengembalian %s melebihi Kredit Pelanggan tersedia %s pada tanggal %s", amount, available, core.FormatDate(date)),
	}, true
}

// check builds the journal of the refund id and names every violation the Posting Engine cannot see: a
// Cash Account or Customer no longer active, more refunded than the Customer's credit available on its
// date, and at Posting a Cash Account that would go below zero. Submit and post check the same rules,
// since all of it may change while the document waits. The credit sources stay locked until tx ends,
// and at Posting so does the Cash Account, FOR UPDATE, as every document that takes money out holds it.
func (c refundChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetCustomerRefund(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read customer refund: %w", err)
	}
	// The credit sources are locked before the Cash Account: a Void takes the source's row first and
	// the Cash Account after it, so waiting for the account first could wait on a Void that waits on it.
	sources, err := lockedCreditSources(ctx, q, header.CustomerID, header.DocumentDate, header.Amount)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	lock := c.finance.LockCashAccountRefs
	if stage == finance.CheckPost {
		lock = c.finance.LockCashAccountRefsForUpdate
	}
	cashAccounts, err := lock(ctx, tx, []uuid.UUID{header.CashAccountID})
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	cash, ok := cashAccounts[header.CashAccountID]
	if !ok {
		return finance.DocumentCheck{}, fmt.Errorf("customer refund %s: %w", header.ID, finance.ErrCashAccountNotFound)
	}
	customerActive, err := lockCreditCustomer(ctx, q, header.CustomerID, stage == finance.CheckPost)
	if err != nil {
		return finance.DocumentCheck{}, err
	}

	var violations []finance.PostingViolation
	if !cash.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cash.Code)})
	}
	if !customerActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: fmt.Sprintf("Pelanggan %s nonaktif", header.CustomerCode)})
	}
	if violation, found := insufficientRefundViolation(header.Amount, totalAvailable(sources), header.DocumentDate); found {
		violations = append(violations, violation)
	} else {
		take, err := creditTake(ctx, q, header.CustomerID, header.CustomerCode, header.Amount)
		if err != nil {
			return finance.DocumentCheck{}, err
		}
		if violation, found := finance.BackdatedViolation("tanggal pengembalian", header.DocumentDate, []finance.PendingReduction{take}); found {
			violations = append(violations, violation)
		}
	}
	if stage == finance.CheckPost {
		overdrawn, err := c.finance.CashBalanceViolations(ctx, tx, cash, header.DocumentDate, header.Amount.Neg())
		if err != nil {
			return finance.DocumentCheck{}, err
		}
		violations = append(violations, overdrawn...)
	}

	customerCode := header.CustomerCode
	check := finance.DocumentCheck{
		Journal: finance.JournalRequest{
			Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
			Lines: []finance.JournalRequestLine{
				{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: header.Amount},
				{
					AccountID: cash.Account.ID, Side: finance.JournalSideCredit, AmountTx: header.Amount,
					Fields: finance.JournalLineFields{Account: "cash_account_id"},
				},
			},
		},
		Violations: violations,
		Describe:   func(number string) string { return "Pengembalian Dana Pelanggan " + number + " kepada " + customerCode },
	}
	if stage == finance.CheckPost {
		check.Scope = core.DocumentScope{ID: cash.ID, Code: cash.Code}
		draws := drawCredit(sources, header.Amount)
		check.AfterPost = func(ctx context.Context, tx pgx.Tx, _ finance.PostedDocument) error {
			return recordCreditUses(ctx, c.q.WithTx(tx), creditUser{refund: &id}, draws)
		}
	}
	return check, nil
}

// checkVoid is what voiding a Customer Refund needs besides its reversal, which puts the cash back and
// so never takes a Cash Account below zero: its Void effect gives back the credit it drew.
func (c refundChecker) checkVoid(_ context.Context, _ pgx.Tx, id uuid.UUID, _ finance.DocumentVoid) (finance.VoidCheck, error) {
	return finance.VoidCheck{AfterVoid: func(ctx context.Context, tx pgx.Tx, _ finance.VoidedDocument) error {
		if err := c.q.WithTx(tx).DeleteCreditUsesOfRefund(ctx, &id); err != nil {
			return fmt.Errorf("give back the credit drawn by %s: %w", id, err)
		}
		return nil
	}}, nil
}
