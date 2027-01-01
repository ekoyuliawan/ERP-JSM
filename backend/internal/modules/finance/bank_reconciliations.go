package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

var ErrBankReconciliationNotFound = core.NotFound("rekonsiliasi bank tidak ditemukan")

// BankReconciliationStatus is DRAFT while lines are still being matched and COMPLETED once the
// statement and the books agree.
type BankReconciliationStatus string

const (
	BankReconciliationDraft     BankReconciliationStatus = "DRAFT"
	BankReconciliationCompleted BankReconciliationStatus = "COMPLETED"
)

// maxStatementBalance is what NUMERIC(20,4) of statement_balance cannot hold: 16 integer digits.
var maxStatementBalance = decimal.New(1, 16)

// ReconciliationLine is one Journal Entry line of a Cash Account's Account, as a Bank
// Reconciliation shows it.
type ReconciliationLine struct {
	ID           uuid.UUID
	EntryDate    time.Time
	SourceType   string
	SourceNumber string
	Description  string
	Memo         string
	Side         JournalSide
	Amount       decimal.Decimal
	// IsTicked is whether the line is matched with the statement.
	IsTicked bool
}

// BankReconciliation is a Bank Reconciliation (GLOSSARY: Bank Reconciliation) with its lines and
// the figures that follow from them.
type BankReconciliation struct {
	ID               uuid.UUID
	CashAccount      CashAccountRef
	StatementDate    time.Time
	StatementBalance decimal.Decimal
	Status           BankReconciliationStatus
	// BookBalance is the Account's balance on the statement date, Debit positive.
	BookBalance decimal.Decimal
	// ReceiptsInTransit and PaymentsInTransit sum the unticked Debit and Credit lines.
	ReceiptsInTransit decimal.Decimal
	PaymentsInTransit decimal.Decimal
	// Difference is the statement balance less what the books say the statement should show:
	// zero when the reconciliation may be completed.
	Difference  decimal.Decimal
	Lines       []ReconciliationLine
	Version     int32
	CompletedBy *core.UserRef
	CompletedAt *time.Time
	ReopenedBy  *core.UserRef
	ReopenedAt  *time.Time
	UpdatedAt   time.Time
	UpdatedBy   core.UserRef
	Currency    Currency
}

// BankReconciliationSummary is a Bank Reconciliation as a list shows it.
type BankReconciliationSummary struct {
	ID               uuid.UUID
	CashAccount      CashAccountRef
	StatementDate    time.Time
	StatementBalance decimal.Decimal
	Status           BankReconciliationStatus
	CompletedBy      *core.UserRef
	CompletedAt      *time.Time
	Version          int32
}

type BankReconciliationFilter struct {
	// CashAccountID, when set, keeps only the reconciliations of that Cash Account.
	CashAccountID *uuid.UUID
}

// BankReconciliationPage lists reconciliations latest statement first; Total counts every match
// of the filter, not just this page.
type BankReconciliationPage struct {
	Items    []BankReconciliationSummary
	Total    int64
	Currency Currency
}

type NewBankReconciliation struct {
	CashAccountID    uuid.UUID
	StatementDate    time.Time
	StatementBalance decimal.Decimal
}

// BankReconciliationChange replaces the statement and the lines ticked on a Draft.
type BankReconciliationChange struct {
	StatementDate    time.Time
	StatementBalance decimal.Decimal
	TickedLineIDs    []uuid.UUID
	Version          int
}

