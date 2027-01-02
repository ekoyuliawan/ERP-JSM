package httpapi

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) CreateCustomerPayment(ctx context.Context, request gen.CreateCustomerPaymentRequestObject) (gen.CreateCustomerPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.CustomerPayments().Create(ctx, user.ID, customerPaymentDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCustomerPayment201JSONResponse(toCustomerPayment(created)), nil
}

func (s *Server) GetCustomerPayment(ctx context.Context, request gen.GetCustomerPaymentRequestObject) (gen.GetCustomerPaymentResponseObject, error) {
	document, err := s.sales.CustomerPayments().Get(ctx, request.CustomerPaymentId)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerPayment200JSONResponse(toCustomerPayment(document)), nil
}

func (s *Server) UpdateCustomerPayment(ctx context.Context, request gen.UpdateCustomerPaymentRequestObject) (gen.UpdateCustomerPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := customerPaymentDraftOf(gen.CustomerPaymentInput{
		CustomerId: body.CustomerId, CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate,
		CashReceived: body.CashReceived, Reference: body.Reference, Notes: body.Notes, Allocations: body.Allocations,
	})
	updated, err := s.sales.CustomerPayments().Update(ctx, user.ID, request.CustomerPaymentId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCustomerPayment200JSONResponse(toCustomerPayment(updated)), nil
}

func (s *Server) DeleteCustomerPayment(ctx context.Context, request gen.DeleteCustomerPaymentRequestObject) (gen.DeleteCustomerPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.sales.CustomerPayments().Delete(ctx, user.ID, request.CustomerPaymentId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteCustomerPayment204Response{}, nil
}

func (s *Server) ListCustomerPayments(ctx context.Context, request gen.ListCustomerPaymentsRequestObject) (gen.ListCustomerPaymentsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.sales.CustomerPayments().List(ctx, customerPaymentFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.CustomerPaymentSummary, 0, len(page.Items))
	for _, d := range page.Items {
		items = append(items, gen.CustomerPaymentSummary{
			Returned: d.Returned,
			Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
			Customer:    gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
			CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
			Currency: toCurrency(d.Currency), CashReceived: d.CashReceived, TotalSettled: d.TotalSettled,
		})
	}
	return gen.ListCustomerPayments200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetCustomerPaymentFormOptions(ctx context.Context, _ gen.GetCustomerPaymentFormOptionsRequestObject) (gen.GetCustomerPaymentFormOptionsResponseObject, error) {
	options, err := s.sales.CustomerPayments().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerPaymentFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), Customers: toCustomerRefs(options.Customers), CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
	}, nil
}

func (s *Server) GetCustomerPaymentFilterOptions(ctx context.Context, _ gen.GetCustomerPaymentFilterOptionsRequestObject) (gen.GetCustomerPaymentFilterOptionsResponseObject, error) {
	options, err := s.sales.CustomerPayments().FilterOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomerPaymentFilterOptions200JSONResponse{
		Customers: toCustomerRefs(options.Customers), CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
	}, nil
}

func (s *Server) ListOpenInvoices(ctx context.Context, request gen.ListOpenInvoicesRequestObject) (gen.ListOpenInvoicesResponseObject, error) {
	invoices, err := s.sales.OpenInvoices(ctx, request.Params.CustomerId, request.Params.Date.Time)
	if err != nil {
		return nil, err
	}
	items := make([]gen.OpenInvoice, 0, len(invoices))
	for _, i := range invoices {
		items = append(items, gen.OpenInvoice{
			Kind: gen.InvoiceKind(i.Kind), Id: i.ID, Number: i.Number, InvoiceDate: openapi_types.Date{Time: i.InvoiceDate},
			DueDate: openapi_types.Date{Time: i.DueDate}, Total: i.Total, Outstanding: i.Outstanding, EstimatedPph23: i.EstimatedPPh23, Discount: i.Discount,
			PendingPayments: toPendingReceipts(i.PendingPayments),
		})
	}
	return gen.ListOpenInvoices200JSONResponse{Items: items}, nil
}

func (s *Server) GetCustomerCredit(ctx context.Context, request gen.GetCustomerCreditRequestObject) (gen.GetCustomerCreditResponseObject, error) {
	var asOf *time.Time
	if request.Params.Date != nil {
		asOf = &request.Params.Date.Time
	}
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	credit, err := s.sales.CustomerCredit(ctx, request.CustomerId, asOf)
	if err != nil {
		return nil, err
	}
	sources := make([]gen.CreditSource, 0, len(credit.Sources))
	for _, source := range credit.Sources {
		uses := make([]gen.CreditUse, 0, len(source.Uses))
		for _, u := range source.Uses {
			uses = append(uses, gen.CreditUse{Kind: gen.CreditUseKind(u.Kind), DocumentId: u.DocumentID, Number: u.Number, Amount: u.Amount})
		}
		sources = append(sources, gen.CreditSource{
			Kind: gen.CreditSourceKind(source.Kind), DocumentId: source.DocumentID, Number: source.Number, DocumentDate: openapi_types.Date{Time: source.DocumentDate},
			Amount: source.Amount, Used: source.Used, Available: source.Available, Uses: uses,
		})
	}
	// The uses above name posted refunds only; one not posted yet is told to who works with refunds.
	var pending []sales.PendingRefund
	if user.Can(core.Permission(gen.PermissionCustomerRefundRead)) || user.Can(core.Permission(gen.PermissionCustomerRefundCreate)) {
		pending = credit.PendingRefunds
	}
	return gen.GetCustomerCredit200JSONResponse{
		Currency: toCurrency(credit.Currency), Available: credit.Available, Sources: sources, PendingRefunds: toPendingRefunds(pending),
	}, nil
}

func (s *Server) SubmitCustomerPayment(ctx context.Context, request gen.SubmitCustomerPaymentRequestObject) (gen.SubmitCustomerPaymentResponseObject, error) {
	return transition(ctx, request.CustomerPaymentId, request.Body, s.sales.CustomerPayments().Submit, func(d sales.CustomerPayment) gen.SubmitCustomerPaymentResponseObject {
		return gen.SubmitCustomerPayment200JSONResponse(toCustomerPayment(d))
	})
}

func (s *Server) ApproveCustomerPayment(ctx context.Context, request gen.ApproveCustomerPaymentRequestObject) (gen.ApproveCustomerPaymentResponseObject, error) {
	return transition(ctx, request.CustomerPaymentId, request.Body, s.sales.CustomerPayments().Approve, func(d sales.CustomerPayment) gen.ApproveCustomerPaymentResponseObject {
		return gen.ApproveCustomerPayment200JSONResponse(toCustomerPayment(d))
	})
}

func (s *Server) ReturnCustomerPaymentToDraft(ctx context.Context, request gen.ReturnCustomerPaymentToDraftRequestObject) (gen.ReturnCustomerPaymentToDraftResponseObject, error) {
	return returnToDraft(ctx, request.CustomerPaymentId, request.Body, s.sales.CustomerPayments().ReturnToDraft, func(d sales.CustomerPayment) gen.ReturnCustomerPaymentToDraftResponseObject {
		return gen.ReturnCustomerPaymentToDraft200JSONResponse(toCustomerPayment(d))
	})
}

func (s *Server) PostCustomerPayment(ctx context.Context, request gen.PostCustomerPaymentRequestObject) (gen.PostCustomerPaymentResponseObject, error) {
	return transition(ctx, request.CustomerPaymentId, request.Body, s.sales.CustomerPayments().Post, func(d sales.CustomerPayment) gen.PostCustomerPaymentResponseObject {
		return gen.PostCustomerPayment200JSONResponse(toCustomerPayment(d))
	})
}

func (s *Server) VoidCustomerPayment(ctx context.Context, request gen.VoidCustomerPaymentRequestObject) (gen.VoidCustomerPaymentResponseObject, error) {
	return voidDocument(ctx, request.CustomerPaymentId, request.Body, s.sales.CustomerPayments().Void, func(d sales.CustomerPayment) gen.VoidCustomerPaymentResponseObject {
		return gen.VoidCustomerPayment200JSONResponse(toCustomerPayment(d))
	})
}

func toCustomerRefs(customers []sales.CustomerRef) []gen.CustomerRef {
	refs := make([]gen.CustomerRef, 0, len(customers))
	for _, c := range customers {
		refs = append(refs, gen.CustomerRef{Id: c.ID, Code: c.Code, Name: c.Name})
	}
	return refs
}

func toCashMovementCashAccounts(cashAccounts []finance.CashAccountRef) []gen.CashMovementCashAccount {
	refs := make([]gen.CashMovementCashAccount, 0, len(cashAccounts))
	for _, c := range cashAccounts {
		refs = append(refs, toCashMovementCashAccount(c))
	}
	return refs
}

func customerPaymentDraftOf(body gen.CustomerPaymentInput) sales.CustomerPaymentDraft {
	allocations := make([]sales.AllocationInput, 0, len(body.Allocations))
	for _, a := range body.Allocations {
		allocations = append(allocations, sales.AllocationInput{
			InvoiceKind: sales.InvoiceKind(a.InvoiceKind), InvoiceID: a.InvoiceId, Cash: a.Cash,
			Discount: zeroOr(a.Discount), PPh23Withheld: zeroOr(a.Pph23Withheld), CreditUsed: zeroOr(a.CreditUsed),
		})
	}
	return sales.CustomerPaymentDraft{
		CustomerID: body.CustomerId, CashAccountID: body.CashAccountId, DocumentDate: body.DocumentDate.Time,
		CashReceived: body.CashReceived, Reference: valueOr(body.Reference), Notes: valueOr(body.Notes), Allocations: allocations,
	}
}

// zeroOr is the amount an optional component of an allocation holds, 0 when it was left out.
func zeroOr(amount *decimal.Decimal) decimal.Decimal {
	if amount == nil {
		return decimal.Zero
	}
	return *amount
}

func toSettlement(s *sales.Settlement) *gen.Settlement {
	if s == nil {
		return nil
	}
	payments := make([]gen.SettlementPayment, 0, len(s.Payments))
	for _, p := range s.Payments {
		payments = append(payments, gen.SettlementPayment{
			CustomerPaymentId: p.CustomerPaymentID, Number: p.Number, DocumentDate: openapi_types.Date{Time: p.DocumentDate}, Settled: p.Settled,
		})
	}
	creditNotes := make([]gen.SettlementCreditNote, 0, len(s.CreditNotes))
	for _, n := range s.CreditNotes {
		creditNotes = append(creditNotes, gen.SettlementCreditNote{
			CreditNoteId: n.CreditNoteID, Number: n.Number, DocumentDate: openapi_types.Date{Time: n.DocumentDate}, Total: n.Total, Reduction: n.Reduction,
		})
	}
	return &gen.Settlement{
		Outstanding: s.Outstanding, Status: gen.SettlementStatus(s.Status), Payments: payments, CreditNotes: creditNotes,
		PendingPayments: toPendingReceipts(s.PendingPayments),
	}
}

func toCustomerPayment(d sales.CustomerPayment) gen.CustomerPayment {
	allocations := make([]gen.CustomerPaymentAllocation, 0, len(d.Allocations))
	for _, a := range d.Allocations {
		allocations = append(allocations, gen.CustomerPaymentAllocation{
			LineNo: int(a.LineNo),
			Invoice: gen.PaymentInvoiceRef{
				Kind: gen.InvoiceKind(a.Invoice.Kind), Id: a.Invoice.ID, Number: a.Invoice.Number,
				InvoiceDate: openapi_types.Date{Time: a.Invoice.InvoiceDate}, DueDate: openapi_types.Date{Time: a.Invoice.DueDate},
			},
			Cash: a.Cash, Discount: a.Discount, Pph23Withheld: a.PPh23Withheld, CreditUsed: a.CreditUsed, Settled: a.Settled,
			Outstanding: a.Outstanding, PendingPayments: toPendingReceipts(a.PendingPayments),
		})
	}
	return gen.CustomerPayment{
		Id:            d.ID,
		DraftCode:     d.DraftCode,
		Number:        d.Number,
		Status:        gen.DocumentStatus(d.Status),
		ApprovalState: approvalStateOf(d.ApprovalState),
		Customer:      gen.CustomerRef{Id: d.Customer.ID, Code: d.Customer.Code, Name: d.Customer.Name},
		CashAccount:   toCashMovementCashAccount(d.CashAccount),
		DocumentDate:  openapi_types.Date{Time: d.DocumentDate},
		CashReceived:  d.CashReceived,
		Reference:     optionalString(d.Reference),
		Notes:         optionalString(d.Notes),
		Currency:      toCurrency(d.Currency),
		ExchangeRate:  d.ExchangeRate,
		Allocations:   allocations,
		TotalSettled:  d.TotalSettled,
		Overpayment:   d.Overpayment,
		Version:       int(d.Version),
		Trail:         toDocumentTrail(d.Trail),
	}
}

// customerPaymentFilter is what the list and its export keep.
func customerPaymentFilter(ctx context.Context, p gen.ListCustomerPaymentsParams) sales.CustomerPaymentFilter {
	return sales.CustomerPaymentFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, customerPaymentSteps),
		Status: documentStatusOf(p.Status), CustomerID: p.CustomerId, CashAccountID: p.CashAccountId,
		DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}

func toPendingReceipts(payments []sales.PendingPayment) []gen.PendingCustomerPayment {
	return mapSlice(payments, func(p sales.PendingPayment) gen.PendingCustomerPayment {
		return gen.PendingCustomerPayment{
			CustomerPaymentId: p.CustomerPaymentID, DraftCode: p.DraftCode, Approved: p.Approved, Settled: p.Settled,
		}
	})
}
