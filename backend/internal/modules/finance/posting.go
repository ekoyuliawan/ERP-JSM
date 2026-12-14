package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// PostingCode names a Posting Engine rule. It is the stable error code a journal the
// engine rejects carries, so callers map it to their own message.
type PostingCode string

const (
	// PostingJournalUnbalanced: Debit and Kredit amount_base differ, or fewer than 2 lines.
	PostingJournalUnbalanced PostingCode = "JOURNAL_UNBALANCED"
	// PostingAccountNotPostable: the Account is a header, inactive, or missing.
	PostingAccountNotPostable PostingCode = "ACCOUNT_NOT_POSTABLE"
	// PostingDimensionRequired: the Account needs a Cost Center the line lacks, or the
	// line's Cost Center is inactive.
	PostingDimensionRequired PostingCode = "DIMENSION_REQUIRED"
	// PostingFiscalPeriodClosed: the date has no Fiscal Period, or it is CLOSED.
	PostingFiscalPeriodClosed PostingCode = "FISCAL_PERIOD_CLOSED"
	// PostingCurrencyNotSupported: anything but the Base Currency at rate 1 (Slice 1).
	PostingCurrencyNotSupported PostingCode = "CURRENCY_NOT_SUPPORTED"
	// PostingControlAccount: a line on the Account mapped to AR_TRADE from a source other than
	// a receivables document (ADR 0013).
	PostingControlAccount PostingCode = "CONTROL_ACCOUNT"
	// PostingAccountMappingMissing: a document posts to an Account Mapping no one has made yet.
	// The documents posting through a mapping report it themselves, as one more violation.
	PostingAccountMappingMissing PostingCode = "ACCOUNT_MAPPING_MISSING"
)

// receivablesSources are the documents allowed to post to the Account mapped to AR_TRADE, so
// that its balance is always the receivables recorded per Customer (ADR 0013). Customer
// Payment and Saldo Awal Piutang join them when they are built.
var receivablesSources = []JournalSourceType{JournalSourceSalesInvoice}

// PostingViolation is one rule a journal breaks. Field names the offending part the way
// the Manual Journal API does: "journal_date", "lines" (all lines), or "lines.<i>.<field>"
// with the 0-based line index.
type PostingViolation struct {
	Code    PostingCode
	Field   string
	Message string
}

// PostingRejectedError lists every rule a journal breaks, the date and currency first,
// then each line in order, then the balance.
type PostingRejectedError struct {
	Violations []PostingViolation
}

func (e *PostingRejectedError) Error() string {
	codes := make([]string, 0, len(e.Violations))
	for _, v := range e.Violations {
		codes = append(codes, v.Field+" "+string(v.Code))
	}
	return "posting rejected: " + strings.Join(codes, ", ")
}

// JournalRequest is a journal as the Posting Engine checks it. The engine works out
// amount_base itself from AmountTx and ExchangeRate; callers never send it.
type JournalRequest struct {
	Date         time.Time
	CurrencyCode string
	ExchangeRate decimal.Decimal
	Lines        []JournalRequestLine
}

type JournalRequestLine struct {
	AccountID    uuid.UUID
	Side         JournalSide
	AmountTx     decimal.Decimal
	CostCenterID *uuid.UUID
	Memo         string
	// closing is the line's part in a Closing Entry. Only this package sets it, so
	// PostJournal checks every other module's lines in full.
	closing closingRole
}

// PostJournalRequest is a journal to write to the ledger, posted from the source document
// SourceType/SourceID under its official number SourceNumber, on behalf of the User By. The
// caller numbers its document from the Document Sequence in the same tx before posting; the
// Posting Engine only checks and writes.
type PostJournalRequest struct {
	JournalRequest
	SourceType   JournalSourceType
	SourceID     uuid.UUID
	SourceNumber string
	Description  string
	By           uuid.UUID
}

// ReverseJournalRequest is a Journal Entry to reverse on Date, on behalf of the User By.
// Reason, trimmed, becomes the description of the Reversing Journal Entry.
type ReverseJournalRequest struct {
	JournalEntryID uuid.UUID
	Date           time.Time
	Reason         string
	By             uuid.UUID
}

// amountBase is a line's amount in the Base Currency, at the precision money is stored in.
func amountBase(amountTx, rate decimal.Decimal) decimal.Decimal {
	return amountTx.Mul(rate).Round(4)
}

func (s *service) CheckJournal(ctx context.Context, tx pgx.Tx, sourceType JournalSourceType, req JournalRequest) error {
	q := s.q.WithTx(tx)
	var violations []PostingViolation
	// Read in tx: a caller holding locks in tx must not wait for another connection.
	code, err := s.core.BaseCurrencyCode(ctx, tx)
	if err != nil {
		return err
	}
	base, err := CurrencyOf(code)
	if err != nil {
		return err
	}
	if req.CurrencyCode != base.Code || !req.ExchangeRate.Equal(decimal.NewFromInt(1)) {
		violations = append(violations, PostingViolation{
			Code: PostingCurrencyNotSupported, Field: "currency_code",
			Message: fmt.Sprintf("hanya %s dengan kurs 1 yang dapat diposting", base.Code),
		})
	}
	if v, ok, err := periodViolation(ctx, q, req.Date, "journal_date"); err != nil {
		return err
	} else if ok {
		violations = append(violations, v)
	}
	lineViolations, err := s.checkLines(ctx, tx, sourceType, req.Lines)
	if err != nil {
		return err
	}
	violations = append(violations, lineViolations...)
	if v, ok := balanceViolation(req); ok {
		violations = append(violations, v)
	}
	if len(violations) > 0 {
		return &PostingRejectedError{Violations: violations}
	}
	return nil
}

