package core

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

// DocumentType names a kind of document that gets official numbers from a Document Sequence.
type DocumentType string

const (
	DocumentTypeManualJournal   DocumentType = "MANUAL_JOURNAL"
	DocumentTypeClosingEntry    DocumentType = "CLOSING_ENTRY"
	DocumentTypeSalesInvoice    DocumentType = "SALES_INVOICE"
	DocumentTypeCustomerDeposit DocumentType = "CUSTOMER_DEPOSIT"
	// DocumentTypeOpeningReceivable is numbered by a global sequence of its own, counted again
	// every year, not that of the Sales Invoice.
	DocumentTypeOpeningReceivable DocumentType = "OPENING_RECEIVABLE"
	// DocumentTypeCashDisbursement is numbered per Cash Account (ScopedNumbering), not globally.
	DocumentTypeCashDisbursement DocumentType = "CASH_DISBURSEMENT"
	// DocumentTypeCashReceipt is numbered per Cash Account (ScopedNumbering), not globally.
	DocumentTypeCashReceipt DocumentType = "CASH_RECEIPT"
	// DocumentTypeCashTransfer is numbered per source Cash Account (ScopedNumbering), not globally.
	DocumentTypeCashTransfer DocumentType = "CASH_TRANSFER"
	// DocumentTypeCustomerPayment is numbered per Cash Account (ScopedNumbering), not globally.
	DocumentTypeCustomerPayment DocumentType = "CUSTOMER_PAYMENT"
	// DocumentTypeCreditNote is numbered by a global sequence of its own, counted again every month.
	DocumentTypeCreditNote DocumentType = "CREDIT_NOTE"
	// DocumentTypeCustomerRefund is numbered per Cash Account (ScopedNumbering), not globally.
	DocumentTypeCustomerRefund DocumentType = "CUSTOMER_REFUND"
	// DocumentTypeAPBill is numbered by a global sequence of its own, counted again every month.
	DocumentTypeAPBill DocumentType = "AP_BILL"
	// DocumentTypeVendorDeposit is numbered by a global sequence of its own, counted again every
	// month.
	DocumentTypeVendorDeposit DocumentType = "VENDOR_DEPOSIT"
	// DocumentTypeVendorPayment is numbered per Cash Account (ScopedNumbering), not globally.
	DocumentTypeVendorPayment DocumentType = "VENDOR_PAYMENT"
	// DocumentTypeOpeningPayable is numbered globally and counted again each year.
	DocumentTypeOpeningPayable DocumentType = "OPENING_PAYABLE"
	// DocumentTypeInvoiceHandover is numbered globally and counted again every month. An Invoice
	// Handover is no Source Document, and takes its number when it is created.
	DocumentTypeInvoiceHandover DocumentType = "INVOICE_HANDOVER"
)

// ResetRule is when a Document Sequence's counter starts from 1 again, by the calendar of the
// document's own date.
type ResetRule string

const (
	ResetNever   ResetRule = "NEVER"
	ResetYearly  ResetRule = "YEARLY"
	ResetMonthly ResetRule = "MONTHLY"
)

// ScopeCodeToken stands for the code of a DocumentScope in a SequenceTemplate's Format.
const ScopeCodeToken = "{kode}"

// SequenceTemplate is the format and reset rule a Document Sequence of one scope is created
// with the first time it numbers a document. Format holds ScopeCodeToken, so the numbers of
// two scopes never read alike, and exactly one {SEQ:n}.
type SequenceTemplate struct {
	Format    string
	ResetRule ResetRule
}

// DocumentScope is whom a Document Sequence numbers for, e.g. a Cash Account: its id keys the
// sequence and its code, which never changes, reads in the numbers.
type DocumentScope struct {
	ID   uuid.UUID
	Code string
}

// ScopedNumbering asks for the next number of a document type counted per scope.
type ScopedNumbering struct {
	Type     DocumentType
	Scope    DocumentScope
	Template SequenceTemplate
}

// ErrDocumentSequenceMissing means no Document Sequence is set up for a document type.
var ErrDocumentSequenceMissing = errors.New("document sequence missing")

// sequenceToken is {SEQ:n}, the counter padded to n digits.
var sequenceToken = regexp.MustCompile(`\{SEQ:([1-9])\}`)

