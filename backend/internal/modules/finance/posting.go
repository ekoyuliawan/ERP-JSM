package finance

import (
	"cmp"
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
	// PostingControlAccount: a line on the Account mapped to a control account, e.g. AR_TRADE, from
	// a source whose registration does not name that control account (ADR 0013).
	PostingControlAccount PostingCode = "CONTROL_ACCOUNT"
	// PostingAccountMappingMissing: a line names an Account Mapping no one has made yet.
	PostingAccountMappingMissing PostingCode = "ACCOUNT_MAPPING_MISSING"
	// PostingDocumentReconciled: a line the Void would reverse is ticked in a completed Bank
	// Reconciliation.
	PostingDocumentReconciled PostingCode = "DOCUMENT_RECONCILED"
	// PostingCashBalanceNegative: a cash document would take the balance of a Cash Account that
	// may not overdraw below zero, on its date or on a later one.
	PostingCashBalanceNegative PostingCode = "CASH_BALANCE_NEGATIVE"
	// PostingAccrualReversalExists: a Void would take away a journal whose accrual reversal is not
	// VOIDED, or was voided on a later date.
	PostingAccrualReversalExists PostingCode = "ACCRUAL_REVERSAL_EXISTS"
	// PostingAccrualReversalMismatch: an accrual reversal is no longer the exact opposite of its
	// journal, or not dated after it.
	PostingAccrualReversalMismatch PostingCode = "ACCRUAL_REVERSAL_MISMATCH"
	// PostingAccrualReversalNotAllowed: an accrual reversal is not reversed again.
	PostingAccrualReversalNotAllowed PostingCode = "ACCRUAL_REVERSAL_NOT_ALLOWED"
	// PostingDocumentSettled: a Void would take away an invoice that a POSTED Customer Payment
	// settled.
	PostingDocumentSettled PostingCode = "DOCUMENT_SETTLED"
	// PostingVendorDepositUsed: a Void would take away a Vendor Deposit, or a payment of one, that a
	// POSTED AP Bill deducts.
	PostingVendorDepositUsed PostingCode = "VENDOR_DEPOSIT_USED"
	// PostingCustomerDepositUsed: a Void would take away a payment of a Customer Deposit that a
	// POSTED Sales Invoice deducts.
	PostingCustomerDepositUsed PostingCode = "CUSTOMER_DEPOSIT_USED"
	// PostingWithholdingCertificateReceived: a Void would take away a Customer Payment whose
	// Withholding Certificate the Customer's Bukti Potong was already recorded on.
	PostingWithholdingCertificateReceived PostingCode = "WITHHOLDING_CERTIFICATE_RECEIVED"
	// PostingWithholdingCertificateIssued: a Void would take away an AP Bill whose Bukti Potong Vendor
	// the company recorded.
	PostingWithholdingCertificateIssued PostingCode = "WITHHOLDING_CERTIFICATE_ISSUED"
	// PostingCustomerCreditInsufficient: a Customer Payment would use more Customer Credit than its
	// Customer has available.
	PostingCustomerCreditInsufficient PostingCode = "CUSTOMER_CREDIT_INSUFFICIENT"
	// PostingCustomerCreditUsed: a Void would take away a Customer Payment whose overpayment, the
	// Customer Credit, another POSTED Customer Payment used.
	PostingCustomerCreditUsed PostingCode = "CUSTOMER_CREDIT_USED"
	// PostingCreditNoteLineExceeded: a Credit Note would cancel more of an invoice line than POSTED
	// Credit Notes left of it.
	PostingCreditNoteLineExceeded PostingCode = "CREDIT_NOTE_LINE_EXCEEDED"
	// PostingCreditNoteTaxIncomplete: a Credit Note over an invoice with PPN lacks what Coretax needs of it
	// to reduce the PPN: the invoice's Faktur Pajak, the buyer's cancellation note, or a date equal to the
	// note's.
	PostingCreditNoteTaxIncomplete PostingCode = "CREDIT_NOTE_TAX_INCOMPLETE"
	// PostingWithholdingCertificateCorrected: a Void would take away a Customer Payment whose Withholding
	// Certificate a POSTED Credit Note corrected, or would leave a POSTED Credit Note's PPh 23 correction too
	// large, whether the Void is of a Customer Payment or of another Credit Note.
	PostingWithholdingCertificateCorrected PostingCode = "WITHHOLDING_CERTIFICATE_CORRECTED"
	// PostingWithholdingCorrectionReceived: a Void would take away a Credit Note whose correction of a
	// Withholding Certificate the Customer's corrected Bukti Potong was already recorded on.
	PostingWithholdingCorrectionReceived PostingCode = "WITHHOLDING_CORRECTION_RECEIVED"
	// PostingApprovalRequired refuses the Posting of a document that needs an Approval it does not
	// have (ADR 0026).
	PostingApprovalRequired PostingCode = "APPROVAL_REQUIRED"
	// PostingApprovalOwnSubmission refuses the Approval of a document by who submitted it.
	PostingApprovalOwnSubmission PostingCode = "APPROVAL_OWN_SUBMISSION"
	// PostingApprovalNotRequired refuses the Approval of a kind the Approval Settings do not require.
	PostingApprovalNotRequired PostingCode = "APPROVAL_NOT_REQUIRED"
	// PostingOwnSubmission refuses the Posting of a document by who submitted it, while the
	// Approval Settings forbid that.
	PostingOwnSubmission PostingCode = "POSTING_OWN_SUBMISSION"
)

