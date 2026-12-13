package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListAccountMappings(ctx context.Context, _ gen.ListAccountMappingsRequestObject) (gen.ListAccountMappingsResponseObject, error) {
	mappings, err := s.finance.AccountMappings(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]gen.AccountMapping, 0, len(mappings))
	for _, m := range mappings {
		items = append(items, toAccountMapping(m))
	}
	return gen.ListAccountMappings200JSONResponse{Items: items}, nil
}

func (s *Server) UpdateAccountMapping(ctx context.Context, request gen.UpdateAccountMappingRequestObject) (gen.UpdateAccountMappingResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	mapping, err := s.finance.MapAccount(ctx, user.ID, finance.AccountMappingCode(request.Code),
		request.Body.AccountId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateAccountMapping200JSONResponse(toAccountMapping(mapping)), nil
}

func toAccountMapping(m finance.AccountMapping) gen.AccountMapping {
	out := gen.AccountMapping{
		Code:       gen.AccountMappingCode(m.Code),
		Candidates: make([]gen.AccountRef, 0, len(m.Candidates)),
		Version:    m.Version,
		Locked:     m.Locked,
	}
	if m.Account != nil {
		ref := toAccountRef(*m.Account)
		out.Account = &ref
	}
	for _, c := range m.Candidates {
		out.Candidates = append(out.Candidates, toAccountRef(c))
	}
	return out
}
