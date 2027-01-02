package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListFiscalYears(ctx context.Context, request gen.ListFiscalYearsRequestObject) (gen.ListFiscalYearsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.finance.FiscalYears(ctx, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.FiscalYear, 0, len(page.Items))
	for _, y := range page.Items {
		items = append(items, toFiscalYear(y))
	}
	return gen.ListFiscalYears200JSONResponse{
		Items:              items,
		Total:              int(page.Total),
		ClosablePeriodId:   page.ClosablePeriod,
		ReopenablePeriodId: page.ReopenablePeriod,
		NextStartYear:      page.NextStartYear,
	}, nil
}

func (s *Server) CreateFiscalYear(ctx context.Context, request gen.CreateFiscalYearRequestObject) (gen.CreateFiscalYearResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.finance.CreateFiscalYear(ctx, user.ID, request.Body.StartYear)
	if err != nil {
		return nil, err
	}
	return gen.CreateFiscalYear201JSONResponse(toFiscalYear(created)), nil
}

func (s *Server) CloseFiscalPeriod(ctx context.Context, request gen.CloseFiscalPeriodRequestObject) (gen.CloseFiscalPeriodResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	closed, err := s.finance.CloseFiscalPeriod(ctx, user.ID, request.FiscalPeriodId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.CloseFiscalPeriod200JSONResponse(toFiscalPeriod(closed)), nil
}

func (s *Server) GetFiscalPeriodCloseWarnings(ctx context.Context, request gen.GetFiscalPeriodCloseWarningsRequestObject) (gen.GetFiscalPeriodCloseWarningsResponseObject, error) {
	warnings, err := s.finance.FiscalPeriodCloseWarnings(ctx, request.FiscalPeriodId)
	if err != nil {
		return nil, err
	}
	return gen.GetFiscalPeriodCloseWarnings200JSONResponse{Warnings: mapSlice(warnings, func(w finance.CloseWarning) gen.FiscalPeriodCloseWarning {
		warning := gen.FiscalPeriodCloseWarning{Kind: gen.FiscalPeriodCloseWarningKind(w.Kind), Count: int(w.Count)}
		if w.DocumentType != "" {
			documentType := gen.SourceDocumentType(w.DocumentType)
			warning.DocumentType = &documentType
		}
		return warning
	})}, nil
}

func (s *Server) ReopenFiscalPeriod(ctx context.Context, request gen.ReopenFiscalPeriodRequestObject) (gen.ReopenFiscalPeriodResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	reopened, err := s.finance.ReopenFiscalPeriod(ctx, user.ID, request.FiscalPeriodId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.ReopenFiscalPeriod200JSONResponse(toFiscalPeriod(reopened)), nil
}

func toFiscalYear(y finance.FiscalYear) gen.FiscalYear {
	periods := make([]gen.FiscalPeriod, 0, len(y.Periods))
	for _, p := range y.Periods {
		periods = append(periods, toFiscalPeriod(p))
	}
	return gen.FiscalYear{
		Id:        y.ID,
		Name:      y.Name,
		StartDate: openapi_types.Date{Time: y.StartDate},
		EndDate:   openapi_types.Date{Time: y.EndDate},
		Periods:   periods,
		// An empty list, never null, for a year without one.
		ClosingEntryNumbers: append([]string{}, y.ClosingEntryNumbers...),
	}
}

func toFiscalPeriod(p finance.FiscalPeriod) gen.FiscalPeriod {
	body := gen.FiscalPeriod{
		Id:        p.ID,
		StartDate: openapi_types.Date{Time: p.StartDate},
		EndDate:   openapi_types.Date{Time: p.EndDate},
		Status:    gen.FiscalPeriodStatus(p.Status),
		Version:   int(p.Version),
	}
	if c := p.LastClosed; c != nil {
		body.ClosedAt = &c.At
		body.ClosedBy = toUserRef(c.By)
	}
	if r := p.LastReopened; r != nil {
		body.ReopenedAt = &r.At
		body.ReopenedBy = toUserRef(r.By)
	}
	return body
}