// PostingViolation is one rule a journal breaks. Field names the offending part by the
// caller's own field names (JournalRequest.DateField, JournalRequestLine.Fields), or else the
// way the Manual Journal API does: "journal_date", "lines" (all lines), or
// "lines.<i>.<field>" with the 0-based line index; a line naming an Account Mapping is
// "account_mappings.<code>".
type PostingViolation struct {
	Code    PostingCode
	Field   string
	Message string
	// BankReconciliationID, when set, is the Bank Reconciliation the violation is about, for a
	// caller to link to.
	BankReconciliationID uuid.UUID
}

// PostingRejectedError lists every rule a journal breaks: missing Account Mappings first, then
// the currency and date, then each line in order, then the balance. The order is part of the
// API: the HTTP problem takes its code from the first coded violation (httpapi.writePostingProblem).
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
	Date time.Time
	// DateField names Date in the caller's document, e.g. "invoice_date"; "journal_date" if empty.
	DateField    string
	CurrencyCode string
	ExchangeRate decimal.Decimal
	Lines        []JournalRequestLine
}

type JournalRequestLine struct {
	// AccountID is the Account the line posts to, unless it names Mapping instead.
	AccountID uuid.UUID
	// Mapping, when set, posts the line to the Account mapped to it (e.g. AR_TRADE, PPN_OUT),
	// which the engine resolves and holds FOR SHARE; AccountID must then be empty. A mapping
	// no one has made yet is an ACCOUNT_MAPPING_MISSING violation on the line's Account field,
	// "account_mappings.<code>" unless Fields.Account names it.
	Mapping      AccountMappingCode
	Side         JournalSide
	AmountTx     decimal.Decimal
	CostCenterID *uuid.UUID
	Memo         string
	// Fields names the line's parts in the caller's document, for the violations reported on it.
	Fields JournalLineFields
	// closing is the line's part in a Closing Entry. Only this package sets it, so
	// postJournal checks every other line in full.
	closing closingRole
}

// JournalLineFields name a journal line's Account and Cost Center as the caller's document does,
// e.g. "lines.2.revenue_account_id". An empty name falls back to "lines.<i>.account_id" or
// "lines.<i>.cost_center_id".
type JournalLineFields struct {
	Account    string
	CostCenter string
}

// postJournalRequest is a journal to write to the ledger, posted from the source document
// SourceType/SourceID under its official number SourceNumber, on behalf of the User By. The
// caller numbers its document from the Document Sequence in the same tx before posting; the
// Posting Engine only checks and writes.
type postJournalRequest struct {
	JournalRequest
	SourceType   JournalSourceType
	SourceID     uuid.UUID
	SourceNumber string
	Description  string
	By           uuid.UUID
}

