package finance

import (
	"context"
	"fmt"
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
	VoidedAt             *time.Time
	VoidedBy             *core.UserRef
	VoidDate             *time.Time
	VoidReason           string
	ReversalJournalEntry *JournalEntry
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
	if trail.ReversalJournalEntry, err = s.optionalJournalEntryIn(ctx, tx, record.ReversalJournalEntryID); err != nil {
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
