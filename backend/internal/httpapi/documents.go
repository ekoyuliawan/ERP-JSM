package httpapi

import (
	"context"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// transition answers one versioned Document Status action of a Source Document (Ajukan,
// Kembalikan ke Draf, Posting): run moves the document id on behalf of the current User at the
// version the body names, and respond answers the document as it then is.
func transition[D, R any](
	ctx context.Context, id uuid.UUID, body *gen.DocumentTransitionRequest,
	run func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error), respond func(D) R,
) (R, error) {
	var none R
	user, err := currentUser(ctx)
	if err != nil {
		return none, err
	}
	if body == nil {
		return none, errMissingBody
	}
	doc, err := run(ctx, user.ID, id, body.Version)
	if err != nil {
		return none, err
	}
	return respond(doc), nil
}

// toDocumentTrail is the one mapper of every Source Document's Document Trail.
func toDocumentTrail(t finance.DocumentTrail) gen.DocumentTrail {
	return gen.DocumentTrail{
		CreatedAt:            t.CreatedAt,
		CreatedBy:            *toUserRef(t.CreatedBy),
		UpdatedAt:            t.UpdatedAt,
		UpdatedBy:            *toUserRef(t.UpdatedBy),
		SubmittedAt:          t.SubmittedAt,
		SubmittedBy:          optionalUserRef(t.SubmittedBy),
		PostedAt:             t.PostedAt,
		PostedBy:             optionalUserRef(t.PostedBy),
		JournalEntry:         optionalJournalEntry(t.JournalEntry),
		VoidedAt:             t.VoidedAt,
		VoidedBy:             optionalUserRef(t.VoidedBy),
		VoidDate:             optionalDate(t.VoidDate),
		VoidReason:           optionalString(t.VoidReason),
		ReversalJournalEntry: optionalJournalEntry(t.ReversalJournalEntry),
	}
}

// documentStatusOf is a document list's status filter as the request gives it.
func documentStatusOf(status *gen.DocumentStatus) *finance.DocumentStatus {
	if status == nil {
		return nil
	}
	s := finance.DocumentStatus(*status)
	return &s
}
