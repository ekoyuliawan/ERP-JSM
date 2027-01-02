package finance

import (
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// DraftCode is the temporary code DRAFT-xxxx of the nth draft of a kind of Source Document.
func DraftCode(n int64) string {
	return fmt.Sprintf("DRAFT-%04d", n)
}

// DateRangeFilter is one inclusive date range a document list filters on, with the names of its
// two ends as the request gives them.
type DateRangeFilter struct {
	FromField, ToField string
	From, To           *time.Time
}

// OwnFilter narrows a list of Source Documents to what one User made, or to the Draf sent back and
// not submitted since. Both are what Beranda counts for the User signed in.
type OwnFilter struct {
	CreatedBy *uuid.UUID
	Returned  bool
	// Viewer is who reads the list: the queue of a step they may not take on their own submission
	// leaves it out. uuid.Nil leaves nothing out, as for a reader who takes neither step at all.
	Viewer uuid.UUID
}

// DocumentStatuses are every Document Status, in lifecycle order.
var DocumentStatuses = []DocumentStatus{DocumentDraft, DocumentSubmitted, DocumentPosted, DocumentVoided}

// SettlementStatuses are the statuses a list of documents that are owed filters on.
var SettlementStatuses = []SettlementStatus{SettlementUnpaid, SettlementPartial, SettlementPaid}

// CheckSettlementFilter rejects a filter on a settlement status there is none of; nil when valid.
func CheckSettlementFilter(status *SettlementStatus) error {
	if status != nil && !slices.Contains(SettlementStatuses, *status) {
		return &core.ValidationError{Fields: []core.FieldError{{Field: "settlement_status", Message: "harus UNPAID, PARTIAL, atau PAID"}}}
	}
	return nil
}

// CheckDocumentFilter rejects, as one *core.ValidationError, a document list filter on a status
// no Source Document has or on a range that ends before it starts; nil when the filter is valid.
// Every Source Document's list answers with the same messages.
func CheckDocumentFilter(status *DocumentStatus, ranges ...DateRangeFilter) error {
	var fields []core.FieldError
	if status != nil && !slices.Contains(DocumentStatuses, *status) {
		fields = append(fields, core.FieldError{Field: "status", Message: "harus DRAFT, SUBMITTED, POSTED, atau VOIDED"})
	}
	for _, r := range ranges {
		if r.From != nil && r.To != nil && r.To.Before(*r.From) {
			fields = append(fields, core.FieldError{Field: r.ToField, Message: "tidak boleh sebelum " + r.FromField})
		}
	}
	if len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}