func (s *service) BankReconciliations(ctx context.Context, filter BankReconciliationFilter, page core.Page) (BankReconciliationPage, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return BankReconciliationPage{}, err
	}
	var rows []store.ListBankReconciliationsRow
	var total int64
	err = db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListBankReconciliations(ctx, store.ListBankReconciliationsParams{
			CashAccountID: filter.CashAccountID,
			PageOffset:    page.Offset(),
			PageSize:      int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list bank reconciliations: %w", err)
		}
		if total, err = q.CountBankReconciliations(ctx, filter.CashAccountID); err != nil {
			return fmt.Errorf("count bank reconciliations: %w", err)
		}
		return nil
	})
	if err != nil {
		return BankReconciliationPage{}, fmt.Errorf("read bank reconciliation page: %w", err)
	}
	cashIDs := make([]uuid.UUID, 0, len(rows))
	userIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		cashIDs = append(cashIDs, row.CashAccountID)
		if row.CompletedByUserID != nil {
			userIDs = append(userIDs, *row.CompletedByUserID)
		}
	}
	cashAccounts, err := s.CashAccountRefs(ctx, cashIDs)
	if err != nil {
		return BankReconciliationPage{}, err
	}
	users, err := s.core.UserRefs(ctx, userIDs)
	if err != nil {
		return BankReconciliationPage{}, fmt.Errorf("resolve reconciliation completers: %w", err)
	}
	items := make([]BankReconciliationSummary, 0, len(rows))
	for _, row := range rows {
		items = append(items, BankReconciliationSummary{
			ID:               row.ID,
			CashAccount:      cashAccounts[row.CashAccountID],
			StatementDate:    row.StatementDate,
			StatementBalance: row.StatementBalance,
			Status:           BankReconciliationStatus(row.Status),
			CompletedBy:      userRefOf(users, row.CompletedByUserID),
			CompletedAt:      row.CompletedAt,
			Version:          row.Version,
		})
	}
	return BankReconciliationPage{Items: items, Total: total, Currency: currency}, nil
}

func (s *service) BankReconciliation(ctx context.Context, id uuid.UUID) (BankReconciliation, error) {
	return s.readBankReconciliation(ctx, id)
}

func (s *service) CreateBankReconciliation(ctx context.Context, by uuid.UUID, in NewBankReconciliation) (BankReconciliation, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return BankReconciliation{}, err
	}
	fields := statementViolations(in.StatementDate, in.StatementBalance, currency)
	if len(fields) > 0 {
		return BankReconciliation{}, &core.ValidationError{Fields: fields}
	}
	var id uuid.UUID
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.LockCashAccount(ctx, in.CashAccountID); errors.Is(err, pgx.ErrNoRows) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "cash_account_id", Message: "Rekening Kas/Bank tidak ditemukan"}}}
		} else if err != nil {
			return fmt.Errorf("lock cash account: %w", err)
		}
		hasDraft, err := q.HasReconciliationDraft(ctx, in.CashAccountID)
		if err != nil {
			return fmt.Errorf("check reconciliation draft: %w", err)
		}
		if hasDraft {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "cash_account_id", Message: "sudah punya rekonsiliasi Draf; selesaikan atau ubah Draf itu"}}}
		}
		if fields, err := s.statementOrderViolations(ctx, q, in.CashAccountID, in.StatementDate); err != nil || len(fields) > 0 {
			if err != nil {
				return err
			}
			return &core.ValidationError{Fields: fields}
		}
		id, err = q.InsertBankReconciliation(ctx, store.InsertBankReconciliationParams{
			CashAccountID:    in.CashAccountID,
			StatementDate:    in.StatementDate,
			StatementBalance: in.StatementBalance,
			Now:              s.now(),
			By:               by,
		})
		if err != nil {
			return fmt.Errorf("insert bank reconciliation: %w", err)
		}
		return nil
	})
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("create bank reconciliation: %w", err)
	}
	return s.readBankReconciliation(ctx, id)
}

func (s *service) UpdateBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, change BankReconciliationChange) (BankReconciliation, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return BankReconciliation{}, err
	}
	fields := append(statementViolations(change.StatementDate, change.StatementBalance, currency), core.VersionViolations(change.Version)...)
	if len(fields) > 0 {
		return BankReconciliation{}, &core.ValidationError{Fields: fields}
	}
	err = s.withReconciliation(ctx, id, func(_ pgx.Tx, q *store.Queries, current store.LockBankReconciliationRow, accountID uuid.UUID) error {
		if err := draftOnly(current, change.Version); err != nil {
			return err
		}
		if fields, err := s.statementOrderViolations(ctx, q, current.CashAccountID, change.StatementDate); err != nil || len(fields) > 0 {
			if err != nil {
				return err
			}
			return &core.ValidationError{Fields: fields}
		}
		ticked := uniqueIDs(change.TickedLineIDs)
		if fields, err := s.tickViolations(ctx, q, id, accountID, change.StatementDate, ticked); err != nil || len(fields) > 0 {
			if err != nil {
				return err
			}
			return &core.ValidationError{Fields: fields}
		}
		rows, err := q.UpdateBankReconciliationStatement(ctx, store.UpdateBankReconciliationStatementParams{
			ID:               id,
			StatementDate:    change.StatementDate,
			StatementBalance: change.StatementBalance,
			Now:              s.now(),
			By:               by,
			Version:          current.Version,
		})
		if err != nil {
			return fmt.Errorf("update bank reconciliation: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return s.replaceTicks(ctx, q, id, ticked)
	})
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("save bank reconciliation: %w", err)
	}
	return s.readBankReconciliation(ctx, id)
}

