package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func (s *Server) ListCostCenters(ctx context.Context, request gen.ListCostCentersRequestObject) (gen.ListCostCentersResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.core.CostCenters(ctx, core.CostCenterFilter{IsActive: request.Params.IsActive, Sort: valueOr(request.Params.Sort)}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.CostCenter, 0, len(page.Items))
	for _, c := range page.Items {
		items = append(items, toCostCenter(c))
	}
	return gen.ListCostCenters200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) CreateCostCenter(ctx context.Context, request gen.CreateCostCenterRequestObject) (gen.CreateCostCenterResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.core.CreateCostCenter(ctx, user.ID, core.NewCostCenter{Code: request.Body.Code, Name: request.Body.Name})
	if err != nil {
		return nil, err
	}
	return gen.CreateCostCenter201JSONResponse(toCostCenter(created)), nil
}

func (s *Server) UpdateCostCenter(ctx context.Context, request gen.UpdateCostCenterRequestObject) (gen.UpdateCostCenterResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.core.UpdateCostCenter(ctx, user.ID, request.CostCenterId, core.CostCenterChange{
		Name:     body.Name,
		IsActive: body.IsActive,
		Version:  body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateCostCenter200JSONResponse(toCostCenter(updated)), nil
}

func toCostCenter(c core.CostCenter) gen.CostCenter {
	return gen.CostCenter{
		Id:        c.ID,
		Code:      c.Code,
		Name:      c.Name,
		IsActive:  c.IsActive,
		Version:   int(c.Version),
		UpdatedAt: c.UpdatedAt,
		UpdatedBy: *toUserRef(c.UpdatedBy),
	}
}
