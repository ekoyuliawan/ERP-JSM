package finance

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// DocumentQueue is one kind of work waiting in a list of documents that are owed.
type DocumentQueue string

const (
	// QueueOpen holds the POSTED documents with a Sisa, partly settled ones among them.
	QueueOpen DocumentQueue = "OPEN"
	// QueueOverdue holds those of QueueOpen due before today.
	QueueOverdue DocumentQueue = "OVERDUE"
	// QueueAwaitingApproval holds the SUBMITTED documents that wait for their Approval, of a kind
	// that needs one.
	QueueAwaitingApproval DocumentQueue = "AWAITING_APPROVAL"
	// QueueSubmitted holds the SUBMITTED documents that may be posted.
	QueueSubmitted    DocumentQueue = "SUBMITTED"
	QueueNoTaxInvoice DocumentQueue = "NO_TAX_INVOICE"
	// QueueUnreversed holds the Manual Journals Belum dibalik; no other list has it.
	QueueUnreversed DocumentQueue = "UNREVERSED"
)

// DocumentQueues are every queue of a list of documents that are owed, in the order it shows them.
var DocumentQueues = []DocumentQueue{QueueOpen, QueueOverdue, QueueAwaitingApproval, QueueSubmitted, QueueNoTaxInvoice}

// UnowedQueues are the queues of a list whose documents are not owed: the two a Diajukan one waits in.
var UnowedQueues = []DocumentQueue{QueueAwaitingApproval, QueueSubmitted}

// ListSummary is what a list of documents that are owed adds up over every page of its filters.
type ListSummary struct {
	// Queues count the documents of each queue, whichever queue is shown.
	All, Open, Overdue, Submitted, NoTaxInvoice int64
	// AwaitingApproval counts QueueAwaitingApproval, which the list has only when ApprovalRequired.
	ApprovalRequired bool
	AwaitingApproval int64
	// Unreversed counts QueueUnreversed, which only the list of Manual Journals has.
	Unreversed *int64
	// Posted, Total and Outstanding are of the POSTED documents of the queue shown.
	Posted             int64
	Total, Outstanding decimal.Decimal
}

// Shown is how many documents the queue shown holds, on every page.
func (s ListSummary) Shown(queue *DocumentQueue) int64 {
	if queue == nil {
		return s.All
	}
	switch *queue {
	case QueueOpen:
		return s.Open
	case QueueOverdue:
		return s.Overdue
	case QueueAwaitingApproval:
		return s.AwaitingApproval
	case QueueSubmitted:
		return s.Submitted
	case QueueNoTaxInvoice:
		return s.NoTaxInvoice
	case QueueUnreversed:
		if s.Unreversed != nil {
			return *s.Unreversed
		}
	}
	return s.All
}

// CheckListOrder rejects a queue the list does not have, and a sort that is not one of keys, ascending,
// or with "-" before it, descending; an empty sort is the list's own order.
func CheckListOrder(queue *DocumentQueue, queues []DocumentQueue, sort string, keys ...string) error {
	var fields []core.FieldError
	if queue != nil && !slices.Contains(queues, *queue) {
		names := make([]string, len(queues))
		for i, q := range queues {
			names[i] = string(q)
		}
		fields = append(fields, core.FieldError{Field: "queue", Message: "harus " + strings.Join(names, ", ")})
	}
	var unsorted *core.ValidationError
	if errors.As(core.CheckSort(sort, keys), &unsorted) {
		fields = append(fields, unsorted.Fields...)
	}
	if len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

// DaysOverdue is how many days past due a POSTED document with a Sisa is on today; nil for any other.
func DaysOverdue(status DocumentStatus, outstanding decimal.Decimal, due, today time.Time) *int {
	if status != DocumentPosted || !outstanding.IsPositive() {
		return nil
	}
	days, _ := Age(due, today)
	if days <= 0 {
		return nil
	}
	return &days
}

// A whole amount as a User types it: digits, or digits in thousands set apart by dots, and after a
// comma its decimals.
var typedAmount = regexp.MustCompile(`^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,4})?$`)

// Search is what a word searched in a list of documents matches: its texts, by an ILIKE pattern in
// which every character stands for itself, and its Total, when the word writes an amount. Both are
// empty for a blank word.
func Search(word string) (pattern *string, amount decimal.NullDecimal) {
	escaped := db.SearchPattern(word)
	if escaped == nil {
		return nil, decimal.NullDecimal{}
	}
	like := "%" + *escaped + "%"
	word = strings.TrimSpace(word)
	// Longer than any column of money holds, a number is none and would fail the query.
	if typedAmount.MatchString(word) && len(word) <= 20 {
		plain := strings.ReplaceAll(strings.ReplaceAll(word, ".", ""), ",", ".")
		if d, err := decimal.NewFromString(plain); err == nil {
			amount = decimal.NewNullDecimal(d)
		}
	}
	return &like, amount
}

// FoundDocument is one document a search finds, whichever module keeps it.
type FoundDocument struct {
	Type core.DocumentType
	ID   uuid.UUID
	// Code is its number, or its draft code while it has none.
	Code string
	// Subject is the party it is with, or what it says it is; empty when it has no one party.
	Subject  string
	Date     time.Time
	Total    decimal.Decimal
	Currency Currency
	Voided   bool
}

// FoundDocuments is what a search finds of one kind: the latest of them, and how many match.
type FoundDocuments struct {
	Type  core.DocumentType
	Count int64
	Items []FoundDocument
}

// FoundIn is what the first page of a kind's searched list found, its rows described by found.
func FoundIn[Item any](docType core.DocumentType, total int64, items []Item, found func(Item) FoundDocument) FoundDocuments {
	out := FoundDocuments{Type: docType, Count: total, Items: make([]FoundDocument, len(items))}
	for i, item := range items {
		out.Items[i] = found(item)
		out.Items[i].Type = docType
	}
	return out
}

// DocumentFinder searches the list of one kind of document.
type DocumentFinder func(ctx context.Context, word string, page core.Page) (FoundDocuments, error)

// FindAmong searches, in the order of types, each kind that finders has; the rest belong elsewhere.
func FindAmong(
	ctx context.Context, finders map[core.DocumentType]DocumentFinder, word string, types []core.DocumentType, limit int,
) ([]FoundDocuments, error) {
	var found []FoundDocuments
	for _, docType := range types {
		find, ok := finders[docType]
		if !ok {
			continue
		}
		documents, err := find(ctx, word, core.Page{Number: 1, Size: limit})
		if err != nil {
			return nil, fmt.Errorf("find %s: %w", docType, err)
		}
		found = append(found, documents)
	}
	return found, nil
}

// NumberOr is the number of a document, or its draft code while it has none.
func NumberOr(number *string, draftCode string) string {
	if number != nil {
		return *number
	}
	return draftCode
}
