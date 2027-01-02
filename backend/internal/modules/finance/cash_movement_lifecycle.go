package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// cashMovementDocument is a Kas Keluar or Kas Masuk, by kind, as a Source Document of the
// lifecycle. It names no control account: only the documents of the receivables and payables
// change those.
func cashMovementDocument(s *service, kind cashMovementKind) SourceDocument {
	q, k := s.q, string(kind.source)
	// statusChange is the status write that moves the document from one status to another.
	statusChange := func(from, to DocumentStatus, w DocumentWrite) store.ChangeCashMovementStatusParams {
		return store.ChangeCashMovementStatusParams{
			Kind: k, ID: w.ID, Version: w.Version, FromStatus: string(from), ToStatus: string(to), Now: w.At, By: w.By,
		}
	}
	return SourceDocument{
		Type:           kind.source,
		Label:          kind.label,
		Sequence:       kind.sequence,
		ScopedSequence: &kind.numbering,
		ErrNotFound:    kind.notFound,
		Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LockedDocument, error) {
			row, err := q.WithTx(tx).LockCashMovement(ctx, store.LockCashMovementParams{Kind: k, ID: id})
			return LockedDocument{Status: DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID, Approved: row.ApprovedAt != nil}, err
		},
		Check: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
			return s.checkCashMovement(ctx, tx, kind, id, stage)
		},
		MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			change := statusChange(DocumentDraft, DocumentSubmitted, w)
			change.SubmittedAt, change.SubmittedByUserID = &w.At, &w.By
			return q.WithTx(tx).ChangeCashMovementStatus(ctx, change)
		},
		MarkDraft: func(ctx context.Context, tx pgx.Tx, w ReturnedWrite) (int64, error) {
			change := statusChange(DocumentSubmitted, DocumentDraft, w.DocumentWrite)
			change.ReturnedAt, change.ReturnedByUserID, change.ReturnReason = &w.At, &w.By, w.Reason
			return q.WithTx(tx).ChangeCashMovementStatus(ctx, change)
		},
		MarkApproved: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).ApproveCashMovement(ctx, store.ApproveCashMovementParams{Kind: k, Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
		},
		MarkPosted: func(ctx context.Context, tx pgx.Tx, w PostedWrite) (int64, error) {
			return q.WithTx(tx).PostCashMovement(ctx, store.PostCashMovementParams{
				Kind: k, ID: w.ID, Version: w.Version, Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By,
			})
		},
		MarkVoided: func(ctx context.Context, tx pgx.Tx, w VoidedWrite) (int64, error) {
			return q.WithTx(tx).VoidCashMovement(ctx, store.VoidCashMovementParams{
				Kind: k, Now: w.At, By: w.By, VoidDate: w.VoidDate, VoidReason: w.Reason,
				ReversalJournalEntryID: w.ReversalID, ID: w.ID, Version: w.Version,
			})
		},
		Delete: func(ctx context.Context, tx pgx.Tx, w DocumentWrite) (int64, error) {
			return q.WithTx(tx).DeleteCashMovement(ctx, store.DeleteCashMovementParams{Kind: k, ID: w.ID, Version: w.Version})
		},
		CountDated: func(ctx context.Context, tx pgx.Tx, status DocumentStatus, from, to time.Time) (int64, error) {
			return q.WithTx(tx).CountCashMovementsDated(ctx, store.CountCashMovementsDatedParams{Status: string(status), Kind: k, FromDate: from, ToDate: to})
		},
		CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void DocumentVoid) (VoidCheck, error) {
			return s.checkCashMovementVoid(ctx, tx, kind, id, void)
		},
	}
}