// CompleteBankReconciliation completes a Draft whose difference is zero, keeping the figures and
// the lines still in transit as the report of that date.
func (s *service) CompleteBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (BankReconciliation, error) {
	now := s.now()
	err := s.withReconciliation(ctx, id, func(tx pgx.Tx, q *store.Queries, current store.LockBankReconciliationRow, accountID uuid.UUID) error {
		if err := draftOnly(current, version); err != nil {
			return err
		}
		header, err := q.GetBankReconciliation(ctx, id)
		if err != nil {
			return fmt.Errorf("read bank reconciliation: %w", err)
		}
		lines, err := s.reconciliationCandidates(ctx, q, id, accountID, current.StatementDate)
		if err != nil {
			return err
		}
		figures, err := s.reconciliationFigures(ctx, q, accountID, current.StatementDate, header.StatementBalance, lines)
		if err != nil {
			return err
		}
		if !figures.difference.IsZero() {
			currency, err := s.DocumentCurrency(ctx, tx)
			if err != nil {
				return err
			}
			return &core.ValidationError{Fields: []core.FieldError{{
				Field: "difference", Message: "harus 0 sebelum rekonsiliasi diselesaikan; selisih saat ini " + currency.Format(figures.difference),
			}}}
		}
		var inTransit []uuid.UUID
		for _, l := range lines {
			if !l.IsTicked {
				inTransit = append(inTransit, l.ID)
			}
		}
		if len(inTransit) > 0 {
			if err := q.InsertReconciliationLines(ctx, store.InsertReconciliationLinesParams{ReconciliationID: id, IsTicked: false, LineIds: inTransit}); err != nil {
				return fmt.Errorf("keep lines in transit: %w", err)
			}
		}
		rows, err := q.CompleteBankReconciliation(ctx, store.CompleteBankReconciliationParams{
			ID:                id,
			BookBalance:       decimal.NullDecimal{Decimal: figures.book, Valid: true},
			ReceiptsInTransit: decimal.NullDecimal{Decimal: figures.receipts, Valid: true},
			PaymentsInTransit: decimal.NullDecimal{Decimal: figures.payments, Valid: true},
			Now:               &now,
			By:                &by,
			Version:           current.Version,
		})
		if err != nil {
			return fmt.Errorf("complete bank reconciliation: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return nil
	})
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("complete bank reconciliation: %w", err)
	}
	return s.readBankReconciliation(ctx, id)
}

// ReopenBankReconciliation turns the latest completed reconciliation of a Cash Account back into
// its Draft, which is only possible while the Cash Account has no other Draft.
func (s *service) ReopenBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (BankReconciliation, error) {
	now := s.now()
	err := s.withReconciliation(ctx, id, func(_ pgx.Tx, q *store.Queries, current store.LockBankReconciliationRow, _ uuid.UUID) error {
		if BankReconciliationStatus(current.Status) != BankReconciliationCompleted {
			return reconciliationRefusal("status", "hanya rekonsiliasi Selesai yang dapat dibuka kembali")
		}
		if !core.IsCurrentVersion(version, current.Version) {
			return ErrVersionConflict
		}
		last, err := q.LastCompletedStatementDate(ctx, current.CashAccountID)
		if err != nil {
			return fmt.Errorf("read last completed reconciliation: %w", err)
		}
		if last.After(current.StatementDate) {
			return reconciliationRefusal("status", "hanya rekonsiliasi Selesai terakhir rekening ini (tanggal "+core.FormatDate(last)+") yang dapat dibuka kembali")
		}
		hasDraft, err := q.HasReconciliationDraft(ctx, current.CashAccountID)
		if err != nil {
			return fmt.Errorf("check reconciliation draft: %w", err)
		}
		if hasDraft {
			return reconciliationRefusal("status", "rekening ini sudah punya rekonsiliasi Draf; selesaikan Draf itu lebih dulu")
		}
		if err := q.DeleteInTransitReconciliationLines(ctx, id); err != nil {
			return fmt.Errorf("drop lines in transit: %w", err)
		}
		rows, err := q.ReopenBankReconciliation(ctx, store.ReopenBankReconciliationParams{ID: id, Now: &now, By: &by, Version: current.Version})
		if err != nil {
			return fmt.Errorf("reopen bank reconciliation: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return nil
	})
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("reopen bank reconciliation: %w", err)
	}
	return s.readBankReconciliation(ctx, id)
}

// withReconciliation runs fn in a transaction that holds the Cash Account of reconciliation id
// and then the reconciliation itself, in that order, so the rules that look across a Cash
// Account's reconciliations (one Draft, dates in order, a line matched once) cannot be raced.
func (s *service) withReconciliation(ctx context.Context, id uuid.UUID, fn func(tx pgx.Tx, q *store.Queries, current store.LockBankReconciliationRow, accountID uuid.UUID) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		header, err := q.GetBankReconciliation(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrBankReconciliationNotFound
		}
		if err != nil {
			return fmt.Errorf("read bank reconciliation: %w", err)
		}
		cash, err := q.LockCashAccount(ctx, header.CashAccountID)
		if err != nil {
			return fmt.Errorf("lock cash account: %w", err)
		}
		current, err := q.LockBankReconciliation(ctx, id)
		if err != nil {
			return fmt.Errorf("lock bank reconciliation: %w", err)
		}
		return fn(tx, q, current, cash.AccountID)
	})
}

