package finance

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// Approval (ADR 0026) is who and when on a SUBMITTED Source Document, not a Document Status. Which
// kinds need one is kept in the Approval Settings, and the lifecycle holds every kind to it.

// ApprovalSettings are the kinds of Source Document that need an Approval before Posting.
type ApprovalSettings struct {
	Required []JournalSourceType
	// Approvable are the kinds that may be required: those registered with a MarkApproved.
	Approvable []JournalSourceType
	Version    int
	// UpdatedAt and UpdatedBy are nil until someone first changes the settings.
	UpdatedAt *time.Time
	UpdatedBy *core.UserRef
}

// ApprovalSettingsChange replaces the required kinds, provided Version is still current.
type ApprovalSettingsChange struct {
	Required []JournalSourceType
	Version  int
}

// ApprovalState is where a SUBMITTED document of a kind that needs an Approval stands. It is empty
// for every other document.
type ApprovalState string

const (
	ApprovalWaiting  ApprovalState = "WAITING"
	ApprovalApproved ApprovalState = "APPROVED"
)

// ApprovalStateOf is the ApprovalState of a document in status, of a kind that needs an Approval
// when required, holding one when approved.
func ApprovalStateOf(required bool, status DocumentStatus, approved bool) ApprovalState {
	switch {
	case !required || status != DocumentSubmitted:
		return ""
	case approved:
		return ApprovalApproved
	default:
		return ApprovalWaiting
	}
}

func (s *service) ApprovalSettings(ctx context.Context) (ApprovalSettings, error) {
	row, err := s.q.GetApprovalSettings(ctx)
	if err != nil {
		return ApprovalSettings{}, fmt.Errorf("read approval settings: %w", err)
	}
	settings := ApprovalSettings{Version: int(row.Version), UpdatedAt: row.UpdatedAt, Required: []JournalSourceType{}}
	for _, d := range s.documents {
		if d.MarkApproved == nil {
			continue
		}
		settings.Approvable = append(settings.Approvable, d.Type)
		if slices.Contains(row.DocumentTypes, string(d.Type)) {
			settings.Required = append(settings.Required, d.Type)
		}
	}
	if row.UpdatedByUserID != nil {
		users, err := s.core.UserRefs(ctx, []uuid.UUID{*row.UpdatedByUserID})
		if err != nil {
			return ApprovalSettings{}, fmt.Errorf("resolve who changed the approval settings: %w", err)
		}
		settings.UpdatedBy = userRefOf(users, row.UpdatedByUserID)
	}
	return settings, nil
}

func (s *service) UpdateApprovalSettings(ctx context.Context, by uuid.UUID, change ApprovalSettingsChange) (ApprovalSettings, error) {
	if err := requireVersion(change.Version); err != nil {
		return ApprovalSettings{}, err
	}
	types := make([]string, 0, len(change.Required))
	for _, t := range change.Required {
		if doc, err := s.document(t); err != nil || doc.MarkApproved == nil {
			return ApprovalSettings{}, core.InvalidField("required_document_types", fmt.Sprintf("%s belum bisa diwajibkan disetujui", t))
		}
		types = append(types, string(t))
	}
	slices.Sort(types)
	rows, err := s.q.UpdateApprovalSettings(ctx, store.UpdateApprovalSettingsParams{
		DocumentTypes: slices.Compact(types), Now: s.now(), By: by,
		Version: int32(change.Version), //nolint:gosec // requireVersion bounds it.
	})
	if err := changedOne(rows, err, "save approval settings"); err != nil {
		return ApprovalSettings{}, err
	}
	return s.ApprovalSettings(ctx)
}

func (s *service) ApprovalRequiredIn(ctx context.Context, tx pgx.Tx, t JournalSourceType) (bool, error) {
	row, err := s.q.WithTx(tx).GetApprovalSettings(ctx)
	if err != nil {
		return false, fmt.Errorf("read approval settings: %w", err)
	}
	return slices.Contains(row.DocumentTypes, string(t)), nil
}

// lockApprovalRequired is ApprovalRequiredIn holding the settings FOR SHARE until tx ends, so they
// cannot change under the action that asks.
func (s *service) lockApprovalRequired(ctx context.Context, tx pgx.Tx, t JournalSourceType) (bool, error) {
	types, err := s.q.WithTx(tx).LockApprovalSettingsForShare(ctx)
	if err != nil {
		return false, fmt.Errorf("lock approval settings: %w", err)
	}
	return slices.Contains(types, string(t)), nil
}

// approvalRejected is the refusal of an action for what its document's Approval lacks, or holds.
func approvalRejected(code PostingCode, message string) error {
	return &PostingRejectedError{Violations: []PostingViolation{{Code: code, Field: "status", Message: message}}}
}

func (s *service) ApproveDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error {
	return s.act(ctx, by, ref, DocumentSubmitted, func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error {
		required, err := s.lockApprovalRequired(ctx, tx, doc.Type)
		if err != nil {
			return err
		}
		switch {
		case !required || doc.MarkApproved == nil:
			return approvalRejected(PostingApprovalNotRequired, doc.Label+" tidak diwajibkan disetujui di Persetujuan Dokumen")
		case locked.Approved:
			return ErrVersionConflict
		case locked.SubmittedByUserID != nil && *locked.SubmittedByUserID == by:
			return approvalRejected(PostingApprovalOwnSubmission, "Ajuan Anda sendiri harus disetujui orang lain")
		}
		rows, err := doc.MarkApproved(ctx, tx, w)
		return changedOne(rows, err, fmt.Sprintf("mark %s approved", doc.Type))
	})
}

// requireApproval refuses the Posting of a document whose kind needs an Approval it does not have.
func (s *service) requireApproval(ctx context.Context, tx pgx.Tx, doc SourceDocument, locked LockedDocument) error {
	required, err := s.lockApprovalRequired(ctx, tx, doc.Type)
	if err != nil {
		return err
	}
	if required && !locked.Approved {
		return approvalRejected(PostingApprovalRequired, doc.Label+" ini belum disetujui, jadi belum bisa diposting")
	}
	return nil
}