// periodViolation is the FISCAL_PERIOD_CLOSED rule for date, reported on field: the date
// must fall in an OPEN Fiscal Period, which then stays locked FOR SHARE until the tx ends.
func periodViolation(ctx context.Context, q *store.Queries, date time.Time, field string) (PostingViolation, bool, error) {
	period, err := q.FiscalPeriodStatusOn(ctx, date)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return PostingViolation{}, false, fmt.Errorf("find the fiscal period of %s: %w", date.Format(time.DateOnly), err)
	}
	if errors.Is(err, pgx.ErrNoRows) || FiscalPeriodStatus(period) != FiscalPeriodOpen {
		return PostingViolation{
			Code: PostingFiscalPeriodClosed, Field: field,
			Message: fmt.Sprintf("tanggal %s tidak berada di Periode Fiskal yang terbuka", date.Format(time.DateOnly)),
		}, true, nil
	}
	return PostingViolation{}, false, nil
}

func (s *service) checkLines(ctx context.Context, tx pgx.Tx, sourceType JournalSourceType, lines []JournalRequestLine) ([]PostingViolation, error) {
	accountIDs := make([]uuid.UUID, 0, len(lines))
	var costCenterIDs []uuid.UUID
	for _, l := range lines {
		accountIDs = append(accountIDs, l.AccountID)
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	rows, err := s.q.WithTx(tx).LockPostingAccounts(ctx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("read the accounts to post to: %w", err)
	}
	accounts := make(map[uuid.UUID]store.LockPostingAccountsRow, len(rows))
	for _, row := range rows {
		accounts[row.ID] = row
	}
	control, err := s.q.WithTx(tx).LockControlAccountMapping(ctx)
	if err != nil {
		return nil, fmt.Errorf("read the control account: %w", err)
	}
	costCenters, err := s.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("read the cost centers to post to: %w", err)
	}
	var violations []PostingViolation
	for i, l := range lines {
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		account, found := accounts[l.AccountID]
		problem := accountProblem
		if l.closing == closingBalance {
			problem = leafProblem
		}
		if message := problem(account, found); message != "" {
			violations = append(violations, PostingViolation{Code: PostingAccountNotPostable, Field: at("account_id"), Message: message})
		}
		if !slices.Contains(receivablesSources, sourceType) && slices.Contains(control, l.AccountID) {
			violations = append(violations, PostingViolation{
				Code: PostingControlAccount, Field: at("account_id"),
				Message: fmt.Sprintf("Akun %s adalah akun kontrol Piutang Usaha; hanya dokumen piutang seperti Faktur Penjualan yang dapat mempostingnya", account.Code),
			})
		}
		if l.closing != closingNone {
			continue
		}
		if message := costCenterProblem(account, found, l.CostCenterID, costCenters); message != "" {
			violations = append(violations, PostingViolation{Code: PostingDimensionRequired, Field: at("cost_center_id"), Message: message})
		}
	}
	return violations, nil
}

// closingRole is the part a line plays in a Closing Entry (ADR 0010).
type closingRole uint8

const (
	closingNone closingRole = iota
	// closingBalance zeroes a Revenue or Expense balance posted earlier. Like a reversal, it may
	// name an Account or Cost Center deactivated since and needs no Cost Center its Account
	// requires now; the Account must still be a leaf.
	closingBalance
	// closingRetained is the counter line to the RETAINED_EARNINGS Account, which must be
	// active, and carries no Cost Center even where the Account asks for one.
	closingRetained
)

// leafProblem is what keeps any line off an Account: it is missing or a header (not a leaf).
func leafProblem(account store.LockPostingAccountsRow, found bool) string {
	switch {
	case !found:
		return "Akun tidak ditemukan"
	case !account.IsPostable:
		return fmt.Sprintf("Akun %s adalah Akun Header; pilih salah satu Akun Detail di bawahnya", account.Code)
	}
	return ""
}

func accountProblem(account store.LockPostingAccountsRow, found bool) string {
	if message := leafProblem(account, found); message != "" {
		return message
	}
	if !account.IsActive {
		return fmt.Sprintf("Akun %s nonaktif", account.Code)
	}
	return ""
}

func costCenterProblem(account store.LockPostingAccountsRow, found bool, id *uuid.UUID, costCenters map[uuid.UUID]core.CostCenterRef) string {
	if id == nil {
		if found && account.IsCostCenterRequired {
			return fmt.Sprintf("Akun %s mewajibkan Pusat Biaya", account.Code)
		}
		return ""
	}
	costCenter, ok := costCenters[*id]
	switch {
	case !ok:
		return "Pusat Biaya tidak ditemukan"
	case !costCenter.IsActive:
		return fmt.Sprintf("Pusat Biaya %s nonaktif", costCenter.Code)
	}
	return ""
}

// balanceViolation compares Debit and Kredit in the Base Currency; a journal needs at least
// two lines to balance.
func balanceViolation(req JournalRequest) (PostingViolation, bool) {
	if len(req.Lines) < 2 {
		return PostingViolation{Code: PostingJournalUnbalanced, Field: "lines", Message: "jurnal membutuhkan minimal 2 baris"}, true
	}
	var debit, credit decimal.Decimal
	for _, l := range req.Lines {
		if l.Side == JournalSideDebit {
			debit = debit.Add(amountBase(l.AmountTx, req.ExchangeRate))
		} else {
			credit = credit.Add(amountBase(l.AmountTx, req.ExchangeRate))
		}
	}
	if debit.Equal(credit) {
		return PostingViolation{}, false
	}
	// The totals themselves are left to the caller, which shows them formatted for the User.
	return PostingViolation{Code: PostingJournalUnbalanced, Field: "lines", Message: "total Debit tidak sama dengan total Kredit"}, true
}