func draftOnly(current store.LockBankReconciliationRow, version int) error {
	if BankReconciliationStatus(current.Status) != BankReconciliationDraft {
		return reconciliationRefusal("status", "hanya rekonsiliasi Draf yang dapat diubah; buka kembali lebih dulu")
	}
	if !core.IsCurrentVersion(version, current.Version) {
		return ErrVersionConflict
	}
	return nil
}

func reconciliationRefusal(field, message string) error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: field, Message: message}}}
}

func statementViolations(date time.Time, balance decimal.Decimal, currency Currency) []core.FieldError {
	var fields []core.FieldError
	if date.IsZero() {
		fields = append(fields, core.FieldError{Field: "statement_date", Message: "wajib diisi"})
	}
	if balance.Abs().GreaterThanOrEqual(maxStatementBalance) {
		fields = append(fields, core.FieldError{Field: "statement_balance", Message: "terlalu besar"})
	} else if !balance.Equal(balance.Truncate(int32(currency.MinorUnit))) { //nolint:gosec // ISO 4217 minor units are 0-4.
		fields = append(fields, core.FieldError{Field: "statement_balance", Message: fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)})
	}
	return fields
}

// statementOrderViolations holds a statement to the order of a Cash Account's reconciliations:
// it comes after the latest completed one.
func (s *service) statementOrderViolations(ctx context.Context, q *store.Queries, cashAccountID uuid.UUID, date time.Time) ([]core.FieldError, error) {
	last, err := q.LastCompletedStatementDate(ctx, cashAccountID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read last completed reconciliation: %w", err)
	}
	if !date.After(last) {
		return []core.FieldError{{Field: "statement_date", Message: "harus sesudah tanggal rekonsiliasi Selesai terakhir rekening ini (" + core.FormatDate(last) + ")"}}, nil
	}
	return nil, nil
}