// reverseJournalRequest is a Journal Entry to reverse on Date, on behalf of the User By.
// Reason, trimmed, becomes the description of the Reversing Journal Entry.
type reverseJournalRequest struct {
	JournalEntryID uuid.UUID
	Date           time.Time
	Reason         string
	By             uuid.UUID
}

// amountBase is a line's amount in the Base Currency, at the precision money is stored in.
func amountBase(amountTx, rate decimal.Decimal) decimal.Decimal {
	return amountTx.Mul(rate).Round(4)
}

// checkJournal runs every Posting Engine rule on req, a journal from a sourceType document,
// inside the caller's tx, writing nothing. The Fiscal Period, Accounts, Cost Centers, the
// control account mappings and every Account Mapping a line names stay locked FOR SHARE until tx
// ends, so none can be closed, deactivated or remapped under a journal that passed. It answers a
// *PostingRejectedError naming each violation once, by the caller's own fields
// (JournalRequest.DateField, JournalRequestLine.Fields), when req breaks any rule; otherwise
// req's lines with every Account Mapping resolved to its Account, as postJournal writes them.
func (s *service) checkJournal(ctx context.Context, tx pgx.Tx, sourceType JournalSourceType, req JournalRequest) ([]JournalRequestLine, error) {
	q := s.q.WithTx(tx)
	// A missing mapping comes first, as documents reported it before the engine took it over: the
	// first coded violation is the code of the whole rejection.
	lines, unresolved, err := s.resolveMappings(ctx, tx, req.Lines)
	if err != nil {
		return nil, err
	}
	violations := unresolved
	// Read in tx: a caller holding locks in tx must not wait for another connection.
	want, err := s.DocumentCurrency(ctx, tx)
	if err != nil {
		return nil, err
	}
	if req.CurrencyCode != want.Code || !req.ExchangeRate.Equal(want.ExchangeRate) {
		violations = append(violations, PostingViolation{
			Code: PostingCurrencyNotSupported, Field: "currency_code",
			Message: fmt.Sprintf("hanya %s dengan kurs %s yang dapat diposting", want.Code, want.ExchangeRate),
		})
	}
	if v, ok, err := periodViolation(ctx, q, req.Date, cmp.Or(req.DateField, "journal_date")); err != nil {
		return nil, err
	} else if ok {
		violations = append(violations, v)
	}
	lineViolations, err := s.checkLines(ctx, tx, sourceType, lines)
	if err != nil {
		return nil, err
	}
	violations = append(violations, lineViolations...)
	// A journal with a line whose Account is unknown cannot be judged balanced or not: the
	// missing mapping already says what to fix.
	if len(unresolved) == 0 {
		if v, ok := balanceViolation(req); ok {
			violations = append(violations, v)
		}
	}
	if violations = withoutRepeats(violations); len(violations) > 0 {
		return nil, &PostingRejectedError{Violations: violations}
	}
	return lines, nil
}

// resolveMappings is lines with each line's field names settled and each Account Mapping a line
// names replaced by its Account, held FOR SHARE until tx ends so none is remapped under the
// journal. A line whose mapping is missing is left out of the result, with one
// ACCOUNT_MAPPING_MISSING violation for it.
func (s *service) resolveMappings(ctx context.Context, tx pgx.Tx, lines []JournalRequestLine) ([]JournalRequestLine, []PostingViolation, error) {
	named := make([]JournalRequestLine, 0, len(lines))
	var codes []AccountMappingCode
	for i, l := range lines {
		// Named before any line is left out, so each keeps its own index.
		account := fmt.Sprintf("lines.%d.account_id", i)
		if l.Mapping != "" {
			if l.AccountID != uuid.Nil {
				return nil, nil, fmt.Errorf("journal line %d names both an Account and the Account Mapping %s", i, l.Mapping)
			}
			account = "account_mappings." + string(l.Mapping)
			codes = append(codes, l.Mapping)
		}
		l.Fields.Account = cmp.Or(l.Fields.Account, account)
		l.Fields.CostCenter = cmp.Or(l.Fields.CostCenter, fmt.Sprintf("lines.%d.cost_center_id", i))
		named = append(named, l)
	}
	if len(codes) == 0 {
		return named, nil, nil
	}
	mapped, err := s.lockMappedAccounts(ctx, tx, codes...)
	if err != nil {
		return nil, nil, err
	}
	resolved := make([]JournalRequestLine, 0, len(lines))
	var violations []PostingViolation
	for _, l := range named {
		if l.Mapping == "" {
			resolved = append(resolved, l)
			continue
		}
		account, ok := mapped[l.Mapping]
		if !ok {
			violations = append(violations, PostingViolation{
				Code: PostingAccountMappingMissing, Field: l.Fields.Account,
				Message: fmt.Sprintf("Akun %s belum dipetakan di Pemetaan Akun", labelOf(l.Mapping)),
			})
			continue
		}
		l.AccountID = account
		resolved = append(resolved, l)
	}
	return resolved, violations, nil
}

