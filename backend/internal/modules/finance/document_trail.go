package finance

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// DocumentTrail is the Document Trail of a Source Document (GLOSSARY): who created, last changed,
// submitted, posted and voided it, and when, with the date and reason of its void, its Journal
// Entry and its Reversing Journal Entry. Its status, draft code, number and version belong to the
// document itself.
type DocumentTrail struct {
	CreatedAt time.Time
	CreatedBy core.UserRef
	UpdatedAt time.Time
	UpdatedBy core.UserRef
	// SubmittedAt and SubmittedBy are set from submit until the document returns to DRAFT.
	SubmittedAt *time.Time
	SubmittedBy *core.UserRef
	// PostedAt, PostedBy and JournalEntry are set once the document is POSTED.
	PostedAt     *time.Time
	PostedBy     *core.UserRef
	JournalEntry *JournalEntry
	// The void, its date and reason, and the Jurnal Pembalik exist only once the document is
	// VOIDED.
	VoidedAt      *time.Time
	VoidedBy      *core.UserRef
	VoidDate      *time.Time
	VoidReason    string
	ReversalEntry *JournalEntry
}

// DocumentTrailRecord is a Document Trail as a document's own table stores it, before the Users
// and Journal Entries it names are read.
type DocumentTrailRecord struct {
	CreatedAt              time.Time
	CreatedByUserID        uuid.UUID
	UpdatedAt              time.Time
	UpdatedByUserID        uuid.UUID
	SubmittedAt            *time.Time
	SubmittedByUserID      *uuid.UUID
	PostedAt               *time.Time
	PostedByUserID         *uuid.UUID
	JournalEntryID         *uuid.UUID
	VoidedAt               *time.Time
	VoidedByUserID         *uuid.UUID
	VoidDate               *time.Time
	VoidReason             *string
	ReversalJournalEntryID *uuid.UUID
}

func (s *service) DocumentTrail(ctx context.Context, tx pgx.Tx, record DocumentTrailRecord) (DocumentTrail, error) {
	userIDs := []uuid.UUID{record.CreatedByUserID, record.UpdatedByUserID}
	for _, id := range []*uuid.UUID{record.SubmittedByUserID, record.PostedByUserID, record.VoidedByUserID} {
		if id != nil {
			userIDs = append(userIDs, *id)
		}
	}
	users, err := s.core.UserRefsIn(ctx, tx, userIDs)
	if err != nil {
		return DocumentTrail{}, fmt.Errorf("resolve who changed the document: %w", err)
	}
	trail := DocumentTrail{
		CreatedAt:   record.CreatedAt,
		CreatedBy:   users[record.CreatedByUserID],
		UpdatedAt:   record.UpdatedAt,
		UpdatedBy:   users[record.UpdatedByUserID],
		SubmittedAt: record.SubmittedAt,
		SubmittedBy: userRefOf(users, record.SubmittedByUserID),
		PostedAt:    record.PostedAt,
		PostedBy:    userRefOf(users, record.PostedByUserID),
		VoidedAt:    record.VoidedAt,
		VoidedBy:    userRefOf(users, record.VoidedByUserID),
		VoidDate:    record.VoidDate,
		VoidReason:  textOf(record.VoidReason),
	}
	if trail.JournalEntry, err = s.optionalJournalEntryIn(ctx, tx, record.JournalEntryID); err != nil {
		return DocumentTrail{}, err
	}
	if trail.ReversalEntry, err = s.optionalJournalEntryIn(ctx, tx, record.ReversalJournalEntryID); err != nil {
		return DocumentTrail{}, err
	}
	return trail, nil
}

// optionalJournalEntryIn reads, in tx, the Journal Entry id names, or none while id is nil.
func (s *service) optionalJournalEntryIn(ctx context.Context, tx pgx.Tx, id *uuid.UUID) (*JournalEntry, error) {
	if id == nil {
		return nil, nil //nolint:nilnil // No entry is not an error: the document is not that far yet.
	}
	entry, err := s.journalEntryIn(ctx, tx, *id)
	if err != nil {
		return nil, err
	}
	return &entry, nil
}

// userRefOf is the User id names among users, or nil when id is.
func userRefOf(users map[uuid.UUID]core.UserRef, id *uuid.UUID) *core.UserRef {
	if id == nil {
		return nil
	}
	ref := users[*id]
	return &ref
}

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

// DocumentStatuses are every Document Status, in lifecycle order.
var DocumentStatuses = []DocumentStatus{DocumentDraft, DocumentSubmitted, DocumentPosted, DocumentVoided}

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
