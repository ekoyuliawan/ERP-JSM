package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// DocumentTrail is the Document Trail of a Source Document (GLOSSARY): who created, last changed,
// submitted, approved, posted and voided it, and when, with the date and reason of its void, its Journal
// Entry and its Reversing Journal Entry, and who last returned it to DRAFT and why. Its status, draft code, number and version belong to the
// document itself.
type DocumentTrail struct {
	CreatedAt time.Time
	CreatedBy core.UserRef
	UpdatedAt time.Time
	UpdatedBy core.UserRef
	// SubmittedAt and SubmittedBy are set from submit until the document returns to DRAFT.
	SubmittedAt *time.Time
	SubmittedBy *core.UserRef
	// ApprovedAt and ApprovedBy are set from Approval until the document returns to DRAFT.
	ApprovedAt *time.Time
	ApprovedBy *core.UserRef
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
	// The last return to DRAFT, kept once the document is submitted again; ReturnReason is empty
	// when the submitter withdrew it without one.
	ReturnedAt   *time.Time
	ReturnedBy   *core.UserRef
	ReturnReason string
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
	ApprovedAt             *time.Time
	ApprovedByUserID       *uuid.UUID
	PostedAt               *time.Time
	PostedByUserID         *uuid.UUID
	JournalEntryID         *uuid.UUID
	VoidedAt               *time.Time
	VoidedByUserID         *uuid.UUID
	VoidDate               *time.Time
	VoidReason             *string
	ReversalJournalEntryID *uuid.UUID
	ReturnedAt             *time.Time
	ReturnedByUserID       *uuid.UUID
	ReturnReason           *string
}

// ReadWithTrail reads a Source Document in one snapshot, so its header, its lines and its Document
// Trail are of the same save: read fills the document inside tx and answers the record of its
// Document Trail, which ledger resolves in the same snapshot. what names the document in an error.
func ReadWithTrail(
	ctx context.Context, pool *pgxpool.Pool, ledger Service, what string, read func(tx pgx.Tx) (DocumentTrailRecord, error),
) (DocumentTrail, error) {
	var trail DocumentTrail
	err := db.ReadSnapshot(ctx, pool, func(tx pgx.Tx) error {
		record, err := read(tx)
		if err != nil {
			return err
		}
		if trail, err = ledger.DocumentTrail(ctx, tx, record); err != nil {
			return fmt.Errorf("read %s trail: %w", what, err)
		}
		return nil
	})
	return trail, err
}

func (s *service) DocumentTrail(ctx context.Context, tx pgx.Tx, record DocumentTrailRecord) (DocumentTrail, error) {
	userIDs := []uuid.UUID{record.CreatedByUserID, record.UpdatedByUserID}
	for _, id := range []*uuid.UUID{record.SubmittedByUserID, record.ApprovedByUserID, record.PostedByUserID, record.VoidedByUserID, record.ReturnedByUserID} {
		if id != nil {
			userIDs = append(userIDs, *id)
		}
	}
	users, err := s.core.UserRefsIn(ctx, tx, userIDs)
	if err != nil {
		return DocumentTrail{}, fmt.Errorf("resolve who changed the document: %w", err)
	}
	trail := DocumentTrail{
		CreatedAt:    record.CreatedAt,
		CreatedBy:    users[record.CreatedByUserID],
		UpdatedAt:    record.UpdatedAt,
		UpdatedBy:    users[record.UpdatedByUserID],
		SubmittedAt:  record.SubmittedAt,
		SubmittedBy:  userRefOf(users, record.SubmittedByUserID),
		ApprovedAt:   record.ApprovedAt,
		ApprovedBy:   userRefOf(users, record.ApprovedByUserID),
		PostedAt:     record.PostedAt,
		PostedBy:     userRefOf(users, record.PostedByUserID),
		VoidedAt:     record.VoidedAt,
		VoidedBy:     userRefOf(users, record.VoidedByUserID),
		VoidDate:     record.VoidDate,
		VoidReason:   db.TextOf(record.VoidReason),
		ReturnedAt:   record.ReturnedAt,
		ReturnedBy:   userRefOf(users, record.ReturnedByUserID),
		ReturnReason: db.TextOf(record.ReturnReason),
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