// checkCashMovement is the check of a Kas Keluar or Kas Masuk at stage: what the document itself
// must satisfy, and its journal, which takes what the lines say and posts their net total to the
// Cash Account's Account on the kind's cashAccountSide. Submit and post check the same rules,
// since the Cash Account and the Accounts may change while the document waits.
func (s *service) checkCashMovement(ctx context.Context, tx pgx.Tx, kind cashMovementKind, id uuid.UUID, stage CheckStage) (DocumentCheck, error) {
	q := s.q.WithTx(tx)
	header, err := q.GetCashMovement(ctx, store.GetCashMovementParams{Kind: string(kind.source), ID: id})
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read %s: %w", kind.name, err)
	}
	lines, err := q.ListCashMovementLines(ctx, id)
	if err != nil {
		return DocumentCheck{}, fmt.Errorf("read %s lines: %w", kind.name, err)
	}
	// Posting a document that takes money out checks the balance, which only holds while no other
	// document touches it: the Cash Account is locked FOR UPDATE at once.
	forUpdate := stage == CheckPost && kind.takesMoneyOutOnPost()
	cashAccount, err := s.lockCashAccountOf(ctx, tx, kind, id, header.CashAccountID, forUpdate)
	if err != nil {
		return DocumentCheck{}, err
	}

	var violations []PostingViolation
	if !cashAccount.IsActive {
		violations = append(violations, PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cashAccount.Code)})
	}
	ids := make([]uuid.UUID, 0, len(lines))
	for _, l := range lines {
		if l.AccountID != nil {
			ids = append(ids, *l.AccountID)
		}
	}
	holdings, err := s.LockAccountHoldings(ctx, tx, ids)
	if err != nil {
		return DocumentCheck{}, err
	}
	sides := make([]sideAmount, 0, len(lines))
	request := JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
		Lines: make([]JournalRequestLine, 0, len(lines)+1),
	}
	missing := false
	for i, l := range lines {
		side := JournalSide(l.Side)
		if l.AccountID == nil {
			violations = append(violations, PostingViolation{Field: LineField(i, "account_id"), Message: "Pilih Akun"})
		}
		if !l.Amount.Valid {
			violations = append(violations, PostingViolation{Field: LineField(i, "amount"), Message: "Nominal wajib diisi"})
		}
		if l.AccountID == nil || !l.Amount.Valid {
			missing = true
			continue
		}
		sides = append(sides, sideAmount{Side: side, Amount: l.Amount.Decimal})
		switch held := holdings[*l.AccountID]; {
		case held.CashAccountCode != "":
			violations = append(violations, PostingViolation{
				Field:   LineField(i, "account_id"),
				Message: fmt.Sprintf("Akun %s milik Rekening Kas/Bank %s; pindahkan dana antarrekening lewat Transfer Kas/Bank", l.AccountCode, held.CashAccountCode),
			})
		case held.MappedTo(AccountMappingSalesDeposit):
			violations = append(violations, PostingViolation{
				Field:   LineField(i, "account_id"),
				Message: fmt.Sprintf("Akun %s dipetakan ke Uang Muka Penjualan; uang muka ditagih lewat Uang Muka Pelanggan dan diterima lewat Penerimaan Pelanggan", l.AccountCode),
			})
		}
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: *l.AccountID, Side: side, AmountTx: l.Amount.Decimal, CostCenterID: l.CostCenterID, Memo: db.TextOf(l.Description),
			Fields: JournalLineFields{Account: LineField(i, "account_id"), CostCenter: LineField(i, "cost_center_id")},
		})
	}
	net := netCashTotal(kind.defaultSide, sides)
	if !net.Equal(header.NetTotal) {
		return DocumentCheck{}, fmt.Errorf("%s %s: its lines sum to %s, but it holds a net total of %s", kind.name, id, net, header.NetTotal)
	}
	incomplete := missing || !net.IsPositive()
	switch {
	// What the total would be refused for follows from what the lines still lack, already named.
	case missing:
	case incomplete:
		violations = append(violations, PostingViolation{Field: "net_total", Message: "Total bersih harus lebih dari 0"})
	default:
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: cashAccount.Account.ID, Side: kind.cashAccountSide(), AmountTx: net,
			Fields: JournalLineFields{Account: "cash_account_id"},
		})
	}

	if forUpdate && !incomplete {
		overdrawn, err := s.cashBalanceViolations(ctx, tx, cashAccount, cashBalanceEffect{Date: header.DocumentDate, Change: net.Neg()})
		if err != nil {
			return DocumentCheck{}, err
		}
		violations = append(violations, overdrawn...)
	}

	counterparty := db.TextOf(header.Counterparty)
	check := DocumentCheck{
		Journal: request, Violations: violations, JournalIncomplete: incomplete,
		Describe: func(number string) string { return kind.description(number, counterparty) },
	}
	if stage == CheckPost {
		check.Scope = core.DocumentScope{ID: cashAccount.ID, Code: cashAccount.Code}
	}
	return check, nil
}

// checkCashMovementVoid is what voiding a Kas Keluar or Kas Masuk needs besides its reversal: a
// document that took money in may not be voided into a negative balance, since the reversal takes
// that money out again on the void date. A voided Kas Keluar only gives money back. The void
// already holds the Cash Account FOR UPDATE (LockCashAccountsOfEntry); locking it here again waits
// for nothing and only reads its flags.
func (s *service) checkCashMovementVoid(ctx context.Context, tx pgx.Tx, kind cashMovementKind, id uuid.UUID, void DocumentVoid) (VoidCheck, error) {
	if kind.takesMoneyOutOnPost() {
		return VoidCheck{}, nil
	}
	header, err := s.q.WithTx(tx).GetCashMovement(ctx, store.GetCashMovementParams{Kind: string(kind.source), ID: id})
	if err != nil {
		return VoidCheck{}, fmt.Errorf("read %s: %w", kind.name, err)
	}
	cashAccount, err := s.lockCashAccountOf(ctx, tx, kind, id, header.CashAccountID, true)
	if err != nil {
		return VoidCheck{}, err
	}
	violations, err := s.cashBalanceViolations(ctx, tx, cashAccount, cashBalanceEffect{Date: void.Date, Change: header.NetTotal.Neg()})
	if err != nil {
		return VoidCheck{}, err
	}
	return VoidCheck{Violations: violations}, nil
}

// lockCashAccountOf locks the Cash Account cashAccountID of the document id until tx ends, FOR
// UPDATE or else FOR SHARE, and answers it.
func (s *service) lockCashAccountOf(ctx context.Context, tx pgx.Tx, kind cashMovementKind, id, cashAccountID uuid.UUID, forUpdate bool) (CashAccountRef, error) {
	cashAccounts, err := s.lockCashAccountRefs(ctx, tx, []uuid.UUID{cashAccountID}, forUpdate)
	if err != nil {
		return CashAccountRef{}, err
	}
	cashAccount, ok := cashAccounts[cashAccountID]
	if !ok {
		return CashAccountRef{}, fmt.Errorf("%s %s: %w", kind.name, id, ErrCashAccountNotFound)
	}
	return cashAccount, nil
}
