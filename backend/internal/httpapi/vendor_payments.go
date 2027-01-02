package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

func (s *Server) CreateVendorPayment(ctx context.Context, request gen.CreateVendorPaymentRequestObject) (gen.CreateVendorPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.procurement.VendorPayments().Create(ctx, user.ID, vendorPaymentDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateVendorPayment201JSONResponse(toVendorPayment(created)), nil
}

func (s *Server) GetVendorPayment(ctx context.Context, request gen.GetVendorPaymentRequestObject) (gen.GetVendorPaymentResponseObject, error) {
	document, err := s.procurement.VendorPayments().Get(ctx, request.VendorPaymentId)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorPayment200JSONResponse(toVendorPayment(document)), nil
}

func (s *Server) UpdateVendorPayment(ctx context.Context, request gen.UpdateVendorPaymentRequestObject) (gen.UpdateVendorPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := vendorPaymentDraftOf(gen.VendorPaymentInput{
		VendorId: body.VendorId, CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate,
		Reference: body.Reference, Notes: body.Notes, Allocations: body.Allocations,
		FeeAccountId: body.FeeAccountId, FeeAmount: body.FeeAmount, FeeCostCenterId: body.FeeCostCenterId,
	})
	updated, err := s.procurement.VendorPayments().Update(ctx, user.ID, request.VendorPaymentId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateVendorPayment200JSONResponse(toVendorPayment(updated)), nil
}

func (s *Server) DeleteVendorPayment(ctx context.Context, request gen.DeleteVendorPaymentRequestObject) (gen.DeleteVendorPaymentResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.procurement.VendorPayments().Delete(ctx, user.ID, request.VendorPaymentId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteVendorPayment204Response{}, nil
}

func (s *Server) ListVendorPayments(ctx context.Context, request gen.ListVendorPaymentsRequestObject) (gen.ListVendorPaymentsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	page, err := s.procurement.VendorPayments().List(ctx, vendorPaymentFilter(ctx, params), window)
	if err != nil {
		return nil, err
	}
	items := mapSlice(page.Items, func(d procurement.VendorPaymentSummary) gen.VendorPaymentSummary {
		return gen.VendorPaymentSummary{
			Returned: d.Returned,
			Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
			Vendor: toVendorRef(d.Vendor), CashAccount: toCashMovementCashAccount(d.CashAccount),
			DocumentDate: openapi_types.Date{Time: d.DocumentDate}, Currency: toCurrency(d.Currency), TotalCash: d.TotalCash,
		}
	})
	return gen.ListVendorPayments200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetVendorPaymentFormOptions(ctx context.Context, _ gen.GetVendorPaymentFormOptionsRequestObject) (gen.GetVendorPaymentFormOptionsResponseObject, error) {
	options, err := s.procurement.VendorPayments().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorPaymentFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), Vendors: mapSlice(options.Vendors, toVendorRef),
		CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
		FeeAccounts:  mapSlice(options.FeeAccounts, toAccountRef), CostCenters: mapSlice(options.CostCenters, toCostCenterRef),
	}, nil
}

func (s *Server) GetVendorPaymentFilterOptions(ctx context.Context, _ gen.GetVendorPaymentFilterOptionsRequestObject) (gen.GetVendorPaymentFilterOptionsResponseObject, error) {
	options, err := s.procurement.VendorPayments().FilterOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorPaymentFilterOptions200JSONResponse{
		Vendors: mapSlice(options.Vendors, toVendorRef), CashAccounts: toCashMovementCashAccounts(options.CashAccounts),
	}, nil
}

func (s *Server) ListOpenBills(ctx context.Context, request gen.ListOpenBillsRequestObject) (gen.ListOpenBillsResponseObject, error) {
	bills, err := s.procurement.OpenBills(ctx, request.Params.VendorId, request.Params.Date.Time)
	if err != nil {
		return nil, err
	}
	items := mapSlice(bills, func(b procurement.OpenBill) gen.OpenBill {
		return gen.OpenBill{
			Kind: gen.BillKind(b.Kind), Id: b.ID, Number: b.Number, VendorBillNumber: b.VendorBillNumber, BillDate: openapi_types.Date{Time: b.BillDate},
			PostingDate: openapi_types.Date{Time: b.PostingDate}, DueDate: openapi_types.Date{Time: b.DueDate},
			Total: b.Total, Outstanding: b.Outstanding, Discount: b.Discount, PendingPayments: toPendingPayments(b.PendingPayments),
		}
	})
	return gen.ListOpenBills200JSONResponse{Items: items}, nil
}

func (s *Server) SubmitVendorPayment(ctx context.Context, request gen.SubmitVendorPaymentRequestObject) (gen.SubmitVendorPaymentResponseObject, error) {
	return transition(ctx, request.VendorPaymentId, request.Body, s.procurement.VendorPayments().Submit, func(d procurement.VendorPayment) gen.SubmitVendorPaymentResponseObject {
		return gen.SubmitVendorPayment200JSONResponse(toVendorPayment(d))
	})
}

func (s *Server) ApproveVendorPayment(ctx context.Context, request gen.ApproveVendorPaymentRequestObject) (gen.ApproveVendorPaymentResponseObject, error) {
	return transition(ctx, request.VendorPaymentId, request.Body, s.procurement.VendorPayments().Approve, func(d procurement.VendorPayment) gen.ApproveVendorPaymentResponseObject {
		return gen.ApproveVendorPayment200JSONResponse(toVendorPayment(d))
	})
}

func (s *Server) ReturnVendorPaymentToDraft(ctx context.Context, request gen.ReturnVendorPaymentToDraftRequestObject) (gen.ReturnVendorPaymentToDraftResponseObject, error) {
	return returnToDraft(ctx, request.VendorPaymentId, request.Body, s.procurement.VendorPayments().ReturnToDraft, func(d procurement.VendorPayment) gen.ReturnVendorPaymentToDraftResponseObject {
		return gen.ReturnVendorPaymentToDraft200JSONResponse(toVendorPayment(d))
	})
}

func (s *Server) PostVendorPayment(ctx context.Context, request gen.PostVendorPaymentRequestObject) (gen.PostVendorPaymentResponseObject, error) {
	return transition(ctx, request.VendorPaymentId, request.Body, s.procurement.VendorPayments().Post, func(d procurement.VendorPayment) gen.PostVendorPaymentResponseObject {
		return gen.PostVendorPayment200JSONResponse(toVendorPayment(d))
	})
}

func (s *Server) VoidVendorPayment(ctx context.Context, request gen.VoidVendorPaymentRequestObject) (gen.VoidVendorPaymentResponseObject, error) {
	return voidDocument(ctx, request.VendorPaymentId, request.Body, s.procurement.VendorPayments().Void, func(d procurement.VendorPayment) gen.VoidVendorPaymentResponseObject {
		return gen.VoidVendorPayment200JSONResponse(toVendorPayment(d))
	})
}

func vendorPaymentDraftOf(body gen.VendorPaymentInput) procurement.VendorPaymentDraft {
	draft := procurement.VendorPaymentDraft{
		VendorID: body.VendorId, CashAccountID: body.CashAccountId, DocumentDate: body.DocumentDate.Time,
		Reference: valueOr(body.Reference), Notes: valueOr(body.Notes),
		Allocations: mapSlice(body.Allocations, func(a gen.VendorPaymentAllocationInput) procurement.VendorAllocationInput {
			out := procurement.VendorAllocationInput{BillKind: procurement.BillKind(a.BillKind), BillID: a.BillId, Cash: a.Cash}
			if a.Discount != nil {
				out.Discount = *a.Discount
			}
			return out
		}),
		Fee: procurement.VendorPaymentFeeDraft{Amount: decimalOrNil(body.FeeAmount), CostCenterID: body.FeeCostCenterId},
	}
	if body.FeeAccountId != nil {
		draft.Fee.AccountID = *body.FeeAccountId
	}
	return draft
}

func toAPBillSettlement(s *procurement.Settlement) *gen.APBillSettlement {
	if s == nil {
		return nil
	}
	return &gen.APBillSettlement{
		Outstanding: s.Outstanding, Status: gen.SettlementStatus(s.Status),
		Payments: mapSlice(s.Payments, func(p procurement.SettlementPayment) gen.APBillPayment {
			return gen.APBillPayment{
				VendorPaymentId: p.VendorPaymentID, Number: p.Number, DocumentDate: openapi_types.Date{Time: p.DocumentDate}, Settled: p.Settled,
			}
		}),
		PendingPayments: toPendingPayments(s.PendingPayments),
	}
}

func toVendorPayment(d procurement.VendorPayment) gen.VendorPayment {
	var bank *gen.VendorBankAccount
	if d.VendorBank != nil {
		bank = &gen.VendorBankAccount{
			BankName: d.VendorBank.BankName, AccountNumber: d.VendorBank.AccountNumber, AccountHolder: d.VendorBank.AccountHolder,
		}
	}
	var fee struct {
		account    *gen.AccountRef
		amount     *gen.Decimal4
		costCenter *gen.CostCenterRef
	}
	if d.Fee != nil {
		account := toAccountRef(d.Fee.Account)
		fee.account, fee.amount = &account, &d.Fee.Amount
		if d.Fee.CostCenter != nil {
			center := toCostCenterRef(*d.Fee.CostCenter)
			fee.costCenter = &center
		}
	}
	return gen.VendorPayment{
		Id:            d.ID,
		DraftCode:     d.DraftCode,
		Number:        d.Number,
		Status:        gen.DocumentStatus(d.Status),
		ApprovalState: approvalStateOf(d.ApprovalState),
		Vendor:        toVendorRef(d.Vendor),
		VendorBank:    bank,
		CashAccount:   toCashMovementCashAccount(d.CashAccount),
		DocumentDate:  openapi_types.Date{Time: d.DocumentDate},
		Reference:     optionalString(d.Reference),
		Notes:         optionalString(d.Notes),
		Currency:      toCurrency(d.Currency),
		ExchangeRate:  d.ExchangeRate,
		FeeAccount:    fee.account,
		FeeAmount:     fee.amount,
		FeeCostCenter: fee.costCenter,
		Allocations: mapSlice(d.Allocations, func(a procurement.VendorPaymentAllocation) gen.VendorPaymentAllocation {
			return gen.VendorPaymentAllocation{
				LineNo: int(a.LineNo),
				Bill: gen.PaymentBillRef{
					Kind: gen.BillKind(a.Bill.Kind), Id: a.Bill.ID, DocumentId: a.Bill.DocumentID, Number: a.Bill.Number, VendorBillNumber: a.Bill.VendorBillNumber,
					PostingDate: openapi_types.Date{Time: a.Bill.PostingDate}, DueDate: openapi_types.Date{Time: a.Bill.DueDate},
				},
				Cash: a.Cash, Discount: a.Discount, Settled: a.Settled,
				Outstanding: a.Outstanding, PendingPayments: toPendingPayments(a.PendingPayments),
			}
		}),
		TotalCash:     d.TotalCash,
		TotalDiscount: d.TotalDiscount,
		Version:       int(d.Version),
		Trail:         toDocumentTrail(d.Trail),
	}
}

// vendorPaymentFilter is what the list and its export keep.
func vendorPaymentFilter(ctx context.Context, p gen.ListVendorPaymentsParams) procurement.VendorPaymentFilter {
	return procurement.VendorPaymentFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, vendorPaymentSteps),
		Status: documentStatusOf(p.Status), VendorID: p.VendorId, CashAccountID: p.CashAccountId,
		DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}

func toPendingPayments(payments []procurement.PendingPayment) []gen.PendingVendorPayment {
	return mapSlice(payments, func(p procurement.PendingPayment) gen.PendingVendorPayment {
		return gen.PendingVendorPayment{
			VendorPaymentId: p.VendorPaymentID, DraftCode: p.DraftCode, Approved: p.Approved, Settled: p.Settled,
		}
	})
}
