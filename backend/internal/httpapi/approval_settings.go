package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) GetApprovalSettings(ctx context.Context, _ gen.GetApprovalSettingsRequestObject) (gen.GetApprovalSettingsResponseObject, error) {
	settings, err := s.finance.ApprovalSettings(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetApprovalSettings200JSONResponse(toApprovalSettings(settings)), nil
}

func (s *Server) UpdateApprovalSettings(ctx context.Context, request gen.UpdateApprovalSettingsRequestObject) (gen.UpdateApprovalSettingsResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	change := finance.ApprovalSettingsChange{
		Required: mapSlice(request.Body.RequiredDocumentTypes, func(t string) finance.JournalSourceType { return finance.JournalSourceType(t) }),
		Version:  request.Body.Version,

		ForbidPostingOwnSubmission: request.Body.ForbidPostingOwnSubmission,
	}
	settings, err := s.finance.UpdateApprovalSettings(ctx, user.ID, change)
	if err != nil {
		return nil, err
	}
	return gen.UpdateApprovalSettings200JSONResponse(toApprovalSettings(settings)), nil
}

func toApprovalSettings(a finance.ApprovalSettings) gen.ApprovalSettings {
	wire := func(t finance.JournalSourceType) gen.ApprovableDocumentType { return gen.ApprovableDocumentType(t) }
	return gen.ApprovalSettings{
		Version:                 a.Version,
		RequiredDocumentTypes:   mapSlice(a.Required, wire),
		ApprovableDocumentTypes: mapSlice(a.Approvable, wire),
		UpdatedAt:               a.UpdatedAt,
		UpdatedBy:               optionalUserRef(a.UpdatedBy),

		ForbidPostingOwnSubmission: a.ForbidPostingOwnSubmission,
	}
}

// approvalStateOf is a document's approval state on the wire, absent when it has none.
func approvalStateOf(state finance.ApprovalState) *gen.ApprovalState {
	if state == "" {
		return nil
	}
	wire := gen.ApprovalState(state)
	return &wire
}
