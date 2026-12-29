package finance

import (
	"regexp"
	"slices"
	"strings"
	"time"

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
	QueueOverdue      DocumentQueue = "OVERDUE"
	QueueSubmitted    DocumentQueue = "SUBMITTED"
	QueueNoTaxInvoice DocumentQueue = "NO_TAX_INVOICE"
)

// DocumentQueues are every queue, in the order a list shows them.
var DocumentQueues = []DocumentQueue{QueueOpen, QueueOverdue, QueueSubmitted, QueueNoTaxInvoice}

// UnowedQueues are the queues of a list whose documents are not owed: Menunggu Posting alone.
var UnowedQueues = []DocumentQueue{QueueSubmitted}

// ListSummary is what a list of documents that are owed adds up over every page of its filters.
type ListSummary struct {
	// Queues count the documents of each queue, whichever queue is shown.
	All, Open, Overdue, Submitted, NoTaxInvoice int64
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
	case QueueSubmitted:
		return s.Submitted
	case QueueNoTaxInvoice:
		return s.NoTaxInvoice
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
	if sort != "" && !slices.Contains(keys, strings.TrimPrefix(sort, "-")) {
		fields = append(fields, core.FieldError{Field: "sort", Message: "harus " + strings.Join(keys, ", ") + `, boleh diawali "-"`})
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