// Validate says what makes t unfit to create a scope's Document Sequence from.
func (t SequenceTemplate) Validate() error {
	if len(sequenceToken.FindAllString(t.Format, -1)) != 1 || strings.Count(t.Format, "{SEQ:") != 1 {
		return fmt.Errorf("format %q needs exactly one {SEQ:n}, n from 1 to 9", t.Format)
	}
	if !strings.Contains(t.Format, ScopeCodeToken) {
		return fmt.Errorf("format %q lacks %s: the numbers of two scopes would read alike", t.Format, ScopeCodeToken)
	}
	switch t.ResetRule {
	case ResetNever, ResetYearly, ResetMonthly:
		return nil
	}
	return fmt.Errorf("reset rule %q is none of NEVER, YEARLY, MONTHLY", t.ResetRule)
}

func (s *service) NextDocumentNumber(ctx context.Context, tx pgx.Tx, documentType DocumentType, documentDate time.Time) (string, error) {
	return s.nextNumber(ctx, tx, documentType, "", documentDate)
}

func (s *service) NextScopedDocumentNumber(ctx context.Context, tx pgx.Tx, numbering ScopedNumbering, documentDate time.Time) (string, error) {
	scope := numbering.Scope
	if scope.ID == uuid.Nil || scope.Code == "" || strings.ContainsAny(scope.Code, "{}") {
		return "", fmt.Errorf("number %s: scope %q (%s) needs an id and a code without braces", numbering.Type, scope.Code, scope.ID)
	}
	if err := numbering.Template.Validate(); err != nil {
		return "", fmt.Errorf("number %s: template: %w", numbering.Type, err)
	}
	scopeKey := scope.ID.String()
	err := s.q.WithTx(tx).CreateDocumentSequence(ctx, store.CreateDocumentSequenceParams{
		DocumentType: string(numbering.Type),
		ScopeKey:     scopeKey,
		Format:       strings.ReplaceAll(numbering.Template.Format, ScopeCodeToken, scope.Code),
		ResetRule:    string(numbering.Template.ResetRule),
	})
	if err != nil {
		return "", fmt.Errorf("create document sequence %s of %s: %w", numbering.Type, scopeKey, err)
	}
	return s.nextNumber(ctx, tx, numbering.Type, scopeKey, documentDate)
}

// nextNumber leaves the Document Sequence of documentType and scopeKey (” for a type with
// one sequence) locked until tx ends.
func (s *service) nextNumber(ctx context.Context, tx pgx.Tx, documentType DocumentType, scopeKey string, documentDate time.Time) (string, error) {
	q := s.q.WithTx(tx)
	sequence, err := q.LockDocumentSequence(ctx, store.LockDocumentSequenceParams{DocumentType: string(documentType), ScopeKey: scopeKey})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("%w: %s %q", ErrDocumentSequenceMissing, documentType, scopeKey)
	}
	if err != nil {
		return "", fmt.Errorf("lock document sequence %s %q: %w", documentType, scopeKey, err)
	}
	value, err := q.NextDocumentSequenceValue(ctx, store.NextDocumentSequenceValueParams{
		DocumentType: string(documentType),
		ScopeKey:     scopeKey,
		PeriodKey:    resetPeriod(sequence.ResetRule, documentDate),
	})
	if err != nil {
		return "", fmt.Errorf("advance document sequence %s %q: %w", documentType, scopeKey, err)
	}
	return documentNumber(sequence.Format, documentDate, int(value)), nil
}

// resetPeriod is the calendar period of date whose numbers count from 1 again.
func resetPeriod(rule string, date time.Time) string {
	switch ResetRule(rule) {
	case ResetYearly:
		return date.Format("2006")
	case ResetMonthly:
		return date.Format("2006-01")
	}
	return ""
}

// documentNumber fills format's tokens for the document dated date that is number value in
// its reset period.
func documentNumber(format string, date time.Time, value int) string {
	number := strings.NewReplacer("{YYYY}", date.Format("2006"), "{MM}", date.Format("01")).Replace(format)
	return sequenceToken.ReplaceAllStringFunc(number, func(token string) string {
		width, _ := strconv.Atoi(sequenceToken.FindStringSubmatch(token)[1])
		return fmt.Sprintf("%0*d", width, value)
	})
}
