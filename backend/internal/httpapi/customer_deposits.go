package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Uang Muka Pelanggan is a Faktur Penjualan of one value (ADR 0023), so these handlers share the ones
// of sales_invoices.go and only map its one line to and from the single value of the wire.

func (s *Server) ListCustomerDeposits(ctx context.Context, request gen.ListCustomerDepositsRequestObject) (gen.ListCustomerDepositsResponseObject, error) {
	page, err := listInvoices(ctx, s.sales.CustomerDeposits(), customerDepositSteps, gen.ListSalesInvoicesParams(request.Params))
	if err != nil {
		return nil, err
	}
	return gen.ListCustomerDeposits200JSONResponse(page), nil
}

func (s *Server) CreateCustomerDeposit(ctx context.Context, request gen.CreateCustomerDepositRequestObject) (gen.CreateCustomerDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	draft, err := customerDepositDraftOf(*request.Body)
	if err != nil {
		return nil, err
	}
	created, err := s.sales.CustomerDeposits().Create(ctx, user.ID, draft)
	if err != nil {
		return nil, err
	}
	return gen.CreateCustomerDeposit201JSONResponse(toCustomerDeposit(created)), nil
}

func (s *Server) GetCustomerDeposit(ctx context.Context, request gen.GetCustomerDepositRequestObject) (gen.GetCustomerDepositResponseObject, error) {
	deposit, err := s.sales.CustomerDeposits().Get(ctx, request.CustomerDepositId)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerDeposit200JSONResponse(toCustomerDeposit(deposit)), nil
}

