package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateCustomerRefund(ctx context.Context, request gen.CreateCustomerRefundRequestObject) (gen.CreateCustomerRefundResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.CustomerRefunds().Create(ctx, user.ID, customerRefundDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCustomerRefund201JSONResponse(toCustomerRefund(created)), nil
}

func (s *Server) GetCustomerRefund(ctx context.Context, request gen.GetCustomerRefundRequestObject) (gen.GetCustomerRefundResponseObject, error) {
	document, err := s.sales.CustomerRefunds().Get(ctx, request.CustomerRefundId)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerRefund200JSONResponse(toCustomerRefund(document)), nil
}

func (s *Server) UpdateCustomerRefund(ctx context.Context, request gen.UpdateCustomerRefundRequestObject) (gen.UpdateCustomerRefundResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := customerRefundDraftOf(gen.CustomerRefundInput{
		CustomerId: body.CustomerId, CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate,
		Amount: body.Amount, Reference: body.Reference, Notes: body.Notes,
	})
	updated, err := s.sales.CustomerRefunds().Update(ctx, user.ID, request.CustomerRefundId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCustomerRefund200JSONResponse(toCustomerRefund(updated)), nil
}

func (s *Server) DeleteCustomerRefund(ctx context.Context, request gen.DeleteCustomerRefundRequestObject) (gen.DeleteCustomerRefundResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.CustomerRefunds().Delete(ctx, user.ID, request.CustomerRefundId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteCustomerRefund204Response{}, nil
}

func (s *Server) ListCustomerRefunds(ctx context.Context, request gen.ListCustomerRefundsRequestObject) (gen.ListCustomerRefundsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.sales.CustomerRefunds().List(ctx, customerRefundFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.CustomerRefundSummary, 0, len(page.Items))
	for _, d := range page.Items {
		items = append(items, gen.CustomerRefundSummary{
			Returned: d.Returned,
			Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
			Customer:    gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
			CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
			Currency: toCurrency(d.Currency), Amount: d.Amount,
		})
	}
	return gen.ListCustomerRefunds200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetCustomerRefundFormOptions(ctx context.Context, _ gen.GetCustomerRefundFormOptionsRequestObject) (gen.GetCustomerRefundFormOptionsResponseObject, error) {
	options, err := s.sales.CustomerRefunds().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerRefundFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), Customers: toCustomerRefs(options.Customers), CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
	}, nil
}

func (s *Server) GetCustomerRefundFilterOptions(ctx context.Context, _ gen.GetCustomerRefundFilterOptionsRequestObject) (gen.GetCustomerRefundFilterOptionsResponseObject, error) {
	options, err := s.sales.CustomerRefunds().FilterOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerRefundFilterOptions200JSONResponse{
		Customers: toCustomerRefs(options.Customers), CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
	}, nil
}

func (s *Server) SubmitCustomerRefund(ctx context.Context, request gen.SubmitCustomerRefundRequestObject) (gen.SubmitCustomerRefundResponseObject, error) {
	return transition(ctx, request.CustomerRefundId, request.Body, s.sales.CustomerRefunds().Submit, func(d sales.CustomerRefund) gen.SubmitCustomerRefundResponseObject {
		return gen.SubmitCustomerRefund200JSONResponse(toCustomerRefund(d))
	})
}

func (s *Server) ApproveCustomerRefund(ctx context.Context, request gen.ApproveCustomerRefundRequestObject) (gen.ApproveCustomerRefundResponseObject, error) {
	return transition(ctx, request.CustomerRefundId, request.Body, s.sales.CustomerRefunds().Approve, func(d sales.CustomerRefund) gen.ApproveCustomerRefundResponseObject {
		return gen.ApproveCustomerRefund200JSONResponse(toCustomerRefund(d))
	})
}

func (s *Server) ReturnCustomerRefundToDraft(ctx context.Context, request gen.ReturnCustomerRefundToDraftRequestObject) (gen.ReturnCustomerRefundToDraftResponseObject, error) {
	return returnToDraft(ctx, request.CustomerRefundId, request.Body, s.sales.CustomerRefunds().ReturnToDraft, func(d sales.CustomerRefund) gen.ReturnCustomerRefundToDraftResponseObject {
		return gen.ReturnCustomerRefundToDraft200JSONResponse(toCustomerRefund(d))
	})
}

func (s *Server) PostCustomerRefund(ctx context.Context, request gen.PostCustomerRefundRequestObject) (gen.PostCustomerRefundResponseObject, error) {
	return transition(ctx, request.CustomerRefundId, request.Body, s.sales.CustomerRefunds().Post, func(d sales.CustomerRefund) gen.PostCustomerRefundResponseObject {
		return gen.PostCustomerRefund200JSONResponse(toCustomerRefund(d))
	})
}

func (s *Server) VoidCustomerRefund(ctx context.Context, request gen.VoidCustomerRefundRequestObject) (gen.VoidCustomerRefundResponseObject, error) {
	return voidDocument(ctx, request.CustomerRefundId, request.Body, s.sales.CustomerRefunds().Void, func(d sales.CustomerRefund) gen.VoidCustomerRefundResponseObject {
		return gen.VoidCustomerRefund200JSONResponse(toCustomerRefund(d))
	})
}

func customerRefundDraftOf(body gen.CustomerRefundInput) sales.CustomerRefundDraft {
	return sales.CustomerRefundDraft{
		CustomerID: body.CustomerId, CashAccountID: body.CashAccountId, DocumentDate: body.DocumentDate.Time,
		Amount: body.Amount, Reference: valueOr(body.Reference), Notes: valueOr(body.Notes),
	}
}

func toCustomerRefund(d sales.CustomerRefund) gen.CustomerRefund {
	sources := make([]gen.RefundCreditSource, 0, len(d.CreditSources))
	for _, c := range d.CreditSources {
		sources = append(sources, gen.RefundCreditSource{Kind: gen.CreditSourceKind(c.Kind), DocumentId: c.DocumentID, Number: c.Number, Amount: c.Amount})
	}
	return gen.CustomerRefund{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
		Customer:    gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Amount: d.Amount, Reference: optionalString(d.Reference), Notes: optionalString(d.Notes),
		Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate, CreditSources: sources,
		AvailableCredit: d.AvailableCredit, PendingRefunds: toPendingRefunds(d.PendingRefunds),
		Version: int(d.Version), Trail: toDocumentTrail(d.Trail),
	}
}

func toPendingRefunds(refunds []sales.PendingRefund) []gen.PendingCustomerRefund {
	return mapSlice(refunds, func(r sales.PendingRefund) gen.PendingCustomerRefund {
		return gen.PendingCustomerRefund{CustomerRefundId: r.CustomerRefundID, DraftCode: r.DraftCode, Approved: r.Approved, Amount: r.Amount}
	})
}

// customerRefundFilter is what the list and its export keep.
func customerRefundFilter(ctx context.Context, p gen.ListCustomerRefundsParams) sales.CustomerRefundFilter {
	return sales.CustomerRefundFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, customerRefundSteps),
		Status: documentStatusOf(p.Status), CustomerID: p.CustomerId, CashAccountID: p.CashAccountId,
		DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
