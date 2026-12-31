package finance

import (
	"context"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// DocumentSteps are the Document Status steps of one kind of Source Document, each the action of
// SourceDocumentLifecycle followed by the document read again. A module embeds it in the interface
// it gives the kind out as. A step that fails answers its error and reads nothing.
type DocumentSteps[D any] interface {
	// Submit moves a DRAFT to SUBMITTED (SubmitDocument).
	Submit(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error)
	// ReturnToDraft sends a SUBMITTED document back to DRAFT (ReturnDocumentToDraft).
	ReturnToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (D, error)
	// Approve records the Approval of a SUBMITTED document (ApproveDocument).
	Approve(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error)
	// Post moves a SUBMITTED document to POSTED (PostDocument).
	Post(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error)
	// Void voids a POSTED document with a Reversing Journal Entry (VoidDocument).
	Void(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void DocumentVoid) (D, error)
}

// DocumentKind is one kind of Source Document as a module's Service gives it out through one method:
// D is the document, F its list's filter, P a page of that list, O what its form may choose and R a
// draft of it.
type DocumentKind[D, F, P, O, R any] interface {
	DocumentSteps[D]
	// List is the documents matching filter, one page at a time.
	List(ctx context.Context, filter F, page core.Page) (P, error)
	// Get reads one, or answers the kind's not found error.
	Get(ctx context.Context, id uuid.UUID) (D, error)
	// FormOptions is what a form may choose.
	FormOptions(ctx context.Context) (O, error)
	// Create saves draft as a new DRAFT.
	Create(ctx context.Context, by uuid.UUID, draft R) (D, error)
	// Update replaces a DRAFT, provided version is still current; otherwise it fails with
	// ErrVersionConflict.
	Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft R, version int) (D, error)
	// Delete removes a DRAFT, provided version is still current.
	Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
}

// StepsOf are the DocumentSteps of the documents of kind, which ledger moves and read answers.
func StepsOf[D any](ledger SourceDocumentLifecycle, kind JournalSourceType, read func(context.Context, uuid.UUID) (D, error)) DocumentSteps[D] {
	return documentSteps[D]{ledger: ledger, kind: kind, read: read}
}

type documentSteps[D any] struct {
	ledger SourceDocumentLifecycle
	kind   JournalSourceType
	read   func(context.Context, uuid.UUID) (D, error)
}

func (s documentSteps[D]) ref(id uuid.UUID, version int) DocumentRef {
	return DocumentRef{Type: s.kind, ID: id, Version: version}
}

// after is the document id read again once the action that answered err committed, or err.
func (s documentSteps[D]) after(ctx context.Context, id uuid.UUID, err error) (D, error) {
	if err != nil {
		var none D
		return none, err
	}
	return s.read(ctx, id)
}

func (s documentSteps[D]) Submit(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
	return s.after(ctx, id, s.ledger.SubmitDocument(ctx, by, s.ref(id, version)))
}

func (s documentSteps[D]) ReturnToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (D, error) {
	return s.after(ctx, id, s.ledger.ReturnDocumentToDraft(ctx, by, s.ref(id, version), reason))
}

func (s documentSteps[D]) Approve(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
	return s.after(ctx, id, s.ledger.ApproveDocument(ctx, by, s.ref(id, version)))
}

func (s documentSteps[D]) Post(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
	return s.after(ctx, id, s.ledger.PostDocument(ctx, by, s.ref(id, version)))
}

func (s documentSteps[D]) Void(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void DocumentVoid) (D, error) {
	return s.after(ctx, id, s.ledger.VoidDocument(ctx, by, s.ref(id, version), void))
}
