package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateCreditNote(ctx context.Context, request gen.CreateCreditNoteRequestObject) (gen.CreateCreditNoteResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.CreditNotes().Create(ctx, user.ID, creditNoteDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCreditNote201JSONResponse(toCreditNote(created)), nil
}

func (s *Server) GetCreditNote(ctx context.Context, request gen.GetCreditNoteRequestObject) (gen.GetCreditNoteResponseObject, error) {
	document, err := s.sales.CreditNotes().Get(ctx, request.CreditNoteId)
	if err != nil {
		return nil, err
	}
	return gen.GetCreditNote200JSONResponse(toCreditNote(document)), nil
}

func (s *Server) UpdateCreditNote(ctx context.Context, request gen.UpdateCreditNoteRequestObject) (gen.UpdateCreditNoteResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := creditNoteDraftOf(gen.CreditNoteInput{
		SalesInvoiceId: body.SalesInvoiceId, DocumentDate: body.DocumentDate, Reason: body.Reason,
		BuyerNoteNumber: body.BuyerNoteNumber, BuyerNoteDate: body.BuyerNoteDate, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := s.sales.CreditNotes().Update(ctx, user.ID, request.CreditNoteId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCreditNote200JSONResponse(toCreditNote(updated)), nil
}

func (s *Server) DeleteCreditNote(ctx context.Context, request gen.DeleteCreditNoteRequestObject) (gen.DeleteCreditNoteResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.CreditNotes().Delete(ctx, user.ID, request.CreditNoteId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteCreditNote204Response{}, nil
}

func (s *Server) ListCreditNotes(ctx context.Context, request gen.ListCreditNotesRequestObject) (gen.ListCreditNotesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.sales.CreditNotes().List(ctx, creditNoteFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	items := mapSlice(page.Items, func(d sales.CreditNoteSummary) gen.CreditNoteSummary {
		return gen.CreditNoteSummary{
			Returned: d.Returned, Provisional: d.Provisional,
			Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
			Customer:     gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
			SalesInvoice: toCreditNoteInvoiceRef(d.SalesInvoice), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
			Currency: toCurrency(d.Currency), Total: d.Total,
		}
	})
	return gen.ListCreditNotes200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetCreditNoteFormOptions(ctx context.Context, _ gen.GetCreditNoteFormOptionsRequestObject) (gen.GetCreditNoteFormOptionsResponseObject, error) {
	options, err := s.sales.CreditNotes().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCreditNoteFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency),
		Invoices: mapSlice(options.Invoices, func(i sales.CancellableInvoice) gen.CancellableInvoice {
			return gen.CancellableInvoice{
				Id: i.ID, Number: i.Number, InvoiceDate: openapi_types.Date{Time: i.InvoiceDate},
				Customer: gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
				Total:    i.Total, PpnCollectedByCustomer: i.PPNCollectedByCustomer, Outstanding: i.Outstanding, Pph23WithheldLeft: i.PPh23WithheldLeft, DepositPph23WithheldLeft: i.DepositPPh23WithheldLeft, Tax: toCreditNoteInvoiceTax(i.Tax),
			}
		}),
	}, nil
}

func (s *Server) GetCreditNoteFilterOptions(ctx context.Context, _ gen.GetCreditNoteFilterOptionsRequestObject) (gen.GetCreditNoteFilterOptionsResponseObject, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCreditNoteFilterOptions200JSONResponse{Customers: toCustomerRefs(customers)}, nil
}

func (s *Server) ListCancellableLines(ctx context.Context, request gen.ListCancellableLinesRequestObject) (gen.ListCancellableLinesResponseObject, error) {
	lines, err := s.sales.CancellableLines(ctx, request.Params.SalesInvoiceId)
	if err != nil {
		return nil, err
	}
	return gen.ListCancellableLines200JSONResponse{Items: mapSlice(lines, func(l sales.CancellableLine) gen.CancellableLine {
		line := gen.CancellableLine{
			InvoiceLineNo: int(l.InvoiceLineNo), Item: gen.ItemRef{Id: l.Item.ID, Code: l.Item.Code, Name: l.Item.Name},
			Description: l.Description, Amount: l.Amount, Cancelled: l.Cancelled, DppLeft: l.DPPLeft, PpnLeft: l.PPNLeft, RevenueAccount: toAccountRef(l.RevenueAccount),
		}
		if l.TaxCode != nil {
			line.TaxCode = &gen.InvoiceTaxCode{
				Id: l.TaxCode.ID, Code: l.TaxCode.Code, Name: l.TaxCode.Name,
				DppNumerator: int(l.TaxCode.DPPNumerator), DppDenominator: int(l.TaxCode.DPPDenominator),
				PpnRate: l.TaxCode.PPNRate, Pph23Rate: l.TaxCode.PPh23Rate,
			}
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		return line
	})}, nil
}

func (s *Server) SubmitCreditNote(ctx context.Context, request gen.SubmitCreditNoteRequestObject) (gen.SubmitCreditNoteResponseObject, error) {
	return transition(ctx, request.CreditNoteId, request.Body, s.sales.CreditNotes().Submit, func(d sales.CreditNote) gen.SubmitCreditNoteResponseObject {
		return gen.SubmitCreditNote200JSONResponse(toCreditNote(d))
	})
}

func (s *Server) ApproveCreditNote(ctx context.Context, request gen.ApproveCreditNoteRequestObject) (gen.ApproveCreditNoteResponseObject, error) {
	return transition(ctx, request.CreditNoteId, request.Body, s.sales.CreditNotes().Approve, func(d sales.CreditNote) gen.ApproveCreditNoteResponseObject {
		return gen.ApproveCreditNote200JSONResponse(toCreditNote(d))
	})
}

func (s *Server) ReturnCreditNoteToDraft(ctx context.Context, request gen.ReturnCreditNoteToDraftRequestObject) (gen.ReturnCreditNoteToDraftResponseObject, error) {
	return returnToDraft(ctx, request.CreditNoteId, request.Body, s.sales.CreditNotes().ReturnToDraft, func(d sales.CreditNote) gen.ReturnCreditNoteToDraftResponseObject {
		return gen.ReturnCreditNoteToDraft200JSONResponse(toCreditNote(d))
	})
}

func (s *Server) PostCreditNote(ctx context.Context, request gen.PostCreditNoteRequestObject) (gen.PostCreditNoteResponseObject, error) {
	return transition(ctx, request.CreditNoteId, request.Body, s.sales.CreditNotes().Post, func(d sales.CreditNote) gen.PostCreditNoteResponseObject {
		return gen.PostCreditNote200JSONResponse(toCreditNote(d))
	})
}

func (s *Server) VoidCreditNote(ctx context.Context, request gen.VoidCreditNoteRequestObject) (gen.VoidCreditNoteResponseObject, error) {
	return voidDocument(ctx, request.CreditNoteId, request.Body, s.sales.CreditNotes().Void, func(d sales.CreditNote) gen.VoidCreditNoteResponseObject {
		return gen.VoidCreditNote200JSONResponse(toCreditNote(d))
	})
}

func creditNoteDraftOf(body gen.CreditNoteInput) sales.CreditNoteDraft {
	return sales.CreditNoteDraft{
		SalesInvoiceID: body.SalesInvoiceId, DocumentDate: body.DocumentDate.Time, Reason: body.Reason,
		BuyerNoteNumber: valueOr(body.BuyerNoteNumber), BuyerNoteDate: dateOf(body.BuyerNoteDate), Notes: valueOr(body.Notes),
		Lines: mapSlice(body.Lines, func(l gen.CreditNoteLineInput) sales.CreditNoteLineInput {
			return sales.CreditNoteLineInput{InvoiceLineNo: int32(l.InvoiceLineNo), Amount: nullDecimalOf(l.Amount)} //nolint:gosec // a line number far below int32.
		}),
	}
}

func toCreditNoteInvoiceRef(i sales.CreditNoteInvoice) gen.CreditNoteInvoiceRef {
	return gen.CreditNoteInvoiceRef{Id: i.ID, Number: i.Number, InvoiceDate: openapi_types.Date{Time: i.InvoiceDate}}
}

func toCreditNoteInvoiceTax(t sales.CreditNoteInvoiceTax) gen.CreditNoteInvoiceTax {
	return gen.CreditNoteInvoiceTax{TotalPpn: t.TotalPPN, TaxInvoiceNumber: t.TaxInvoiceNumber}
}

func toCreditNote(d sales.CreditNote) gen.CreditNote {
	lines := mapSlice(d.Lines, func(l sales.CreditNoteLine) gen.CreditNoteLine {
		line := gen.CreditNoteLine{
			LineNo: int(l.LineNo), InvoiceLineNo: int(l.InvoiceLineNo), Item: gen.ItemRef{Id: l.Item.ID, Code: l.Item.Code, Name: l.Item.Name},
			Description: l.Description, InvoiceLineAmount: l.InvoiceLineAmount, Incomplete: l.Incomplete,
			Amount: optionalDecimal(l.Amount), DppAmount: optionalDecimal(l.DPPAmount), PpnAmount: optionalDecimal(l.PPNAmount),
			RevenueAccount: toAccountRef(l.RevenueAccount),
		}
		if l.TaxCode != nil {
			ref := toTaxCodeRef(*l.TaxCode)
			line.TaxCode = &ref
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		return line
	})
	return gen.CreditNote{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
		Customer:     gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
		SalesInvoice: toCreditNoteInvoiceRef(d.SalesInvoice), InvoiceTax: toCreditNoteInvoiceTax(d.InvoiceTax), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Reason: d.Reason, BuyerNoteNumber: optionalString(d.BuyerNoteNumber), BuyerNoteDate: optionalDate(d.BuyerNoteDate),
		Notes: optionalString(d.Notes), Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate, Lines: lines,
		Subtotal: d.Subtotal, TotalDpp: d.TotalDPP, TotalPpn: d.TotalPPN, Total: d.Total,
		PpnCollectedByCustomer: d.PPNCollectedByCustomer, VatCollector: gen.VATCollector(d.VATCollector), PpnCollected: d.PPNCollected, NetTotal: d.NetTotal, InvoiceReduction: d.InvoiceReduction, CreditAmount: d.CreditAmount, Pph23Correction: d.PPh23Correction, Version: int(d.Version), Trail: toDocumentTrail(d.Trail),
		Provisional: d.Provisional,
	}
}

// creditNoteFilter is what the list and its export keep.
func creditNoteFilter(ctx context.Context, p gen.ListCreditNotesParams) sales.CreditNoteFilter {
	return sales.CreditNoteFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, creditNoteSteps),
		Status: documentStatusOf(p.Status), CustomerID: p.CustomerId, DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
