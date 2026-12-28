package httpapi

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateSalesInvoice(ctx context.Context, request gen.CreateSalesInvoiceRequestObject) (gen.CreateSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.CreateSalesInvoice(ctx, user.ID, salesInvoiceDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateSalesInvoice201JSONResponse(toSalesInvoice(created)), nil
}

func (s *Server) GetSalesInvoice(ctx context.Context, request gen.GetSalesInvoiceRequestObject) (gen.GetSalesInvoiceResponseObject, error) {
	invoice, err := s.sales.SalesInvoice(ctx, request.SalesInvoiceId)
	if err != nil {
		return nil, err
	}
	return gen.GetSalesInvoice200JSONResponse(toSalesInvoice(invoice)), nil
}

func (s *Server) UpdateSalesInvoice(ctx context.Context, request gen.UpdateSalesInvoiceRequestObject) (gen.UpdateSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := salesInvoiceDraftOf(gen.SalesInvoiceInput{
		CustomerId: body.CustomerId, InvoiceDate: body.InvoiceDate, DueDate: body.DueDate,
		CustomerReference: body.CustomerReference, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := s.sales.UpdateSalesInvoice(ctx, user.ID, request.SalesInvoiceId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateSalesInvoice200JSONResponse(toSalesInvoice(updated)), nil
}

func salesInvoiceDraftOf(body gen.SalesInvoiceInput) sales.SalesInvoiceDraft {
	lines := make([]sales.SalesInvoiceLineInput, 0, len(body.Lines))
	for _, l := range body.Lines {
		lines = append(lines, sales.SalesInvoiceLineInput{
			ItemID:       l.ItemId,
			Description:  l.Description,
			Quantity:     l.Quantity,
			UnitPrice:    l.UnitPrice,
			TaxCodeID:    l.TaxCodeId,
			CostCenterID: l.CostCenterId,
		})
	}
	return sales.SalesInvoiceDraft{
		CustomerID:        body.CustomerId,
		InvoiceDate:       body.InvoiceDate.Time,
		DueDate:           body.DueDate.Time,
		CustomerReference: valueOr(body.CustomerReference),
		Notes:             valueOr(body.Notes),
		Lines:             lines,
	}
}

func toSalesInvoice(i sales.SalesInvoice) gen.SalesInvoice {
	lines := make([]gen.SalesInvoiceLine, 0, len(i.Lines))
	for _, l := range i.Lines {
		line := gen.SalesInvoiceLine{
			LineNo:         int(l.LineNo),
			Item:           gen.ItemRef{Id: l.Item.ID, Code: l.Item.Code, Name: l.Item.Name},
			Description:    l.Description,
			Quantity:       l.Quantity,
			Unit:           l.Unit,
			UnitPrice:      l.UnitPrice,
			Amount:         l.Amount,
			DppAmount:      l.DPPAmount,
			PpnAmount:      l.PPNAmount,
			RevenueAccount: toAccountRef(l.RevenueAccount),
			Cancelled:      l.Cancelled,
		}
		if l.TaxCode != nil {
			ref := toTaxCodeRef(*l.TaxCode)
			line.TaxCode = &ref
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	return gen.SalesInvoice{
		Id:                i.ID,
		DraftCode:         i.DraftCode,
		Number:            i.Number,
		Status:            gen.DocumentStatus(i.Status),
		Customer:          gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
		InvoiceDate:       openapi_types.Date{Time: i.InvoiceDate},
		DueDate:           openapi_types.Date{Time: i.DueDate},
		CustomerReference: optionalString(i.CustomerReference),
		Notes:             optionalString(i.Notes),
		Currency:          toCurrency(i.Currency),
		ExchangeRate:      i.ExchangeRate,
		Lines:             lines,
		Subtotal:          i.Subtotal,
		TotalDpp:          i.TotalDPP,
		TotalPpn:          i.TotalPPN,
		Total:             i.Total,
		EstimatedPph23:    i.EstimatedPPh23,
		Version:           int(i.Version),
		BilledCustomer:    toBilledCustomer(i.BilledCustomer),
		PaymentTerm:       toInvoicePaymentTerm(i.PaymentTerm),
		TaxInvoice:        toTaxInvoice(i.TaxInvoice),
		Settlement:        toSettlement(i.Settlement),
		Trail:             toDocumentTrail(i.Trail),

		TotalAfterCreditNotes: i.TotalAfterCreditNotes,
	}
}

// toInvoiceTaxCode is a Tax Code as a document form previews it.
func toInvoiceTaxCode(t finance.TaxCodeRef) gen.InvoiceTaxCode {
	return gen.InvoiceTaxCode{
		Id: t.ID, Code: t.Code, Name: t.Name,
		DppNumerator: int(t.DPPNumerator), DppDenominator: int(t.DPPDenominator), PpnRate: t.PPNRate, Pph23Rate: t.PPh23Rate,
	}
}

func toTaxInvoice(t *finance.TaxInvoice) *gen.TaxInvoice {
	if t == nil {
		return nil
	}
	return &gen.TaxInvoice{Number: t.Number, Date: openapi_types.Date{Time: t.Date}, RecordedAt: t.RecordedAt, RecordedBy: *toUserRef(t.RecordedBy)}
}

func optionalDate(d *time.Time) *openapi_types.Date {
	if d == nil {
		return nil
	}
	return &openapi_types.Date{Time: *d}
}

func optionalJournalEntry(e *finance.JournalEntry) *gen.JournalEntry {
	if e == nil {
		return nil
	}
	entry := toJournalEntry(*e)
	return &entry
}

func (s *Server) DeleteSalesInvoice(ctx context.Context, request gen.DeleteSalesInvoiceRequestObject) (gen.DeleteSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.DeleteSalesInvoice(ctx, user.ID, request.SalesInvoiceId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteSalesInvoice204Response{}, nil
}

func (s *Server) GetSalesInvoiceFormOptions(ctx context.Context, _ gen.GetSalesInvoiceFormOptionsRequestObject) (gen.GetSalesInvoiceFormOptionsResponseObject, error) {
	options, err := s.sales.SalesInvoiceFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	body := gen.SalesInvoiceFormOptions{
		Currency:    toCurrency(options.Currency),
		Customers:   make([]gen.InvoiceCustomer, 0, len(options.Customers)),
		Items:       make([]gen.InvoiceItem, 0, len(options.Items)),
		CostCenters: make([]gen.CostCenterRef, 0, len(options.CostCenters)),
	}
	for _, c := range options.Customers {
		body.Customers = append(body.Customers, gen.InvoiceCustomer{
			Id: c.ID, Code: c.Code, Name: c.Name, Npwp: c.NPWP, Nitku: c.NITKU, BillingAddress: c.BillingAddress, PaymentTerm: toPaymentTermRef(c.PaymentTerm),
			WithholdsPph23: c.WithholdsPPh23,
		})
	}
	for _, i := range options.Items {
		body.Items = append(body.Items, gen.InvoiceItem{
			Id: i.ID, Code: i.Code, Name: i.Name, Unit: i.Unit, DefaultTaxCodeId: i.DefaultTaxCodeID,
		})
	}
	body.TaxCodes = mapSlice(options.TaxCodes, toInvoiceTaxCode)
	for _, c := range options.CostCenters {
		body.CostCenters = append(body.CostCenters, toCostCenterRef(c))
	}
	return gen.GetSalesInvoiceFormOptions200JSONResponse(body), nil
}

func (s *Server) ListSalesInvoices(ctx context.Context, request gen.ListSalesInvoicesRequestObject) (gen.ListSalesInvoicesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	filter := sales.SalesInvoiceFilter{
		CustomerID:         params.CustomerId,
		Status:             documentStatusOf(params.Status),
		InvoiceDateFrom:    dateOf(params.InvoiceDateFrom),
		InvoiceDateTo:      dateOf(params.InvoiceDateTo),
		DueDateFrom:        dateOf(params.DueDateFrom),
		DueDateTo:          dateOf(params.DueDateTo),
		TaxInvoiceRecorded: params.TaxInvoiceRecorded,
		SettlementStatus:   settlementStatusOf(params.SettlementStatus),
	}
	page, err := s.sales.SalesInvoices(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.SalesInvoiceSummary, 0, len(page.Items))
	for _, i := range page.Items {
		outstanding, settlementStatus := standingFields(i.Settlement)
		items = append(items, gen.SalesInvoiceSummary{
			Id:                 i.ID,
			DraftCode:          i.DraftCode,
			Number:             i.Number,
			Status:             gen.DocumentStatus(i.Status),
			Customer:           gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
			InvoiceDate:        openapi_types.Date{Time: i.InvoiceDate},
			DueDate:            openapi_types.Date{Time: i.DueDate},
			Currency:           toCurrency(i.Currency),
			Total:              i.Total,
			TaxInvoiceNumber:   i.TaxInvoiceNumber,
			AwaitingTaxInvoice: i.AwaitingTaxInvoice,
			Outstanding:        outstanding,
			SettlementStatus:   settlementStatus,
		})
	}
	return gen.ListSalesInvoices200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) GetSalesInvoiceFilterOptions(ctx context.Context, _ gen.GetSalesInvoiceFilterOptionsRequestObject) (gen.GetSalesInvoiceFilterOptionsResponseObject, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	body := gen.SalesInvoiceFilterOptions{Customers: make([]gen.CustomerRef, 0, len(customers))}
	for _, c := range customers {
		body.Customers = append(body.Customers, gen.CustomerRef{Id: c.ID, Code: c.Code, Name: c.Name})
	}
	return gen.GetSalesInvoiceFilterOptions200JSONResponse(body), nil
}

func toBilledCustomer(c *sales.BilledCustomer) *gen.BilledCustomer {
	if c == nil {
		return nil
	}
	return &gen.BilledCustomer{Name: c.Name, Npwp: c.NPWP, Nitku: c.NITKU, BillingAddress: c.BillingAddress}
}

func optionalUserRef(u *core.UserRef) *gen.UserRef {
	if u == nil {
		return nil
	}
	return toUserRef(*u)
}

func (s *Server) SubmitSalesInvoice(ctx context.Context, request gen.SubmitSalesInvoiceRequestObject) (gen.SubmitSalesInvoiceResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.SubmitSalesInvoice, func(i sales.SalesInvoice) gen.SubmitSalesInvoiceResponseObject {
		return gen.SubmitSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) RecordSalesInvoiceTaxInvoice(ctx context.Context, request gen.RecordSalesInvoiceTaxInvoiceRequestObject) (gen.RecordSalesInvoiceTaxInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	recorded, err := s.sales.RecordTaxInvoice(ctx, user.ID, request.SalesInvoiceId, finance.TaxInvoiceInput{
		Number: request.Body.Number, Date: request.Body.Date.Time,
	})
	if err != nil {
		return nil, err
	}
	return gen.RecordSalesInvoiceTaxInvoice200JSONResponse(toSalesInvoice(recorded)), nil
}

func (s *Server) ReturnSalesInvoiceToDraft(ctx context.Context, request gen.ReturnSalesInvoiceToDraftRequestObject) (gen.ReturnSalesInvoiceToDraftResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.ReturnSalesInvoiceToDraft, func(i sales.SalesInvoice) gen.ReturnSalesInvoiceToDraftResponseObject {
		return gen.ReturnSalesInvoiceToDraft200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) PostSalesInvoice(ctx context.Context, request gen.PostSalesInvoiceRequestObject) (gen.PostSalesInvoiceResponseObject, error) {
	return transition(ctx, request.SalesInvoiceId, request.Body, s.sales.PostSalesInvoice, func(i sales.SalesInvoice) gen.PostSalesInvoiceResponseObject {
		return gen.PostSalesInvoice200JSONResponse(toSalesInvoice(i))
	})
}

func (s *Server) VoidSalesInvoice(ctx context.Context, request gen.VoidSalesInvoiceRequestObject) (gen.VoidSalesInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	voided, err := s.sales.VoidSalesInvoice(ctx, user.ID, request.SalesInvoiceId, request.Body.Version, finance.DocumentVoid{
		Date: request.Body.VoidDate.Time, Reason: request.Body.Reason,
	})
	if err != nil {
		return nil, err
	}
	return gen.VoidSalesInvoice200JSONResponse(toSalesInvoice(voided)), nil
}
