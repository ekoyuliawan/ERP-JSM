package core

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

// DocumentType names a kind of document that gets official numbers from a Document Sequence.
type DocumentType string

const (
	DocumentTypeManualJournal DocumentType = "MANUAL_JOURNAL"
	DocumentTypeClosingEntry  DocumentType = "CLOSING_ENTRY"
	DocumentTypeSalesInvoice  DocumentType = "SALES_INVOICE"
)

// ErrDocumentSequenceMissing means no Document Sequence is set up for a document type.
var ErrDocumentSequenceMissing = errors.New("document sequence missing")

// sequenceToken is {SEQ:n}, the counter padded to n digits.
var sequenceToken = regexp.MustCompile(`\{SEQ:([1-9])\}`)

func (s *service) NextDocumentNumber(ctx context.Context, tx pgx.Tx, documentType DocumentType, documentDate time.Time) (string, error) {
	q := s.q.WithTx(tx)
	sequence, err := q.LockDocumentSequence(ctx, string(documentType))
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("%w: %s", ErrDocumentSequenceMissing, documentType)
	}
	if err != nil {
		return "", fmt.Errorf("lock document sequence %s: %w", documentType, err)
	}
	value, err := q.NextDocumentSequenceValue(ctx, store.NextDocumentSequenceValueParams{
		DocumentType: string(documentType),
		PeriodKey:    resetPeriod(sequence.ResetRule, documentDate),
	})
	if err != nil {
		return "", fmt.Errorf("advance document sequence %s: %w", documentType, err)
	}
	return documentNumber(sequence.Format, documentDate, int(value)), nil
}

// resetPeriod is the calendar period of date whose numbers count from 1 again.
func resetPeriod(rule string, date time.Time) string {
	switch rule {
	case "YEARLY":
		return date.Format("2006")
	case "MONTHLY":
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
