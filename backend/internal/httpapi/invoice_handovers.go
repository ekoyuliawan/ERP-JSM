package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateInvoiceHandover(ctx context.Context, request gen.CreateInvoiceHandoverRequestObject) (gen.CreateInvoiceHandoverResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	by, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	body := request.Body
	enclosures := make([]sales.HandoverEnclosure, 0, len(body.Enclosures))
	for _, e := range body.Enclosures {
		enclosures = append(enclosures, sales.HandoverEnclosure(e))
	}
	created, err := s.sales.CreateInvoiceHandover(ctx, by, handoverKindsOf(user), sales.InvoiceHandoverDraft{
		CustomerID: body.CustomerId, HandoverDate: body.HandoverDate.Time, InvoiceIDs: body.InvoiceIds, Enclosures: enclosures,
		OtherEnclosures: valueOr(body.OtherEnclosures), Notes: valueOr(body.Notes),
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateInvoiceHandover201JSONResponse(toInvoiceHandover(created)), nil
}

func (s *Server) GetInvoiceHandover(ctx context.Context, request gen.GetInvoiceHandoverRequestObject) (gen.GetInvoiceHandoverResponseObject, error) {
	handover, err := s.sales.InvoiceHandover(ctx, request.InvoiceHandoverId)
	if err != nil {
		return nil, err
	}
	return gen.GetInvoiceHandover200JSONResponse(toInvoiceHandover(handover)), nil
}

func (s *Server) ListInvoiceHandovers(ctx context.Context, request gen.ListInvoiceHandoversRequestObject) (gen.ListInvoiceHandoversResponseObject, error) {
	params := request.Params
	window, err := pageOf(params.Page, params.PageSize)
	if err != nil {
		return nil, err
	}
	var status *sales.HandoverStatus
	if params.Status != nil {
		status = new(sales.HandoverStatus(*params.Status))
	}
	page, err := s.sales.InvoiceHandovers(ctx, sales.InvoiceHandoverFilter{
		Status: status, CustomerID: params.CustomerId, SalesInvoiceID: params.SalesInvoiceId,
		DateFrom: dateOf(params.DateFrom), DateTo: dateOf(params.DateTo),
		Search: textOf(params.Search), Queue: handoverQueueOf(params.Queue), Sort: textOf(params.Sort),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.InvoiceHandoverSummary, 0, len(page.Items))
	for _, h := range page.Items {
		item := gen.InvoiceHandoverSummary{
			Id: h.ID, Number: h.Number, Status: gen.InvoiceHandoverStatus(h.Status),
			Customer:     gen.CustomerRef{Id: h.Customer.ID, Code: h.Customer.Code, Name: h.Customer.Name},
			HandoverDate: openapi_types.Date{Time: h.HandoverDate}, RecipientName: optionalString(h.RecipientName),
			Total: h.Total, Currency: toCurrency(h.Currency),
		}
		if h.ReceivedDate != nil {
			item.ReceivedDate = &openapi_types.Date{Time: *h.ReceivedDate}
		}
		items = append(items, item)
	}
	var summary gen.InvoiceHandoverListSummary
	summary.Queues.All, summary.Queues.Awaiting = int(page.Summary.All), int(page.Summary.Awaiting)
	summary.Counted.Count, summary.Counted.Total = int(page.Summary.Counted), page.Summary.Total
	return gen.ListInvoiceHandovers200JSONResponse{Items: items, Total: int(page.Total), Summary: summary}, nil
}

// handoverQueueOf is the list's queue parameter; a value there is none of is refused by the service.
func handoverQueueOf(queue *string) *sales.HandoverStatus {
	if queue == nil {
		return nil
	}
	return new(sales.HandoverStatus(*queue))
}

func (s *Server) RecordInvoiceHandoverReceipt(ctx context.Context, request gen.RecordInvoiceHandoverReceiptRequestObject) (gen.RecordInvoiceHandoverReceiptResponseObject, error) {
	by, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	handover, err := s.sales.RecordInvoiceHandoverReceipt(ctx, by, request.InvoiceHandoverId, sales.HandoverReceiptInput{
		RecipientName: request.Body.RecipientName, ReceivedDate: request.Body.ReceivedDate.Time,
	}, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.RecordInvoiceHandoverReceipt200JSONResponse(toInvoiceHandover(handover)), nil
}

func (s *Server) CancelInvoiceHandover(ctx context.Context, request gen.CancelInvoiceHandoverRequestObject) (gen.CancelInvoiceHandoverResponseObject, error) {
	by, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	handover, err := s.sales.CancelInvoiceHandover(ctx, by, request.InvoiceHandoverId, request.Body.Reason, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.CancelInvoiceHandover200JSONResponse(toInvoiceHandover(handover)), nil
}

func (s *Server) GetInvoiceHandoverFormOptions(ctx context.Context, request gen.GetInvoiceHandoverFormOptionsRequestObject) (gen.GetInvoiceHandoverFormOptionsResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	options, err := s.sales.InvoiceHandoverFormOptions(ctx, handoverKindsOf(user), request.Params.CustomerId)
	if err != nil {
		return nil, err
	}
	return gen.GetInvoiceHandoverFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), Customers: toCustomerRefs(options.Customers), Invoices: toHandoverInvoices(options.Invoices),
	}, nil
}

func (s *Server) GetInvoiceHandoverFilterOptions(ctx context.Context, _ gen.GetInvoiceHandoverFilterOptionsRequestObject) (gen.GetInvoiceHandoverFilterOptionsResponseObject, error) {
	customers, err := s.sales.InvoiceHandoverCustomers(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetInvoiceHandoverFilterOptions200JSONResponse{Customers: toCustomerRefs(customers)}, nil
}

// handoverKindsOf are the bills user may read, so may hand over.
func handoverKindsOf(user core.User) sales.HandoverKinds {
	kinds := sales.HandoverKinds{}
	if user.Can(core.Permission(gen.PermissionSalesInvoiceRead)) {
		kinds = append(kinds, sales.JournalSourceSalesInvoice)
	}
	if user.Can(core.Permission(gen.PermissionCustomerDepositRead)) {
		kinds = append(kinds, sales.JournalSourceCustomerDeposit)
	}
	return kinds
}

func toHandoverInvoices(invoices []sales.HandoverInvoice) []gen.InvoiceHandoverInvoice {
	out := make([]gen.InvoiceHandoverInvoice, 0, len(invoices))
	for _, i := range invoices {
		out = append(out, gen.InvoiceHandoverInvoice{
			Id: i.ID, Kind: gen.InvoiceHandoverDocumentKind(i.Kind), Number: i.Number, Status: gen.DocumentStatus(i.Status),
			InvoiceDate: openapi_types.Date{Time: i.InvoiceDate}, DueDate: openapi_types.Date{Time: i.DueDate},
			TaxInvoiceNumber: optionalString(i.TaxInvoiceNumber), Total: i.Total,
		})
	}
	return out
}

func toInvoiceHandover(h sales.InvoiceHandover) gen.InvoiceHandover {
	enclosures := make([]gen.InvoiceHandoverEnclosure, 0, len(h.Enclosures))
	for _, e := range h.Enclosures {
		enclosures = append(enclosures, gen.InvoiceHandoverEnclosure(e))
	}
	out := gen.InvoiceHandover{
		Id: h.ID, Number: h.Number, Status: gen.InvoiceHandoverStatus(h.Status),
		Customer:       gen.CustomerRef{Id: h.Customer.ID, Code: h.Customer.Code, Name: h.Customer.Name},
		BillingAddress: h.BillingAddress, HandoverDate: openapi_types.Date{Time: h.HandoverDate}, Enclosures: enclosures,
		OtherEnclosures: optionalString(h.OtherEnclosures), Notes: optionalString(h.Notes),
		Invoices: toHandoverInvoices(h.Invoices), Total: h.Total, Currency: toCurrency(h.Currency),
		Version: int(h.Version), CreatedAt: h.CreatedAt, CreatedBy: *toUserRef(h.CreatedBy),
	}
	if r := h.Receipt; r != nil {
		out.Receipt = &gen.InvoiceHandoverReceipt{
			RecipientName: r.RecipientName, ReceivedDate: openapi_types.Date{Time: r.ReceivedDate},
			RecordedAt: r.RecordedAt, RecordedBy: *toUserRef(r.RecordedBy),
		}
	}
	if c := h.Cancellation; c != nil {
		out.Cancellation = &gen.InvoiceHandoverCancellation{Reason: c.Reason, CancelledAt: c.At, CancelledBy: *toUserRef(c.By)}
	}
	return out
}