// tickViolations names, per ticked id, why a line may not be ticked on the Draft: it belongs to
// no line of the Cash Account's Account, it is dated after the statement, or a completed
// reconciliation already matched it.
func (s *service) tickViolations(ctx context.Context, q *store.Queries, id, accountID uuid.UUID, date time.Time, ticked []uuid.UUID) ([]core.FieldError, error) {
	if len(ticked) == 0 {
		return nil, nil
	}
	found, err := q.ListLinesForTicking(ctx, ticked)
	if err != nil {
		return nil, fmt.Errorf("read lines to tick: %w", err)
	}
	matched, err := q.ListMatchedLines(ctx, store.ListMatchedLinesParams{Ids: ticked, ReconciliationID: id})
	if err != nil {
		return nil, fmt.Errorf("read matched lines: %w", err)
	}
	lines := make(map[uuid.UUID]store.ListLinesForTickingRow, len(found))
	for _, l := range found {
		lines[l.ID] = l
	}
	matchedOn := make(map[uuid.UUID]time.Time, len(matched))
	for _, m := range matched {
		matchedOn[m.LineID] = m.StatementDate
	}
	var fields []core.FieldError
	for i, lineID := range ticked {
		field := fmt.Sprintf("ticked_line_ids.%d", i)
		line, ok := lines[lineID]
		switch {
		case !ok || line.AccountID != accountID:
			fields = append(fields, core.FieldError{Field: field, Message: "bukan baris Akun rekening ini"})
		case line.EntryDate.After(date):
			fields = append(fields, core.FieldError{Field: field, Message: "bertanggal sesudah tanggal rekening koran"})
		default:
			if on, done := matchedOn[lineID]; done {
				fields = append(fields, core.FieldError{Field: field, Message: "sudah tercocokkan di rekonsiliasi tanggal " + core.FormatDate(on)})
			}
		}
	}
	return fields, nil
}

func (s *service) replaceTicks(ctx context.Context, q *store.Queries, id uuid.UUID, ticked []uuid.UUID) error {
	if err := q.DeleteReconciliationLines(ctx, id); err != nil {
		return fmt.Errorf("drop ticked lines: %w", err)
	}
	if len(ticked) == 0 {
		return nil
	}
	if err := q.InsertReconciliationLines(ctx, store.InsertReconciliationLinesParams{ReconciliationID: id, IsTicked: true, LineIds: ticked}); err != nil {
		return fmt.Errorf("tick lines: %w", err)
	}
	return nil
}

func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

type reconciliationFigures struct {
	book, receipts, payments, difference decimal.Decimal
}

// reconciliationCandidates are the lines a Draft is matched over: those of the Account up to the
// statement date that no completed reconciliation has matched.
func (s *service) reconciliationCandidates(ctx context.Context, q *store.Queries, id, accountID uuid.UUID, date time.Time) ([]ReconciliationLine, error) {
	rows, err := q.ListReconciliationCandidates(ctx, store.ListReconciliationCandidatesParams{ReconciliationID: id, AccountID: accountID, AsOf: date})
	if err != nil {
		return nil, fmt.Errorf("list reconciliation candidates: %w", err)
	}
	lines := make([]ReconciliationLine, 0, len(rows))
	for _, r := range rows {
		lines = append(lines, ReconciliationLine{
			ID: r.ID, EntryDate: r.EntryDate, SourceType: r.SourceType, SourceNumber: r.SourceNumber,
			Description: r.Description, Memo: db.TextOf(r.Memo), Side: JournalSide(r.Side), Amount: r.AmountBase, IsTicked: r.IsTicked,
		})
	}
	return lines, nil
}

// reconciliationFigures: the bank shows the book balance less the receipts it has not yet
// received plus the payments it has not yet paid out, and the difference is what the statement
// shows beyond that.
func (s *service) reconciliationFigures(ctx context.Context, q *store.Queries, accountID uuid.UUID, date time.Time, statement decimal.Decimal, lines []ReconciliationLine) (reconciliationFigures, error) {
	balances, err := q.AccountBalancesAsOf(ctx, store.AccountBalancesAsOfParams{Ids: []uuid.UUID{accountID}, AsOf: date})
	if err != nil {
		return reconciliationFigures{}, fmt.Errorf("read account balance: %w", err)
	}
	var f reconciliationFigures
	for _, b := range balances {
		f.book = b.Balance
	}
	for _, l := range lines {
		switch {
		case l.IsTicked:
		case l.Side == JournalSideDebit:
			f.receipts = f.receipts.Add(l.Amount)
		default:
			f.payments = f.payments.Add(l.Amount)
		}
	}
	f.difference = f.differenceFrom(statement)
	return f, nil
}

