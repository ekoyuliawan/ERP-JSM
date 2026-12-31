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

// ApprovalSettings are the kinds of Source Document that need an Approval before Posting, and
// whether a submitter may post their own.
type ApprovalSettings struct {
	Required []JournalSourceType
	// ForbidPostingOwnSubmission keeps whoever submitted a Source Document from posting it, of
	// every kind and for every User.
	ForbidPostingOwnSubmission bool
	// Approvable are the kinds that may be required: every registered Source Document.
	Approvable []JournalSourceType
	Version    int
	// UpdatedAt and UpdatedBy are nil until someone first changes the settings.
	UpdatedAt *time.Time
	UpdatedBy *core.UserRef
}

// ApprovalSettingsChange replaces the settings, provided Version is still current.
type ApprovalSettingsChange struct {
	Required                   []JournalSourceType
	ForbidPostingOwnSubmission bool
	Version                    int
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
	settings := ApprovalSettings{
		Version: int(row.Version), UpdatedAt: row.UpdatedAt, Required: []JournalSourceType{},
		ForbidPostingOwnSubmission: row.ForbidPostingOwnSubmission,
	}
	for _, d := range s.documents {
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
		if _, err := s.document(t); err != nil {
			return ApprovalSettings{}, core.InvalidField("required_document_types", fmt.Sprintf("%s bukan jenis dokumen", t))
		}
		types = append(types, string(t))
	}
	slices.Sort(types)
	rows, err := s.q.UpdateApprovalSettings(ctx, store.UpdateApprovalSettingsParams{
		DocumentTypes: slices.Compact(types), ForbidPostingOwnSubmission: change.ForbidPostingOwnSubmission,
		Now: s.now(), By: by,
		Version: int32(change.Version), //nolint:gosec // requireVersion bounds it.
	})
	if err := changedOne(rows, err, "save approval settings"); err != nil {
		return ApprovalSettings{}, err
	}
	return s.ApprovalSettings(ctx)
}

func (s *service) ForbidsPostingOwnSubmission(ctx context.Context) (bool, error) {
	row, err := s.q.GetApprovalSettings(ctx)
	if err != nil {
		return false, fmt.Errorf("read approval settings: %w", err)
	}
	return row.ForbidPostingOwnSubmission, nil
}

func (s *service) QueueRulesIn(ctx context.Context, tx pgx.Tx, t JournalSourceType) (approvalRequired, forbidOwnPosting bool, err error) {
	row, err := s.q.WithTx(tx).GetApprovalSettings(ctx)
	if err != nil {
		return false, false, fmt.Errorf("read approval settings: %w", err)
	}
	return slices.Contains(row.DocumentTypes, string(t)), row.ForbidPostingOwnSubmission, nil
}

func (s *service) ApprovalRequiredIn(ctx context.Context, tx pgx.Tx, t JournalSourceType) (bool, error) {
	row, err := s.q.WithTx(tx).GetApprovalSettings(ctx)
	if err != nil {
		return false, fmt.Errorf("read approval settings: %w", err)
	}
	return slices.Contains(row.DocumentTypes, string(t)), nil
}

// lockApprovalSettings reads the settings holding them FOR SHARE until tx ends, so they cannot
// change under the action that asks.
func (s *service) lockApprovalSettings(ctx context.Context, tx pgx.Tx) (store.LockApprovalSettingsForShareRow, error) {
	row, err := s.q.WithTx(tx).LockApprovalSettingsForShare(ctx)
	if err != nil {
		return row, fmt.Errorf("lock approval settings: %w", err)
	}
	return row, nil
}

// approvalRejected is the refusal of an action that the Approval Settings, or the document's
// Approval, hold back.
func approvalRejected(code PostingCode, message string) error {
	return &PostingRejectedError{Violations: []PostingViolation{{Code: code, Field: "status", Message: message}}}
}

func (s *service) ApproveDocument(ctx context.Context, by uuid.UUID, ref DocumentRef) error {
	return s.act(ctx, by, ref, DocumentSubmitted, func(tx pgx.Tx, doc SourceDocument, locked LockedDocument, w DocumentWrite) error {
		settings, err := s.lockApprovalSettings(ctx, tx)
		if err != nil {
			return err
		}
		switch {
		case !slices.Contains(settings.DocumentTypes, string(doc.Type)):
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

// holdToApprovalSettings refuses the Posting that by asks for when the Approval Settings hold it
// back: of their own submission while that is forbidden, or of a document whose kind needs an
// Approval it does not have.
func (s *service) holdToApprovalSettings(ctx context.Context, tx pgx.Tx, by uuid.UUID, doc SourceDocument, locked LockedDocument) error {
	settings, err := s.lockApprovalSettings(ctx, tx)
	if err != nil {
		return err
	}
	switch {
	case settings.ForbidPostingOwnSubmission && locked.SubmittedByUserID != nil && *locked.SubmittedByUserID == by:
		return approvalRejected(PostingOwnSubmission, "Ajuan Anda sendiri harus diposting orang lain")
	case slices.Contains(settings.DocumentTypes, string(doc.Type)) && !locked.Approved:
		return approvalRejected(PostingApprovalRequired, doc.Label+" ini belum disetujui, jadi belum bisa diposting")
	}
	return nil
}
