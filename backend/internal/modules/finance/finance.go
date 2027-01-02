// Package finance is the module for the General Ledger: Chart of Accounts, Fiscal Periods,
// Manual Journals, the Posting Engine and Payment Terms. Other modules may import only this root package;
// its sub-packages (store) are private to the module.
package finance

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

type Service interface {
	// FindDocuments searches, for each kind of types this module keeps, what its list searches for
	// word: the latest limit of them and how many match, in the order of types.
	FindDocuments(ctx context.Context, word string, types []core.DocumentType, limit int) ([]FoundDocuments, error)
	SourceDocumentLifecycle
	// ApprovalSettings are the kinds that need an Approval before Posting (ADR 0026), and whether a
	// submitter may post their own.
	ApprovalSettings(ctx context.Context) (ApprovalSettings, error)
	// ForbidsPostingOwnSubmission is that last one alone, for the signed-in User's own facts.
	ForbidsPostingOwnSubmission(ctx context.Context) (bool, error)
	// OpenSince is the first day of the earliest OPEN Fiscal Period, nil when none is open; every
	// signed-in User is told, as a date before it is refused on Posting.
	OpenSince(ctx context.Context) (*time.Time, error)
	// UpdateApprovalSettings replaces the settings, provided change.Version is still current;
	// otherwise it fails with ErrVersionConflict. A type that is no Source Document is a
	// *core.ValidationError.
	UpdateApprovalSettings(ctx context.Context, by uuid.UUID, change ApprovalSettingsChange) (ApprovalSettings, error)
	// ApprovalRequiredIn says whether documents of kind t need an Approval, as read inside tx.
	ApprovalRequiredIn(ctx context.Context, tx pgx.Tx, t JournalSourceType) (bool, error)
	// QueueRulesIn is what decides the queues of a list of kind t, as read inside tx: whether its
	// documents need an Approval, and whether posting one's own submission is forbidden.
	QueueRulesIn(ctx context.Context, tx pgx.Tx, t JournalSourceType) (approvalRequired, forbidOwnPosting bool, err error)

	// Accounts returns the Chart of Accounts as a tree, ordered by code at each level: the
	// whole of it, or only what filter keeps.
	Accounts(ctx context.Context, filter AccountFilter) ([]AccountNode, error)
	// CreateAccount adds an active Account on behalf of the User by.
	CreateAccount(ctx context.Context, by uuid.UUID, in NewAccount) (Account, error)
	// UpdateAccount replaces the editable fields of an Account, provided change.Version is
	// still its current version; otherwise it fails with ErrVersionConflict.
	UpdateAccount(ctx context.Context, by uuid.UUID, id uuid.UUID, change AccountChange) (Account, error)
	// ReportLines is the fixed Report Line (Pos Laporan) catalog, in display order.
	ReportLines() []ReportLine
	// AccountMappings lists every event code of the Account Mapping catalog, mapped or not.
	AccountMappings(ctx context.Context) ([]AccountMapping, error)
	// MapAccount points code at accountID, provided version is still the mapping's current
	// version (0 while unmapped) and the Account fits what code demands.
	MapAccount(ctx context.Context, by uuid.UUID, code AccountMappingCode, accountID uuid.UUID, version int) (AccountMapping, error)
	// TaxCodes lists the Tax Codes matching filter, ordered by code, one page at a time.
	TaxCodes(ctx context.Context, filter TaxCodeFilter, page core.Page) (TaxCodePage, error)
	// CreateTaxCode adds an active Tax Code on behalf of the User by. Its ratio and rates
	// never change afterwards.
	CreateTaxCode(ctx context.Context, by uuid.UUID, in NewTaxCode) (TaxCode, error)
	// UpdateTaxCode changes the name and status of a Tax Code, provided change.Version is
	// still current; otherwise it fails with ErrVersionConflict.
	UpdateTaxCode(ctx context.Context, by uuid.UUID, id uuid.UUID, change TaxCodeChange) (TaxCode, error)
	// TaxCodeRefs resolves Tax Code ids, active or not, with the rule each applies. Ids of no
	// Tax Code are absent from the result.
	TaxCodeRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]TaxCodeRef, error)
	// LockMappedAccount is the Account code is mapped to, inside the caller's tx and held FOR
	// SHARE until tx ends; false while nothing is mapped to it. A Posting effect reads with it which
	// Account its own Journal Entry used.
	LockMappedAccount(ctx context.Context, tx pgx.Tx, code AccountMappingCode) (uuid.UUID, bool, error)
	// LockTaxCodeRefs is TaxCodeRefs inside the caller's tx, keeping each Tax Code as it is
	// (FOR SHARE) until tx ends, so a check made on it cannot be undone meanwhile.
	LockTaxCodeRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]TaxCodeRef, error)
	// PeriodOpenOn reports whether the Fiscal Period holding date takes postings, as read inside tx.
	PeriodOpenOn(ctx context.Context, tx pgx.Tx, date time.Time) (bool, error)
	// ActiveTaxCodes lists the Tax Codes a new line may still choose, ordered by code.
	ActiveTaxCodes(ctx context.Context) ([]TaxCodeRef, error)
	// PaymentTerms lists the Payment Terms matching filter, ordered by name, one page at a time.
	PaymentTerms(ctx context.Context, filter PaymentTermFilter, page core.Page) (PaymentTermPage, error)
	// CreatePaymentTerm adds an active Payment Term on behalf of the User by.
	CreatePaymentTerm(ctx context.Context, by uuid.UUID, in NewPaymentTerm) (PaymentTerm, error)
	// UpdatePaymentTerm replaces a Payment Term, provided change.Version is still current;
	// otherwise it fails with ErrVersionConflict. Its Net N and discount change only while nothing
	// refers to it.
	UpdatePaymentTerm(ctx context.Context, by uuid.UUID, id uuid.UUID, change PaymentTermChange) (PaymentTerm, error)
	// PaymentTermRefs resolves Payment Term ids, active or not. Ids of no Payment Term are absent
	// from the result.
	PaymentTermRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]PaymentTermRef, error)
	// LockPaymentTermRefs is PaymentTermRefs inside the caller's tx, keeping each Payment Term as it
	// is (FOR SHARE) until tx ends, so a record choosing one cannot have it changed meanwhile.
	LockPaymentTermRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]PaymentTermRef, error)
	// ActivePaymentTerms lists the Payment Terms a record may still choose, ordered by name.
	ActivePaymentTerms(ctx context.Context) ([]PaymentTermRef, error)
	// CashAccounts lists the Cash Accounts matching filter, ordered by code, one page at a time,
	// each with its Account's balance today.
	CashAccounts(ctx context.Context, filter CashAccountFilter, page core.Page) (CashAccountPage, error)
	// CreateCashAccount adds an active Cash Account without overdraft on behalf of the User by.
	// Its code never changes afterwards.
	CreateCashAccount(ctx context.Context, by uuid.UUID, in NewCashAccount) (CashAccount, error)
	// UpdateCashAccount replaces everything on a Cash Account but its code, provided
	// change.Version is still current; otherwise it fails with ErrVersionConflict.
	UpdateCashAccount(ctx context.Context, by uuid.UUID, id uuid.UUID, change CashAccountChange) (CashAccount, error)
	// CashAccountRefs resolves Cash Account ids, active or not. Ids of no Cash Account are
	// absent from the result.
	CashAccountRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error)
	// LockCashAccountRefs is CashAccountRefs inside the caller's tx, keeping each Cash Account as
	// it is (FOR SHARE) until tx ends, so a check made on it cannot be undone meanwhile.
	LockCashAccountRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error)
	// LockCashAccountRefsForUpdate is LockCashAccountRefs holding each Cash Account FOR UPDATE instead,
	// as a document that takes money out of it must when it is posted: no other action on its balance
	// runs until tx ends, which CashBalanceViolations relies on. Never call it after LockCashAccountRefs
	// on the same Cash Account in the same tx, which two such callers would deadlock on.
	LockCashAccountRefsForUpdate(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error)
	// CashBalanceViolations is why a document of another module that adds change to the balance of
	// cash's Account on and after date, negative for money going out, may not be made: it would take
	// the balance below zero on that date or a later one, and the Cash Account may not overdraw. The
	// caller has cash locked FOR UPDATE in tx, which a Void already holds for the Cash Accounts of the
	// entry it reverses.
	CashBalanceViolations(ctx context.Context, tx pgx.Tx, cash CashAccountRef, date time.Time, change decimal.Decimal) ([]PostingViolation, error)
	// FeeAccounts lists the Accounts a transfer fee may be booked to: active Akun Detail Beban that no
	// Cash Account owns, by code.
	FeeAccounts(ctx context.Context) ([]AccountRef, error)
	// FeeAccountViolations is why, read in tx, accountID may not carry the fee of a payment or transfer:
	// it is not an expense Account, or it is a Cash Account's. Its being active and a leaf is left to the
	// Posting Engine.
	FeeAccountViolations(ctx context.Context, tx pgx.Tx, accountID uuid.UUID) ([]PostingViolation, error)
	// TransferFeeErrors is what a transfer fee must satisfy to be saved at all, read in tx: an Account
	// and a positive amount that exist together, and references that exist.
	TransferFeeErrors(ctx context.Context, tx pgx.Tx, fee TransferFee, currency Currency) ([]core.FieldError, error)
	// ActiveCashAccounts lists the Cash Accounts a new cash document may still choose, by code.
	ActiveCashAccounts(ctx context.Context) ([]CashAccountRef, error)
	// AllCashAccounts lists every Cash Account, inactive ones too, by code: what a list of cash
	// documents may be filtered by.
	AllCashAccounts(ctx context.Context) ([]CashAccountRef, error)
	// CashAccountCandidates lists the Accounts a Cash Account may take: active Akun Detail Aset
	// that no Cash Account owns and no Account Mapping uses, ordered by code.
	CashAccountCandidates(ctx context.Context) ([]AccountRef, error)
	// CashDisbursements is the Cash Disbursements (Kas Keluar), CashReceipts the Cash Receipts
	// (Kas Masuk): one shape, told apart by kind (ADR 0017).
	CashDisbursements() CashMovements
	CashReceipts() CashMovements
	// CashTransfers is the Cash Transfers (Transfer Kas/Bank): money from one Cash Account to
	// another, with an optional fee either side bears.
	CashTransfers() CashTransfers
	// BankReconciliations lists the Bank Reconciliations matching filter, latest statement first.
	BankReconciliations(ctx context.Context, filter BankReconciliationFilter, page core.Page) (BankReconciliationPage, error)
	// BankReconciliation reads one with its lines: a Draft as the ledger stands, a completed one
	// as it was completed.
	BankReconciliation(ctx context.Context, id uuid.UUID) (BankReconciliation, error)
	// CreateBankReconciliation starts the Draft of a Cash Account. A Cash Account has one Draft
	// at a time, and its statement date comes after its latest completed reconciliation.
	CreateBankReconciliation(ctx context.Context, by uuid.UUID, in NewBankReconciliation) (BankReconciliation, error)
	// UpdateBankReconciliation replaces the statement and the ticked lines of a Draft, provided
	// change.Version is still current; otherwise it fails with ErrVersionConflict.
	UpdateBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, change BankReconciliationChange) (BankReconciliation, error)
	// CompleteBankReconciliation completes a Draft, only when its difference is zero.
	CompleteBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (BankReconciliation, error)
	// ReopenBankReconciliation makes the latest completed reconciliation of a Cash Account its
	// Draft again, provided the Cash Account has no Draft.
	ReopenBankReconciliation(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (BankReconciliation, error)
	// CreateWithholdingCertificates writes, inside the caller's tx, the PENDING Withholding
	// Certificates (Bukti Potong) a posted Customer Payment makes: the Posting effect of ADR 0015.
	CreateWithholdingCertificates(ctx context.Context, tx pgx.Tx, certificates []NewWithholdingCertificate) error
	// ReceivedWithholdingCertificateNumbers locks, inside the caller's tx, every certificate of a
	// Customer Payment and answers the numbers of the RECEIVED ones, ordered: what refuses its void.
	ReceivedWithholdingCertificateNumbers(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) ([]string, error)
	// DeletePendingWithholdingCertificates deletes, inside the caller's tx, the PENDING certificates
	// of a Customer Payment: its Void effect.
	DeletePendingWithholdingCertificates(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) error
	// ReducedWithholdingCreditNoteNumbers locks, inside the caller's tx, every certificate of a Customer
	// Payment and answers the numbers of the POSTED Credit Notes that still hold something off them, ordered:
	// what refuses the void of the payment, whose certificates are not worth what they were.
	ReducedWithholdingCreditNoteNumbers(ctx context.Context, tx pgx.Tx, customerPaymentID uuid.UUID) ([]string, error)
	// CorrectedWithholdingNumbers locks, inside the caller's tx, the certificates a Credit Note corrected
	// and answers the numbers of those whose corrected Bukti Potong was recorded since, ordered: what
	// refuses its void.
	CorrectedWithholdingNumbers(ctx context.Context, tx pgx.Tx, creditNoteID uuid.UUID) ([]string, error)
	// RestoreWithholdingCertificates gives back, inside the caller's tx, what a Credit Note took off
	// certificates: their value, and RECEIVED for a CORRECTION_PENDING one nothing else asks to correct. It is
	// the Void effect of ReduceWithholdingCertificates.
	RestoreWithholdingCertificates(ctx context.Context, tx pgx.Tx, creditNoteID uuid.UUID) error
	// LockWithholdingCertificatesOfSale locks, inside the caller's tx, the certificates of a Sales Invoice and of
	// the Customer Deposits it deducts: what is read of them afterwards holds until tx ends.
	LockWithholdingCertificatesOfSale(ctx context.Context, tx pgx.Tx, invoiceID uuid.UUID, depositIDs []uuid.UUID) error
	// DepositWithholdings is, inside the caller's tx, what the certificates of each Customer Deposit still hold and
	// what each of the Credit Notes holds off them. A deposit with no certificate is not in it.
	DepositWithholdings(ctx context.Context, tx pgx.Tx, depositIDs, creditNoteIDs []uuid.UUID) (map[uuid.UUID]DepositWithholding, error)
	// ReduceWithholdingCertificates takes reduction off the certificates of a Sales Invoice and of its Customer Deposits,
	// newest first, inside the caller's tx and with them locked, and records what each lost for the Credit Note:
	// the Posting effect of a Credit Note over a withheld PPh 23. A RECEIVED certificate that lost value
	// becomes CORRECTION_PENDING; one not yet received stays PENDING; one that lost all keeps its row at 0.
	ReduceWithholdingCertificates(ctx context.Context, tx pgx.Tx, reduction WithholdingReduction) error
	// WithholdingCertificates lists the certificates matching filter, oldest receipt of money first.
	WithholdingCertificates(ctx context.Context, filter WithholdingCertificateFilter, page core.Page) (WithholdingCertificatePage, error)
	// ReceiveWithholdingCertificates records one Bukti Potong number and date on PENDING
	// certificates of one Customer, all or none (Terima Bukti Potong). It does not journal.
	ReceiveWithholdingCertificates(ctx context.Context, by uuid.UUID, ids []uuid.UUID, receipt WithholdingReceipt) ([]WithholdingCertificate, error)
	// ReceiveWithholdingCorrections records the number and date of the corrected Bukti Potong on
	// CORRECTION_PENDING certificates of one Customer, all or none (Terima Bukti Potong pembetulan): they
	// become RECEIVED and their old numbers are kept as history. It does not journal.
	ReceiveWithholdingCorrections(ctx context.Context, by uuid.UUID, ids []uuid.UUID, receipt WithholdingReceipt) ([]WithholdingCertificate, error)
	// CancelWithholdingReceipt returns RECEIVED certificates to PENDING, all or none (Batalkan
	// penerimaan).
	CancelWithholdingReceipt(ctx context.Context, ids []uuid.UUID) ([]WithholdingCertificate, error)
	// UnreceivedWithholdingCertificates is the PENDING and CORRECTION_PENDING certificates per Customer with their age on asOf.
	UnreceivedWithholdingCertificates(ctx context.Context, asOf time.Time) (UnreceivedWithholdingCertificates, error)
	// DocumentCurrency reads, inside the caller's tx, the currency every Source Document (and
	// the Closing Entry) is written in and the rate it is written at.
	DocumentCurrency(ctx context.Context, tx pgx.Tx) (DocumentCurrency, error)
	// PostingAccountRefs resolves Account ids another module names, with whether each may be
	// posted to now. Ids of no Account are absent from the result.
	PostingAccountRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]PostingAccountRef, error)
	// LockPostingAccountRefs is PostingAccountRefs inside the caller's tx, keeping each Account
	// as it is (FOR SHARE) until tx ends, so a check made on it cannot be undone meanwhile.
	LockPostingAccountRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]PostingAccountRef, error)
	// AccountHoldings says what each of the Accounts is set aside for, for the Accounts that are.
	AccountHoldings(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]AccountHolding, error)
	// LockAccountHoldings is AccountHoldings in tx, holding the mappings until it ends.
	LockAccountHoldings(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]AccountHolding, error)
	// ActiveLeafAccounts lists the active Akun Detail of accountType, ordered by code, e.g. the
	// Revenue Accounts an Item may sell to.
	ActiveLeafAccounts(ctx context.Context, accountType AccountType) ([]AccountRef, error)
	// FiscalYears lists Fiscal Years newest first, each with its twelve Fiscal Periods.
	FiscalYears(ctx context.Context, page core.Page) (FiscalYearPage, error)
	// CreateFiscalYear adds the Fiscal Year whose first month falls in startYear, with its
	// twelve OPEN Fiscal Periods. The first Fiscal Year may start in any year; every later
	// one must follow the last without a gap.
	CreateFiscalYear(ctx context.Context, by uuid.UUID, startYear int) (FiscalYear, error)
	// CloseFiscalPeriod closes the earliest OPEN Fiscal Period, provided version is still
	// its current version.
	CloseFiscalPeriod(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (FiscalPeriod, error)
	// FiscalPeriodCloseWarnings is what is worth knowing before closing the Fiscal Period id. Only
	// the Diajukan documents it counts hold the close back, which CloseFiscalPeriod itself refuses.
	// ErrFiscalPeriodNotFound if none.
	FiscalPeriodCloseWarnings(ctx context.Context, id uuid.UUID) ([]CloseWarning, error)
	// ReopenFiscalPeriod reopens the latest CLOSED Fiscal Period, provided version is still
	// its current version.
	ReopenFiscalPeriod(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (FiscalPeriod, error)
	// ManualJournals are the Jurnal Umum.
	ManualJournals() ManualJournals

	// DocumentTrail reads the Users and Journal Entries record names inside the caller's tx, the
	// snapshot its Source Document is read in, so the trail always matches the document's status.
	DocumentTrail(ctx context.Context, tx pgx.Tx, record DocumentTrailRecord) (DocumentTrail, error)

	// JournalEntry reads a committed Journal Entry with its lines; ErrJournalEntryNotFound
	// if none has id, as after the post that wrote it rolled back.
	JournalEntry(ctx context.Context, id uuid.UUID) (JournalEntry, error)

	// GeneralLedger is the Buku Besar: one page of an Account's lines in a range, each with
	// its running balance from the opening balance before the range.
	GeneralLedger(ctx context.Context, filter GeneralLedgerFilter, page core.Page) (GeneralLedger, error)
	// GeneralLedgerAll is the whole Buku Besar of filter, without pages, in one snapshot: write
	// gets the ledger without Items, then every line in order, for as long as it reads them.
	GeneralLedgerAll(ctx context.Context, filter GeneralLedgerFilter, write func(GeneralLedger, iter.Seq2[GeneralLedgerLine, error]) error) error
	GeneralLedgerOptions(ctx context.Context) (GeneralLedgerOptions, error)
	// TrialBalance is the Neraca Saldo of a range. Without closing entries yet, Pendapatan and
	// Beban balances run on from the very first line rather than from each Fiscal Year. It,
	// ProfitAndLoss, BalanceSheet and CashFlow each read the books in one snapshot, so every column of a
	// report, and the export built from it, shows one state of the ledger.
	TrialBalance(ctx context.Context, r ReportRange) (TrialBalance, error)
	// ProfitAndLoss is the Laba Rugi by function for filter: Report Lines with their Accounts,
	// the Unmapped rows, and the subtotals.
	ProfitAndLoss(ctx context.Context, filter ProfitAndLossFilter) (ProfitAndLoss, error)
	// BalanceSheet is the Neraca on one day, with Laba Tahun Berjalan and the profit not yet
	// closed, so it always balances.
	BalanceSheet(ctx context.Context, filter BalanceSheetFilter) (BalanceSheet, error)
	// CashFlow is the Laporan Arus Kas by the direct method, ending on the Neraca's Kas dan setara
	// kas of the last date of the range.
	CashFlow(ctx context.Context, filter CashFlowFilter) (CashFlow, error)
	// VATReport is the Laporan PPN of the Masa Pajak month falls in.
	VATReport(ctx context.Context, month time.Time) (VATReport, error)
}

// AccountType decides an Account's normal balance. A child always has its parent's type.
type AccountType string

const (
	AccountTypeAsset     AccountType = "ASSET"
	AccountTypeLiability AccountType = "LIABILITY"
	AccountTypeEquity    AccountType = "EQUITY"
	AccountTypeRevenue   AccountType = "REVENUE"
	AccountTypeExpense   AccountType = "EXPENSE"
)

type Account struct {
	ID   uuid.UUID
	Code string
	Name string
	Type AccountType
	// ParentID is nil for a root Account.
	ParentID *uuid.UUID
	// IsPostable marks a leaf, the only kind of Account a journal may post to; a header
	// (false) only groups its children.
	IsPostable           bool
	IsActive             bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
	ReportLine           *ReportLineCode
	// Version is the optimistic-locking token a change must send back.
	Version   int32
	UpdatedAt time.Time
	UpdatedBy core.UserRef
}

type AccountNode struct {
	Account  Account
	Children []AccountNode
}

type NewAccount struct {
	Code                 string
	Name                 string
	Type                 AccountType
	ParentID             *uuid.UUID
	IsPostable           bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
	ReportLine           *ReportLineCode
}

// AccountChange is every editable field of an Account; the change replaces all of them.
type AccountChange struct {
	Code                 string
	Name                 string
	Type                 AccountType
	ParentID             *uuid.UUID
	IsPostable           bool
	IsActive             bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
	ReportLine           *ReportLineCode
	Version              int
}

// FiscalPeriodStatus says whether a Fiscal Period still accepts postings.
type FiscalPeriodStatus string

const (
	FiscalPeriodOpen   FiscalPeriodStatus = "OPEN"
	FiscalPeriodClosed FiscalPeriodStatus = "CLOSED"
)

type FiscalYear struct {
	ID   uuid.UUID
	Name string
	// StartDate and EndDate are calendar dates, at midnight UTC.
	StartDate time.Time
	EndDate   time.Time
	Periods   []FiscalPeriod
	// ClosingEntryNumbers are the Closing Entries posted for the year, oldest first.
	ClosingEntryNumbers []string
}

// CloseWarningKind is what a warning of closing a Fiscal Period is about.
type CloseWarningKind string

const (
	// CloseWarningSubmittedDocuments counts the Diajukan documents of one kind dated in the period,
	// which the close refuses over.
	CloseWarningSubmittedDocuments CloseWarningKind = "SUBMITTED_DOCUMENTS"
	// CloseWarningDraftDocuments counts the Draf of one kind dated in the period.
	CloseWarningDraftDocuments CloseWarningKind = "DRAFT_DOCUMENTS"
	// CloseWarningMissingTaxInvoices counts the posted documents of one kind dated in the period
	// whose Faktur Pajak is not recorded.
	CloseWarningMissingTaxInvoices CloseWarningKind = "MISSING_TAX_INVOICES"
	// CloseWarningUnreversedJournals counts the Manual Journals Belum dibalik dated before the period.
	CloseWarningUnreversedJournals CloseWarningKind = "UNREVERSED_JOURNALS"
)

// CloseWarning is one kind of warning and how many it is about, never 0.
type CloseWarning struct {
	Kind CloseWarningKind
	// DocumentType is the kind of Source Document counted; empty for the unreversed journals.
	DocumentType JournalSourceType
	Count        int64
}

type FiscalPeriod struct {
	ID        uuid.UUID
	StartDate time.Time
	EndDate   time.Time
	Status    FiscalPeriodStatus
	Version   int32
	// LastClosed and LastReopened are nil until the period is first closed or reopened.
	LastClosed   *StatusChange
	LastReopened *StatusChange
}

// StatusChange records who changed a status, and when.
type StatusChange struct {
	At time.Time
	By core.UserRef
}

type FiscalYearPage struct {
	Items []FiscalYear
	Total int64
	// ClosablePeriod and ReopenablePeriod are the only periods that may change status, on
	// whichever page they are; nil when none may.
	ClosablePeriod   *uuid.UUID
	ReopenablePeriod *uuid.UUID
	// NextStartYear is the year the next Fiscal Year must start in; nil before the first.
	NextStartYear *int
}

// JournalSide is which side of the ledger a line's positive amount goes to (ADR 0007).
type JournalSide string

const (
	JournalSideDebit  JournalSide = "DEBIT"
	JournalSideCredit JournalSide = "CREDIT"
)

// Currency is an ISO 4217 currency with its minor unit: how many decimals an amount in it
// may carry.
type Currency struct {
	Code      string
	MinorUnit int
}

// Format is amount in the currency as a message to a User writes it (core.FormatAmount).
func (c Currency) Format(amount decimal.Decimal) string {
	return core.FormatAmount(amount, c.MinorUnit)
}

// TaxDecimals is how many decimals a document's DPP Nilai Lain, PPN and PPh 23 hold: none in rupiah, which
// Faktur Pajak and Bukti Potong round to whole rupiah, half up (PER-11/PJ/2025 Pasal 129), and the minor unit
// in any other currency (ADR 0022).
func (c Currency) TaxDecimals() int32 {
	if c.Code == "IDR" {
		return 0
	}
	return int32(c.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
}

// DocumentCurrency is the currency a Source Document is written in, with its rate to the Base
// Currency.
type DocumentCurrency struct {
	Currency
	ExchangeRate decimal.Decimal
}

// AccountRef identifies an Account where a journal line names it.
type AccountRef struct {
	ID   uuid.UUID
	Code string
	Name string
}

// ManualJournalDraft is everything a User writes on a Manual Journal; saving it replaces
// the header and all lines. An empty ExternalReference or Memo means none.
type ManualJournalDraft struct {
	JournalDate       time.Time
	Description       string
	ExternalReference string
	// ReverseNextMonth marks it Perlu dibalik bulan berikutnya, which only reminds.
	ReverseNextMonth bool
	Lines            []ManualJournalDraftLine
}

type ManualJournalDraftLine struct {
	// AccountID is uuid.Nil and Amount invalid while the line has none yet (ADR 0019).
	AccountID    uuid.UUID
	Side         JournalSide
	Amount       decimal.NullDecimal
	CostCenterID *uuid.UUID
	Memo         string
}

type ManualJournal struct {
	ID        uuid.UUID
	DraftCode string
	// Number is the official number, nil until the journal is POSTED.
	Number            *string
	JournalDate       time.Time
	Description       string
	ExternalReference string
	ReverseNextMonth  bool
	// ReversalMarkRemoved is who took the mark off it once posted, and when; nil otherwise.
	ReversalMarkRemoved *ReversalMarkRemoval
	Status              DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState ApprovalState
	Currency      Currency
	ExchangeRate  decimal.Decimal
	Lines         []ManualJournalLine
	// Provisional says a DRAFT is not complete yet, so its totals are those of its complete lines.
	Provisional bool
	TotalDebit  decimal.Decimal
	TotalCredit decimal.Decimal
	Version     int32
	Trail       DocumentTrail
	// Reverses is the journal this one is the accrual reversal of; nil otherwise.
	Reverses *ManualJournalLink
	// Reversals are the accrual reversals made of this journal, voided ones too, in the order they
	// were made; at most one of them is not VOIDED.
	Reversals []ManualJournalLink
}

// ReversalMarkRemoval records that the mark Perlu dibalik bulan berikutnya was removed.
type ReversalMarkRemoval struct {
	At time.Time
	By core.UserRef
}

// ManualJournalLink names another Manual Journal tied to one by an accrual reversal.
type ManualJournalLink struct {
	ID          uuid.UUID
	DraftCode   string
	Number      *string
	JournalDate time.Time
	Status      DocumentStatus
}

// Code is its official number, or its temporary code until it is posted.
func (l ManualJournalLink) Code() string {
	return NumberOr(l.Number, l.DraftCode)
}

// AccrualReversalExistsError refuses a second accrual reversal of a journal, naming the one that
// is not VOIDED.
type AccrualReversalExistsError struct {
	ID   uuid.UUID
	Code string
}

func (e *AccrualReversalExistsError) Error() string {
	return "jurnal ini sudah punya pembalikan " + e.Code
}

// JournalSourceType names the kind of source document a Journal Entry was posted from.
type JournalSourceType string

const (
	JournalSourceManualJournal JournalSourceType = "MANUAL_JOURNAL"
	// JournalSourceClosingEntry is a Closing Entry (ADR 0010): the Neraca leaves out those of
	// the Fiscal Year it reports.
	JournalSourceClosingEntry JournalSourceType = "CLOSING_ENTRY"
)

// JournalEntryKind tells a source document's own entry from the one reversing it.
type JournalEntryKind string

const (
	JournalEntryOriginal JournalEntryKind = "ORIGINAL"
	JournalEntryReversal JournalEntryKind = "REVERSAL"
)

// JournalEntry is a ledger record, final from the moment the Posting Engine writes it. It
// has no number of its own: it carries its source document's.
type JournalEntry struct {
	ID           uuid.UUID
	EntryDate    time.Time
	Kind         JournalEntryKind
	SourceType   JournalSourceType
	SourceID     uuid.UUID
	SourceNumber string
	Description  string
	// ReversesJournalEntryID is the entry a REVERSAL undoes; nil on an ORIGINAL.
	ReversesJournalEntryID *uuid.UUID
	Lines                  []JournalEntryLine
	CreatedAt              time.Time
	CreatedBy              core.UserRef
}

type JournalEntryLine struct {
	Account      AccountRef
	Side         JournalSide
	CurrencyCode string
	ExchangeRate decimal.Decimal
	AmountTx     decimal.Decimal
	// AmountBase is AmountTx in the Base Currency, as the Posting Engine worked it out.
	AmountBase decimal.Decimal
	CostCenter *core.CostCenterRef
	Memo       string
}

type ManualJournalLine struct {
	// Account is the zero value and Amount invalid on a line without one, which only a DRAFT has.
	Account     AccountRef
	AccountType AccountType
	Side        JournalSide
	Amount      decimal.NullDecimal
	CostCenter  *core.CostCenterRef
	Memo        string
	// Incomplete says the line lacks an Account or an Amount, so it is in no total.
	Incomplete bool
}

// ManualJournalSummary is a Manual Journal as a list shows it, without its lines.
type ManualJournalSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned bool
	// Provisional says a DRAFT is not complete yet, so its totals are those of its complete lines.
	Provisional       bool
	ID                uuid.UUID
	DraftCode         string
	Number            *string
	JournalDate       time.Time
	Description       string
	ExternalReference string
	Status            DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState ApprovalState
	Currency      Currency
	TotalDebit    decimal.Decimal
	TotalCredit   decimal.Decimal
}

var manualJournalSortKeys = []string{"code", "date", "total"}

// manualJournalQueues are those of a Diajukan journal, and Belum dibalik.
var manualJournalQueues = append(slices.Clone(UnowedQueues), QueueUnreversed)

// ManualJournalFilter keeps only journals with Status, dated from DateFrom to DateTo
// inclusive; a nil field does not filter.
type ManualJournalFilter struct {
	Own      OwnFilter
	Status   *DocumentStatus
	DateFrom *time.Time
	DateTo   *time.Time
	// Search keeps those whose number, draft code, description, external reference, or a memo holds it,
	// or whose total debit it writes. While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *DocumentQueue
	// Sort is one of manualJournalSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

type ManualJournalPage struct {
	Items   []ManualJournalSummary
	Total   int64
	Summary ListSummary
}

// ManualJournalFormOptions are the Base Currency, the Accounts a line may post to (active
// leaves) and the Cost Centers it may name (active), both ordered by code.
type ManualJournalFormOptions struct {
	Currency    Currency
	Accounts    []AccountRef
	CostCenters []core.CostCenterRef
}

var (
	ErrManualJournalNotFound = core.NotFound("jurnal umum tidak ditemukan")
	ErrJournalEntryNotFound  = core.NotFound("entri jurnal tidak ditemukan")
	// ErrJournalEntryAlreadyReversed and ErrJournalEntryIsReversal: an entry is reversed at
	// most once, and a Reversing Journal Entry itself never.
	ErrJournalEntryAlreadyReversed = errors.New("entri jurnal ini sudah dibalik")
	ErrJournalEntryIsReversal      = errors.New("jurnal pembalik tidak dapat dibalik")
	ErrAccountNotFound             = core.NotFound("akun tidak ditemukan")
	ErrFiscalPeriodNotFound        = core.NotFound("periode fiskal tidak ditemukan")
	// CLOSED periods always run unbroken from the very first period, so only the period
	// right after that run can be closed, and only its last period reopened.
	ErrCloseOutOfOrder  = errors.New("hanya Periode Fiskal Terbuka yang paling awal yang dapat ditutup")
	ErrReopenOutOfOrder = errors.New("hanya Periode Fiskal Ditutup yang paling akhir yang dapat dibuka kembali")
	// ErrVersionConflict is core's, so every module's conflict maps to VERSION_CONFLICT alike.
	ErrVersionConflict = core.ErrVersionConflict
)

// FiscalPeriodHasPendingDocumentsError refuses to close a Fiscal Period that still holds
// documents waiting to be posted on a date in it: once CLOSED, the period would refuse them.
// Documents lists each kind still pending, Manual Journals first, then in the order New was
// given the Source Documents.
type FiscalPeriodHasPendingDocumentsError struct {
	Documents []PendingDocuments
}

func (e *FiscalPeriodHasPendingDocumentsError) Error() string {
	counts := make([]string, 0, len(e.Documents))
	for _, d := range e.Documents {
		counts = append(counts, fmt.Sprintf("%d %s", d.Count, d.Label))
	}
	return fmt.Sprintf("Periode Fiskal masih memuat %s berstatus Diajukan; posting atau kembalikan ke Draf dulu", joinIndonesian(counts))
}

// joinIndonesian lists items as "a", "a dan b" or "a, b dan c".
func joinIndonesian(items []string) string {
	if len(items) <= 1 {
		return strings.Join(items, "")
	}
	return strings.Join(items[:len(items)-1], ", ") + " dan " + items[len(items)-1]
}

// PendingDocuments is how many documents of one kind are SUBMITTED, waiting to be posted.
type PendingDocuments struct {
	DocumentType JournalSourceType
	// Label is SourceDocument.Label of the kind.
	Label string
	Count int64
}

// AccountFilter narrows the Chart of Accounts tree. The zero value keeps every Account.
type AccountFilter struct {
	// Unmapped keeps only Akun Detail without a Report Line, with the headers above them.
	Unmapped bool
}
