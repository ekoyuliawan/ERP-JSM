package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateOpeningReceivable(ctx context.Context, request gen.CreateOpeningReceivableRequestObject) (gen.CreateOpeningReceivableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.OpeningReceivables().Create(ctx, user.ID, openingReceivableDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateOpeningReceivable201JSONResponse(toOpeningReceivable(created)), nil
}

func (s *Server) GetOpeningReceivable(ctx context.Context, request gen.GetOpeningReceivableRequestObject) (gen.GetOpeningReceivableResponseObject, error) {
	document, err := s.sales.OpeningReceivables().Get(ctx, request.OpeningReceivableId)
	if err != nil {
		return nil, err
	}
	return gen.GetOpeningReceivable200JSONResponse(toOpeningReceivable(document)), nil
}

func (s *Server) UpdateOpeningReceivable(ctx context.Context, request gen.UpdateOpeningReceivableRequestObject) (gen.UpdateOpeningReceivableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := openingReceivableDraftOf(gen.OpeningReceivableInput{DocumentDate: body.DocumentDate, Notes: body.Notes, Lines: body.Lines})
	updated, err := s.sales.OpeningReceivables().Update(ctx, user.ID, request.OpeningReceivableId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateOpeningReceivable200JSONResponse(toOpeningReceivable(updated)), nil
}

func (s *Server) DeleteOpeningReceivable(ctx context.Context, request gen.DeleteOpeningReceivableRequestObject) (gen.DeleteOpeningReceivableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.OpeningReceivables().Delete(ctx, user.ID, request.OpeningReceivableId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteOpeningReceivable204Response{}, nil
}

func (s *Server) ListOpeningReceivables(ctx context.Context, request gen.ListOpeningReceivablesRequestObject) (gen.ListOpeningReceivablesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.sales.OpeningReceivables().List(ctx, openingReceivableFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.OpeningReceivableSummary, 0, len(page.Items))
	for _, d := range page.Items {
		items = append(items, gen.OpeningReceivableSummary{
			Returned: d.Returned,
			Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
			DocumentDate: openapi_types.Date{Time: d.DocumentDate}, Currency: toCurrency(d.Currency),
			Total: d.Total, LineCount: int(d.LineCount), DaysOverdue: d.DaysOverdue,
		})
	}
	return gen.ListOpeningReceivables200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetOpeningReceivableFormOptions(ctx context.Context, _ gen.GetOpeningReceivableFormOptionsRequestObject) (gen.GetOpeningReceivableFormOptionsResponseObject, error) {
	options, err := s.sales.OpeningReceivables().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	body := gen.OpeningReceivableFormOptions{Currency: toCurrency(options.Currency), Customers: make([]gen.CustomerRef, 0, len(options.Customers))}
	for _, c := range options.Customers {
		body.Customers = append(body.Customers, gen.CustomerRef{Id: c.ID, Code: c.Code, Name: c.Name})
	}
	return gen.GetOpeningReceivableFormOptions200JSONResponse(body), nil
}

func (s *Server) SubmitOpeningReceivable(ctx context.Context, request gen.SubmitOpeningReceivableRequestObject) (gen.SubmitOpeningReceivableResponseObject, error) {
	return transition(ctx, request.OpeningReceivableId, request.Body, s.sales.OpeningReceivables().Submit, func(d sales.OpeningReceivable) gen.SubmitOpeningReceivableResponseObject {
		return gen.SubmitOpeningReceivable200JSONResponse(toOpeningReceivable(d))
	})
}

func (s *Server) ApproveOpeningReceivable(ctx context.Context, request gen.ApproveOpeningReceivableRequestObject) (gen.ApproveOpeningReceivableResponseObject, error) {
	return transition(ctx, request.OpeningReceivableId, request.Body, s.sales.OpeningReceivables().Approve, func(d sales.OpeningReceivable) gen.ApproveOpeningReceivableResponseObject {
		return gen.ApproveOpeningReceivable200JSONResponse(toOpeningReceivable(d))
	})
}

func (s *Server) ReturnOpeningReceivableToDraft(ctx context.Context, request gen.ReturnOpeningReceivableToDraftRequestObject) (gen.ReturnOpeningReceivableToDraftResponseObject, error) {
	return returnToDraft(ctx, request.OpeningReceivableId, request.Body, s.sales.OpeningReceivables().ReturnToDraft, func(d sales.OpeningReceivable) gen.ReturnOpeningReceivableToDraftResponseObject {
		return gen.ReturnOpeningReceivableToDraft200JSONResponse(toOpeningReceivable(d))
	})
}

func (s *Server) PostOpeningReceivable(ctx context.Context, request gen.PostOpeningReceivableRequestObject) (gen.PostOpeningReceivableResponseObject, error) {
	return transition(ctx, request.OpeningReceivableId, request.Body, s.sales.OpeningReceivables().Post, func(d sales.OpeningReceivable) gen.PostOpeningReceivableResponseObject {
		return gen.PostOpeningReceivable200JSONResponse(toOpeningReceivable(d))
	})
}

func (s *Server) VoidOpeningReceivable(ctx context.Context, request gen.VoidOpeningReceivableRequestObject) (gen.VoidOpeningReceivableResponseObject, error) {
	return voidDocument(ctx, request.OpeningReceivableId, request.Body, s.sales.OpeningReceivables().Void, func(d sales.OpeningReceivable) gen.VoidOpeningReceivableResponseObject {
		return gen.VoidOpeningReceivable200JSONResponse(toOpeningReceivable(d))
	})
}

func openingReceivableDraftOf(body gen.OpeningReceivableInput) sales.OpeningReceivableDraft {
	lines := make([]sales.OpeningReceivableLineInput, 0, len(body.Lines))
	for _, l := range body.Lines {
		line := sales.OpeningReceivableLineInput{
			CustomerID:        l.CustomerId,
			InvoiceNumber:     l.InvoiceNumber,
			InvoiceDate:       l.InvoiceDate.Time,
			DueDate:           l.DueDate.Time,
			OutstandingAmount: l.OutstandingAmount,
			EstimatedPPh23:    decimal.Zero,
		}
		if l.EstimatedPph23 != nil {
			line.EstimatedPPh23 = *l.EstimatedPph23
		}
		lines = append(lines, line)
	}
	return sales.OpeningReceivableDraft{DocumentDate: body.DocumentDate.Time, Notes: valueOr(body.Notes), Lines: lines}
}

func toOpeningReceivable(d sales.OpeningReceivable) gen.OpeningReceivable {
	lines := make([]gen.OpeningReceivableLine, 0, len(d.Lines))
	for _, l := range d.Lines {
		lines = append(lines, gen.OpeningReceivableLine{
			Id:                l.ID,
			Settlement:        toSettlement(l.Settlement),
			LineNo:            int(l.LineNo),
			Customer:          gen.CustomerRef{Id: l.Customer.ID, Code: l.Customer.Code, Name: l.Customer.Name},
			InvoiceNumber:     l.InvoiceNumber,
			InvoiceDate:       openapi_types.Date{Time: l.InvoiceDate},
			DueDate:           openapi_types.Date{Time: l.DueDate},
			OutstandingAmount: l.OutstandingAmount,
			EstimatedPph23:    l.EstimatedPPh23,
		})
	}
	return gen.OpeningReceivable{
		Id:            d.ID,
		DraftCode:     d.DraftCode,
		Number:        d.Number,
		Status:        gen.DocumentStatus(d.Status),
		ApprovalState: approvalStateOf(d.ApprovalState),
		DocumentDate:  openapi_types.Date{Time: d.DocumentDate},
		Notes:         optionalString(d.Notes),
		Currency:      toCurrency(d.Currency),
		ExchangeRate:  d.ExchangeRate,
		Lines:         lines,
		Total:         d.Total,
		Version:       int(d.Version),
		Trail:         toDocumentTrail(d.Trail),
	}
}

// openingReceivableFilter is what the list and its export keep.
func openingReceivableFilter(ctx context.Context, p gen.ListOpeningReceivablesParams) sales.OpeningReceivableFilter {
	return sales.OpeningReceivableFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, openingReceivableSteps),
		Status: documentStatusOf(p.Status), DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