func (s *Server) UpdateCustomerDeposit(ctx context.Context, request gen.UpdateCustomerDepositRequestObject) (gen.UpdateCustomerDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft, err := customerDepositDraftOf(gen.CustomerDepositInput{
		CustomerId: body.CustomerId, InvoiceDate: body.InvoiceDate, DueDate: body.DueDate, CustomerReference: body.CustomerReference,
		Notes: body.Notes, Description: body.Description, Amount: body.Amount, TaxCodeId: body.TaxCodeId,
		PpnCollectedByCustomer: body.PpnCollectedByCustomer,
	})
	if err != nil {
		return nil, err
	}
	updated, err := s.sales.CustomerDeposits().Update(ctx, user.ID, request.CustomerDepositId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCustomerDeposit200JSONResponse(toCustomerDeposit(updated)), nil
}

func (s *Server) DeleteCustomerDeposit(ctx context.Context, request gen.DeleteCustomerDepositRequestObject) (gen.DeleteCustomerDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.CustomerDeposits().Delete(ctx, user.ID, request.CustomerDepositId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteCustomerDeposit204Response{}, nil
}

func (s *Server) SubmitCustomerDeposit(ctx context.Context, request gen.SubmitCustomerDepositRequestObject) (gen.SubmitCustomerDepositResponseObject, error) {
	return transition(ctx, request.CustomerDepositId, request.Body, s.sales.CustomerDeposits().Submit, func(i sales.SalesInvoice) gen.SubmitCustomerDepositResponseObject {
		return gen.SubmitCustomerDeposit200JSONResponse(toCustomerDeposit(i))
	})
}

func (s *Server) ApproveCustomerDeposit(ctx context.Context, request gen.ApproveCustomerDepositRequestObject) (gen.ApproveCustomerDepositResponseObject, error) {
	return transition(ctx, request.CustomerDepositId, request.Body, s.sales.CustomerDeposits().Approve, func(i sales.SalesInvoice) gen.ApproveCustomerDepositResponseObject {
		return gen.ApproveCustomerDeposit200JSONResponse(toCustomerDeposit(i))
	})
}

func (s *Server) ReturnCustomerDepositToDraft(ctx context.Context, request gen.ReturnCustomerDepositToDraftRequestObject) (gen.ReturnCustomerDepositToDraftResponseObject, error) {
	return returnToDraft(ctx, request.CustomerDepositId, request.Body, s.sales.CustomerDeposits().ReturnToDraft, func(i sales.SalesInvoice) gen.ReturnCustomerDepositToDraftResponseObject {
		return gen.ReturnCustomerDepositToDraft200JSONResponse(toCustomerDeposit(i))
	})
}

func (s *Server) PostCustomerDeposit(ctx context.Context, request gen.PostCustomerDepositRequestObject) (gen.PostCustomerDepositResponseObject, error) {
	return transition(ctx, request.CustomerDepositId, request.Body, s.sales.CustomerDeposits().Post, func(i sales.SalesInvoice) gen.PostCustomerDepositResponseObject {
		return gen.PostCustomerDeposit200JSONResponse(toCustomerDeposit(i))
	})
}

func (s *Server) VoidCustomerDeposit(ctx context.Context, request gen.VoidCustomerDepositRequestObject) (gen.VoidCustomerDepositResponseObject, error) {
	return voidDocument(ctx, request.CustomerDepositId, request.Body, s.sales.CustomerDeposits().Void, func(i sales.SalesInvoice) gen.VoidCustomerDepositResponseObject {
		return gen.VoidCustomerDeposit200JSONResponse(toCustomerDeposit(i))
	})
}

func (s *Server) RecordCustomerDepositTaxInvoice(ctx context.Context, request gen.RecordCustomerDepositTaxInvoiceRequestObject) (gen.RecordCustomerDepositTaxInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	// The operation asks for the Permission of the Faktur Pajak; seeing the document asks for its own.
	if !user.Can(core.Permission(gen.PermissionCustomerDepositRead)) {
		return nil, errPermissionDenied
	}
	recorded, err := recordInvoiceTaxInvoice(ctx, s.sales.CustomerDeposits(), request.CustomerDepositId, request.Body)
	if err != nil {
		return nil, err
	}
	return gen.RecordCustomerDepositTaxInvoice200JSONResponse(toCustomerDeposit(recorded)), nil
}

func (s *Server) GetCustomerDepositFormOptions(ctx context.Context, _ gen.GetCustomerDepositFormOptionsRequestObject) (gen.GetCustomerDepositFormOptionsResponseObject, error) {
	options, err := s.sales.CustomerDeposits().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerDepositFormOptions200JSONResponse{
		Currency:  toCurrency(options.Currency),
		Customers: mapSlice(options.Customers, toInvoiceCustomer),
		TaxCodes:  mapSlice(options.TaxCodes, toInvoiceTaxCode),
	}, nil
}

func (s *Server) GetCustomerDepositFilterOptions(ctx context.Context, _ gen.GetCustomerDepositFilterOptionsRequestObject) (gen.GetCustomerDepositFilterOptionsResponseObject, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerDepositFilterOptions200JSONResponse{Customers: toCustomerRefs(customers)}, nil
}

// customerDepositDraftOf is the one line a Uang Muka Pelanggan is kept as.
func customerDepositDraftOf(body gen.CustomerDepositInput) (sales.SalesInvoiceDraft, error) {
	collected, err := ppnCollectedByCustomer(body.PpnCollectedByCustomer)
	if err != nil {
		return sales.SalesInvoiceDraft{}, err
	}
	return sales.SalesInvoiceDraft{
		CustomerID:        body.CustomerId,
		InvoiceDate:       body.InvoiceDate.Time,
		DueDate:           body.DueDate.Time,
		CustomerReference: valueOr(body.CustomerReference),
		Notes:             valueOr(body.Notes),
		Lines:             []sales.SalesInvoiceLineInput{customerDepositLine(body)},

		PPNCollectedByCustomer: collected,
	}, nil
}

// customerDepositLine is the one Nominal of body as a line: a quantity of 1 at that price, or neither
// while the Nominal is not filled in.
func customerDepositLine(body gen.CustomerDepositInput) sales.SalesInvoiceLineInput {
	line := sales.SalesInvoiceLineInput{
		Description: valueOr(body.Description),
		UnitPrice:   nullDecimalOf(body.Amount),
		TaxCodeID:   body.TaxCodeId,
	}
	if body.Amount != nil {
		line.Quantity = decimal.NewNullDecimal(decimal.NewFromInt(1))
	}
	return line
}

func toCustomerDeposit(i sales.SalesInvoice) gen.CustomerDeposit {
	// Saving writes exactly one line (sales.arDocument), none while the Draf has nothing to put in it.
	var line sales.SalesInvoiceLine
	if len(i.Lines) > 0 {
		line = i.Lines[0]
	}
	deposit := gen.CustomerDeposit{
		Id:                i.ID,
		DraftCode:         i.DraftCode,
		Number:            i.Number,
		Status:            gen.DocumentStatus(i.Status),
		ApprovalState:     approvalStateOf(i.ApprovalState),
		Customer:          gen.CustomerRef{Id: i.Customer.ID, Code: i.Customer.Code, Name: i.Customer.Name},
		InvoiceDate:       openapi_types.Date{Time: i.InvoiceDate},
		DueDate:           openapi_types.Date{Time: i.DueDate},
		CustomerReference: optionalString(i.CustomerReference),
		Notes:             optionalString(i.Notes),
		Currency:          toCurrency(i.Currency),
		ExchangeRate:      i.ExchangeRate,

		Description: line.Description,
		Amount:      optionalDecimal(line.UnitPrice),
		DppAmount:   optionalDecimal(line.DPPAmount),
		PpnAmount:   optionalDecimal(line.PPNAmount),
		Provisional: i.Provisional,

		Total:                  i.Total,
		NetTotal:               i.NetTotal,
		VatCollector:           gen.VATCollector(i.VATCollector),
		PpnCollectedByCustomer: i.PPNCollectedByCustomer,
		PpnCollected:           i.PPNCollected,

		EstimatedPph23: i.EstimatedPPh23,
		Version:        int(i.Version),
		BilledCustomer: toBilledCustomer(i.BilledCustomer),
		PaymentTerm:    toInvoicePaymentTerm(i.PaymentTerm),
		TaxInvoice:     toTaxInvoice(i.TaxInvoice),
		Settlement:     toSettlement(i.Settlement),
		Trail:          toDocumentTrail(i.Trail),
	}
	if i.Balance != nil {
		deposit.Balance = &gen.CustomerDepositBalance{
			Remaining: i.Balance.Remaining,
			Uses: mapSlice(i.Balance.Uses, func(u sales.DepositUse) gen.CustomerDepositUse {
				return gen.CustomerDepositUse{
					SalesInvoiceId: u.SalesInvoiceID, Number: u.Number, InvoiceDate: openapi_types.Date{Time: u.InvoiceDate}, Amount: u.Amount,
				}
			}),
		}
	}
	if line.TaxCode != nil {
		ref := toTaxCodeRef(*line.TaxCode)
		deposit.TaxCode = &ref
	}
	return deposit
}
