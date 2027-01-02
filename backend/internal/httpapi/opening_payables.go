package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

func (s *Server) CreateOpeningPayable(ctx context.Context, request gen.CreateOpeningPayableRequestObject) (gen.CreateOpeningPayableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.procurement.OpeningPayables().Create(ctx, user.ID, openingPayableDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateOpeningPayable201JSONResponse(toOpeningPayable(created)), nil
}

func (s *Server) GetOpeningPayable(ctx context.Context, request gen.GetOpeningPayableRequestObject) (gen.GetOpeningPayableResponseObject, error) {
	document, err := s.procurement.OpeningPayables().Get(ctx, request.OpeningPayableId)
	if err != nil {
		return nil, err
	}
	return gen.GetOpeningPayable200JSONResponse(toOpeningPayable(document)), nil
}

func (s *Server) UpdateOpeningPayable(ctx context.Context, request gen.UpdateOpeningPayableRequestObject) (gen.UpdateOpeningPayableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := openingPayableDraftOf(gen.OpeningPayableInput{DocumentDate: body.DocumentDate, Notes: body.Notes, Lines: body.Lines})
	updated, err := s.procurement.OpeningPayables().Update(ctx, user.ID, request.OpeningPayableId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateOpeningPayable200JSONResponse(toOpeningPayable(updated)), nil
}

func (s *Server) DeleteOpeningPayable(ctx context.Context, request gen.DeleteOpeningPayableRequestObject) (gen.DeleteOpeningPayableResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.procurement.OpeningPayables().Delete(ctx, user.ID, request.OpeningPayableId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteOpeningPayable204Response{}, nil
}

func (s *Server) ListOpeningPayables(ctx context.Context, request gen.ListOpeningPayablesRequestObject) (gen.ListOpeningPayablesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.procurement.OpeningPayables().List(ctx, openingPayableFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	return gen.ListOpeningPayables200JSONResponse{
		Items: mapSlice(page.Items, toOpeningPayableSummary), Total: int(page.Total), Summary: toListSummary(page.Summary),
	}, nil
}

func toOpeningPayableSummary(d procurement.OpeningPayableSummary) gen.OpeningPayableSummary {
	return gen.OpeningPayableSummary{
		Returned: d.Returned,
		Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
		DocumentDate: openapi_types.Date{Time: d.DocumentDate}, Currency: toCurrency(d.Currency),
		Total: d.Total, LineCount: int(d.LineCount),
	}
}

func (s *Server) GetOpeningPayableFormOptions(ctx context.Context, _ gen.GetOpeningPayableFormOptionsRequestObject) (gen.GetOpeningPayableFormOptionsResponseObject, error) {
	options, err := s.procurement.OpeningPayables().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetOpeningPayableFormOptions200JSONResponse{Currency: toCurrency(options.Currency), Vendors: mapSlice(options.Vendors, toVendorRef)}, nil
}

func (s *Server) SubmitOpeningPayable(ctx context.Context, request gen.SubmitOpeningPayableRequestObject) (gen.SubmitOpeningPayableResponseObject, error) {
	return transition(ctx, request.OpeningPayableId, request.Body, s.procurement.OpeningPayables().Submit, func(d procurement.OpeningPayable) gen.SubmitOpeningPayableResponseObject {
		return gen.SubmitOpeningPayable200JSONResponse(toOpeningPayable(d))
	})
}

func (s *Server) ApproveOpeningPayable(ctx context.Context, request gen.ApproveOpeningPayableRequestObject) (gen.ApproveOpeningPayableResponseObject, error) {
	return transition(ctx, request.OpeningPayableId, request.Body, s.procurement.OpeningPayables().Approve, func(d procurement.OpeningPayable) gen.ApproveOpeningPayableResponseObject {
		return gen.ApproveOpeningPayable200JSONResponse(toOpeningPayable(d))
	})
}

func (s *Server) ReturnOpeningPayableToDraft(ctx context.Context, request gen.ReturnOpeningPayableToDraftRequestObject) (gen.ReturnOpeningPayableToDraftResponseObject, error) {
	return returnToDraft(ctx, request.OpeningPayableId, request.Body, s.procurement.OpeningPayables().ReturnToDraft, func(d procurement.OpeningPayable) gen.ReturnOpeningPayableToDraftResponseObject {
		return gen.ReturnOpeningPayableToDraft200JSONResponse(toOpeningPayable(d))
	})
}

func (s *Server) PostOpeningPayable(ctx context.Context, request gen.PostOpeningPayableRequestObject) (gen.PostOpeningPayableResponseObject, error) {
	return transition(ctx, request.OpeningPayableId, request.Body, s.procurement.OpeningPayables().Post, func(d procurement.OpeningPayable) gen.PostOpeningPayableResponseObject {
		return gen.PostOpeningPayable200JSONResponse(toOpeningPayable(d))
	})
}

func (s *Server) VoidOpeningPayable(ctx context.Context, request gen.VoidOpeningPayableRequestObject) (gen.VoidOpeningPayableResponseObject, error) {
	return voidDocument(ctx, request.OpeningPayableId, request.Body, s.procurement.OpeningPayables().Void, func(d procurement.OpeningPayable) gen.VoidOpeningPayableResponseObject {
		return gen.VoidOpeningPayable200JSONResponse(toOpeningPayable(d))
	})
}

func openingPayableDraftOf(body gen.OpeningPayableInput) procurement.OpeningPayableDraft {
	return procurement.OpeningPayableDraft{
		DocumentDate: body.DocumentDate.Time, Notes: valueOr(body.Notes),
		Lines: mapSlice(body.Lines, func(l gen.OpeningPayableLineInput) procurement.OpeningPayableLineInput {
			return procurement.OpeningPayableLineInput{
				VendorID: l.VendorId, VendorBillNumber: l.VendorBillNumber, BillDate: l.BillDate.Time, DueDate: l.DueDate.Time,
				OutstandingAmount: l.OutstandingAmount,
			}
		}),
	}
}

func toOpeningPayable(d procurement.OpeningPayable) gen.OpeningPayable {
	return gen.OpeningPayable{
		Id:            d.ID,
		DraftCode:     d.DraftCode,
		Number:        d.Number,
		Status:        gen.DocumentStatus(d.Status),
		ApprovalState: approvalStateOf(d.ApprovalState),
		DocumentDate:  openapi_types.Date{Time: d.DocumentDate},
		Notes:         optionalString(d.Notes),
		Currency:      toCurrency(d.Currency),
		ExchangeRate:  d.ExchangeRate,
		Lines: mapSlice(d.Lines, func(l procurement.OpeningPayableLine) gen.OpeningPayableLine {
			return gen.OpeningPayableLine{
				Id:                l.ID,
				LineNo:            int(l.LineNo),
				Vendor:            toVendorRef(l.Vendor),
				VendorBillNumber:  l.VendorBillNumber,
				BillDate:          openapi_types.Date{Time: l.BillDate},
				DueDate:           openapi_types.Date{Time: l.DueDate},
				OutstandingAmount: l.OutstandingAmount,
				Settlement:        toAPBillSettlement(l.Settlement),
			}
		}),
		Total:   d.Total,
		Version: int(d.Version),
		Trail:   toDocumentTrail(d.Trail),
	}
}

// openingPayableFilter is what the list and its export keep.
func openingPayableFilter(ctx context.Context, p gen.ListOpeningPayablesParams) procurement.OpeningPayableFilter {
	return procurement.OpeningPayableFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, openingPayableSteps),
		Status: documentStatusOf(p.Status), DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