func (f reconciliationFigures) differenceFrom(statement decimal.Decimal) decimal.Decimal {
	return statement.Sub(f.book.Sub(f.receipts).Add(f.payments))
}

// readBankReconciliation reads a reconciliation in one snapshot. A Draft's lines and figures
// follow the ledger as it is; a completed one shows what it kept when it was completed.
func (s *service) readBankReconciliation(ctx context.Context, id uuid.UUID) (BankReconciliation, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return BankReconciliation{}, err
	}
	var header store.FinBankReconciliation
	var lines []ReconciliationLine
	var figures reconciliationFigures
	var cash CashAccountRef
	err = db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		if header, err = q.GetBankReconciliation(ctx, id); errors.Is(err, pgx.ErrNoRows) {
			return ErrBankReconciliationNotFound
		} else if err != nil {
			return fmt.Errorf("read bank reconciliation: %w", err)
		}
		refs, err := q.ListCashAccountRefs(ctx, []uuid.UUID{header.CashAccountID})
		if err != nil {
			return fmt.Errorf("read cash account of bank reconciliation: %w", err)
		}
		if len(refs) != 1 {
			return fmt.Errorf("read cash account of bank reconciliation: %d cash accounts for one id", len(refs))
		}
		cash = toCashAccountRef(refs[0])
		if BankReconciliationStatus(header.Status) == BankReconciliationCompleted {
			kept, err := q.ListReconciliationLines(ctx, id)
			if err != nil {
				return fmt.Errorf("list reconciliation lines: %w", err)
			}
			for _, r := range kept {
				lines = append(lines, ReconciliationLine{
					ID: r.ID, EntryDate: r.EntryDate, SourceType: r.SourceType, SourceNumber: r.SourceNumber,
					Description: r.Description, Memo: db.TextOf(r.Memo), Side: JournalSide(r.Side), Amount: r.AmountBase, IsTicked: r.IsTicked,
				})
			}
			figures = reconciliationFigures{book: header.BookBalance.Decimal, receipts: header.ReceiptsInTransit.Decimal, payments: header.PaymentsInTransit.Decimal}
			figures.difference = figures.differenceFrom(header.StatementBalance)
			return nil
		}
		if lines, err = s.reconciliationCandidates(ctx, q, id, cash.Account.ID, header.StatementDate); err != nil {
			return err
		}
		figures, err = s.reconciliationFigures(ctx, q, cash.Account.ID, header.StatementDate, header.StatementBalance, lines)
		return err
	})
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("read bank reconciliation: %w", err)
	}
	ids := []uuid.UUID{header.UpdatedByUserID}
	for _, u := range []*uuid.UUID{header.CompletedByUserID, header.ReopenedByUserID} {
		if u != nil {
			ids = append(ids, *u)
		}
	}
	users, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return BankReconciliation{}, fmt.Errorf("resolve reconciliation users: %w", err)
	}
	return BankReconciliation{
		ID:                header.ID,
		CashAccount:       cash,
		StatementDate:     header.StatementDate,
		StatementBalance:  header.StatementBalance,
		Status:            BankReconciliationStatus(header.Status),
		BookBalance:       figures.book,
		ReceiptsInTransit: figures.receipts,
		PaymentsInTransit: figures.payments,
		Difference:        figures.difference,
		Lines:             lines,
		Version:           header.Version,
		CompletedBy:       userRefOf(users, header.CompletedByUserID),
		CompletedAt:       header.CompletedAt,
		ReopenedBy:        userRefOf(users, header.ReopenedByUserID),
		ReopenedAt:        header.ReopenedAt,
		UpdatedAt:         header.UpdatedAt,
		UpdatedBy:         users[header.UpdatedByUserID],
		Currency:          currency,
	}, nil
}