// withoutRepeats keeps the first of the violations breaking the same rule on the same field, e.g.
// two lines of one mapping no one has made yet.
func withoutRepeats(violations []PostingViolation) []PostingViolation {
	kept := violations[:0:0]
	for _, v := range violations {
		if !slices.ContainsFunc(kept, func(seen PostingViolation) bool { return seen.Field == v.Field && seen.Code == v.Code }) {
			kept = append(kept, v)
		}
	}
	return kept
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
			Message: fmt.Sprintf("tanggal %s tidak berada di Periode Fiskal yang terbuka", core.FormatDate(date)),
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
	controls, err := s.lockControlAccounts(ctx, tx)
	if err != nil {
		return nil, err
	}
	allowed := s.controlAccountsOf(sourceType)
	costCenters, err := s.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("read the cost centers to post to: %w", err)
	}
	var violations []PostingViolation
	for _, l := range lines {
		accountField, costCenterField := l.Fields.Account, l.Fields.CostCenter
		account, found := accounts[l.AccountID]
		problem := accountProblem
		if l.closing == closingBalance {
			problem = leafProblem
		}
		if message := problem(account, found); message != "" {
			violations = append(violations, PostingViolation{Code: PostingAccountNotPostable, Field: accountField, Message: message})
		}
		if code, ok := controls[l.AccountID]; ok && !slices.Contains(allowed, code) {
			violations = append(violations, PostingViolation{
				Code: PostingControlAccount, Field: accountField,
				Message: fmt.Sprintf("Akun %s adalah akun kontrol %s; %s", account.Code, labelOf(code), s.whoMayPost(code)),
			})
		}
		if l.closing != closingNone {
			continue
		}
		if message := costCenterProblem(account, found, l.CostCenterID, costCenters); message != "" {
			violations = append(violations, PostingViolation{Code: PostingDimensionRequired, Field: costCenterField, Message: message})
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

// lockControlAccounts is the control account code each mapped control Account is mapped to, held
// FOR SHARE until tx ends so none is remapped under a journal checked against it.
func (s *service) lockControlAccounts(ctx context.Context, tx pgx.Tx) (map[uuid.UUID]AccountMappingCode, error) {
	rows, err := s.q.WithTx(tx).LockControlAccountMappings(ctx, controlAccountCodes)
	if err != nil {
		return nil, fmt.Errorf("read the control accounts: %w", err)
	}
	controls := make(map[uuid.UUID]AccountMappingCode, len(rows))
	for _, row := range rows {
		controls[row.AccountID] = AccountMappingCode(row.Code)
	}
	return controls, nil
}

// controlAccountsOf is what the registration of sourceType allows it to post to; nothing for a kind
// no registration names, such as a Closing Entry.
func (s *service) controlAccountsOf(sourceType JournalSourceType) []AccountMappingCode {
	doc, err := s.document(sourceType)
	if err != nil {
		return nil
	}
	return doc.ControlAccounts
}

// whoMayPost ends a CONTROL_ACCOUNT violation with the labels of the documents registered for code,
// so a document registered later is named without finance knowing it.
func (s *service) whoMayPost(code AccountMappingCode) string {
	var labels []string
	for _, d := range s.documents {
		if slices.Contains(d.ControlAccounts, code) {
			labels = append(labels, d.Label)
		}
	}
	if len(labels) == 0 {
		return "tidak ada dokumen yang dapat mempostingnya"
	}
	return "hanya " + joinIndonesian(labels) + " yang dapat mempostingnya"
}
