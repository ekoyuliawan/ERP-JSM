package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

func (s *Server) CreateAPBill(ctx context.Context, request gen.CreateAPBillRequestObject) (gen.CreateAPBillResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.procurement.APBills().Create(ctx, user.ID, apBillDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateAPBill201JSONResponse(toAPBill(created)), nil
}

func (s *Server) GetAPBill(ctx context.Context, request gen.GetAPBillRequestObject) (gen.GetAPBillResponseObject, error) {
	bill, err := s.procurement.APBills().Get(ctx, request.ApBillId)
	if err != nil {
		return nil, err
	}
	return gen.GetAPBill200JSONResponse(toAPBill(bill)), nil
}

func (s *Server) UpdateAPBill(ctx context.Context, request gen.UpdateAPBillRequestObject) (gen.UpdateAPBillResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := apBillDraftOf(gen.APBillInput{
		VendorId: body.VendorId, VendorBillNumber: body.VendorBillNumber, BillDate: body.BillDate,
		PostingDate: body.PostingDate, DueDate: body.DueDate, Notes: body.Notes, Lines: body.Lines, Deductions: body.Deductions, Deposits: body.Deposits,
		TaxInvoiceNumber: body.TaxInvoiceNumber, TaxInvoiceDate: body.TaxInvoiceDate, TaxInvoiceFirstDate: body.TaxInvoiceFirstDate,
	})
	updated, err := s.procurement.APBills().Update(ctx, user.ID, request.ApBillId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateAPBill200JSONResponse(toAPBill(updated)), nil
}

func (s *Server) DeleteAPBill(ctx context.Context, request gen.DeleteAPBillRequestObject) (gen.DeleteAPBillResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.procurement.APBills().Delete(ctx, user.ID, request.ApBillId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteAPBill204Response{}, nil
}

func (s *Server) SubmitAPBill(ctx context.Context, request gen.SubmitAPBillRequestObject) (gen.SubmitAPBillResponseObject, error) {
	return transition(ctx, request.ApBillId, request.Body, s.procurement.APBills().Submit, func(b procurement.APBill) gen.SubmitAPBillResponseObject {
		return gen.SubmitAPBill200JSONResponse(toAPBill(b))
	})
}

func (s *Server) ApproveAPBill(ctx context.Context, request gen.ApproveAPBillRequestObject) (gen.ApproveAPBillResponseObject, error) {
	return transition(ctx, request.ApBillId, request.Body, s.procurement.APBills().Approve, func(b procurement.APBill) gen.ApproveAPBillResponseObject {
		return gen.ApproveAPBill200JSONResponse(toAPBill(b))
	})
}

func (s *Server) ReturnAPBillToDraft(ctx context.Context, request gen.ReturnAPBillToDraftRequestObject) (gen.ReturnAPBillToDraftResponseObject, error) {
	return returnToDraft(ctx, request.ApBillId, request.Body, s.procurement.APBills().ReturnToDraft, func(b procurement.APBill) gen.ReturnAPBillToDraftResponseObject {
		return gen.ReturnAPBillToDraft200JSONResponse(toAPBill(b))
	})
}

func (s *Server) PostAPBill(ctx context.Context, request gen.PostAPBillRequestObject) (gen.PostAPBillResponseObject, error) {
	return transition(ctx, request.ApBillId, request.Body, s.procurement.APBills().Post, func(b procurement.APBill) gen.PostAPBillResponseObject {
		return gen.PostAPBill200JSONResponse(toAPBill(b))
	})
}

func (s *Server) VoidAPBill(ctx context.Context, request gen.VoidAPBillRequestObject) (gen.VoidAPBillResponseObject, error) {
	return voidDocument(ctx, request.ApBillId, request.Body, s.procurement.APBills().Void, func(b procurement.APBill) gen.VoidAPBillResponseObject {
		return gen.VoidAPBill200JSONResponse(toAPBill(b))
	})
}

func (s *Server) RecordAPBillTaxInvoice(ctx context.Context, request gen.RecordAPBillTaxInvoiceRequestObject) (gen.RecordAPBillTaxInvoiceResponseObject, error) {
	recorded, err := recordBillTaxInvoice(ctx, s.procurement.APBills(), request.ApBillId, request.Body)
	if err != nil {
		return nil, err
	}
	return gen.RecordAPBillTaxInvoice200JSONResponse(toAPBill(recorded)), nil
}

func recordBillTaxInvoice(ctx context.Context, bills procurement.BillDocuments, id uuid.UUID, body *gen.TaxInvoiceInput) (procurement.APBill, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return procurement.APBill{}, err
	}
	if body == nil {
		return procurement.APBill{}, errMissingBody
	}
	return bills.RecordTaxInvoice(ctx, user.ID, id, taxInvoiceRecordOf(body))
}

func taxInvoiceInputOf(number *string, date, firstDate *openapi_types.Date) finance.TaxInvoiceInput {
	in := finance.TaxInvoiceInput{Number: valueOr(number)}
	if date != nil {
		in.Date = date.Time
	}
	if firstDate != nil {
		in.FirstDate = firstDate.Time
	}
	return in
}

func (s *Server) ListAPBills(ctx context.Context, request gen.ListAPBillsRequestObject) (gen.ListAPBillsResponseObject, error) {
	page, err := listBills(ctx, s.procurement.APBills(), apBillSteps, request.Params)
	if err != nil {
		return nil, err
	}
	return gen.ListAPBills200JSONResponse(page), nil
}

func listBills(ctx context.Context, bills procurement.BillDocuments, steps stepPermissions, params gen.ListAPBillsParams) (gen.APBillPage, error) {
	window, err := pageOf(params.Page, params.PageSize)
	if err != nil {
		return gen.APBillPage{}, err
	}
	page, err := bills.List(ctx, apBillFilter(ctx, params, steps), window)
	if err != nil {
		return gen.APBillPage{}, err
	}
	items := mapSlice(page.Items, func(b procurement.APBillSummary) gen.APBillSummary {
		outstanding, settlementStatus := standingFields(b.Settlement)
		return gen.APBillSummary{
			Returned:         b.Returned,
			Provisional:      b.Provisional,
			Id:               b.ID,
			DraftCode:        b.DraftCode,
			Number:           b.Number,
			Status:           gen.DocumentStatus(b.Status),
			ApprovalState:    approvalStateOf(b.ApprovalState),
			Vendor:           toVendorRef(b.Vendor),
			VendorBillNumber: b.VendorBillNumber,
			BillDate:         openapi_types.Date{Time: b.BillDate},
			PostingDate:      openapi_types.Date{Time: b.PostingDate},
			DueDate:          openapi_types.Date{Time: b.DueDate},
			Currency:         toCurrency(b.Currency),
			Total:            b.Total,

			TaxInvoiceNumber:   b.TaxInvoiceNumber,
			AwaitingTaxInvoice: b.AwaitingTaxInvoice,
			Outstanding:        outstanding,
			SettlementStatus:   settlementStatus,
			DaysOverdue:        b.DaysOverdue,
		}
	})
	return gen.APBillPage{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetAPBillFormOptions(ctx context.Context, _ gen.GetAPBillFormOptionsRequestObject) (gen.GetAPBillFormOptionsResponseObject, error) {
	options, err := s.procurement.APBills().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetAPBillFormOptions200JSONResponse{
		Currency:          toCurrency(options.Currency),
		Vendors:           mapSlice(options.Vendors, toBillableVendor),
		Accounts:          mapSlice(options.Accounts, toAccountRef),
		DeductionAccounts: mapSlice(options.DeductionAccounts, toAccountRef),
		TaxCodes:          mapSlice(options.TaxCodes, toInvoiceTaxCode),
		CostCenters:       mapSlice(options.CostCenters, toCostCenterRef),
	}, nil
}

func (s *Server) GetAPBillFilterOptions(ctx context.Context, _ gen.GetAPBillFilterOptionsRequestObject) (gen.GetAPBillFilterOptionsResponseObject, error) {
	vendors, err := s.procurement.AllVendors(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetAPBillFilterOptions200JSONResponse{Vendors: mapSlice(vendors, toVendorRef)}, nil
}

func toBillableVendor(v procurement.BillableVendor) gen.BillableVendor {
	return gen.BillableVendor{
		Id: v.ID, Code: v.Code, Name: v.Name, VendorType: gen.VendorType(v.Type), Npwp: v.NPWP, Nitku: v.NITKU,
		IsPkp: v.IsPKP, PaymentTerm: toPaymentTermRef(v.PaymentTerm),
	}
}

func toAPBillRef(d procurement.APBillRef) gen.APBillRef {
	return gen.APBillRef{Id: d.ID, Kind: gen.BillKind(d.Kind), DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status)}
}

func toVendorRef(v procurement.VendorRef) gen.VendorRef {
	return gen.VendorRef{Id: v.ID, Code: v.Code, Name: v.Name}
}

func apBillDraftOf(body gen.APBillInput) procurement.APBillDraft {
	var deductions []gen.APBillDeductionInput
	if body.Deductions != nil {
		deductions = *body.Deductions
	}
	var deposits []gen.APBillDepositInput
	if body.Deposits != nil {
		deposits = *body.Deposits
	}
	return procurement.APBillDraft{
		VendorID:         body.VendorId,
		VendorBillNumber: body.VendorBillNumber,
		BillDate:         body.BillDate.Time,
		PostingDate:      body.PostingDate.Time,
		DueDate:          body.DueDate.Time,
		Notes:            valueOr(body.Notes),
		TaxInvoice:       taxInvoiceInputOf(body.TaxInvoiceNumber, body.TaxInvoiceDate, body.TaxInvoiceFirstDate),
		Lines: mapSlice(body.Lines, func(l gen.APBillLineInput) procurement.APBillLineInput {
			return procurement.APBillLineInput{
				Description:  valueOr(l.Description),
				AccountID:    idOrZero(l.AccountId),
				Quantity:     nullDecimalOf(l.Quantity),
				UnitPrice:    nullDecimalOf(l.UnitPrice),
				TaxCodeID:    l.TaxCodeId,
				CostCenterID: l.CostCenterId,

				PPNAmount:        l.PpnAmount,
				PPh23Amount:      l.Pph23Amount,
				PPNNotCreditable: l.PpnCreditable != nil && !*l.PpnCreditable,
			}
		}),
		Deposits: mapSlice(deposits, func(d gen.APBillDepositInput) procurement.APBillDepositInput {
			return procurement.APBillDepositInput{VendorDepositID: d.VendorDepositId, Amount: d.Amount}
		}),
		Deductions: mapSlice(deductions, func(d gen.APBillDeductionInput) procurement.APBillDeductionInput {
			return procurement.APBillDeductionInput{
				Description: valueOr(d.Description), AccountID: idOrZero(d.AccountId), Amount: nullDecimalOf(d.Amount),
				CostCenterID: d.CostCenterId,
			}
		}),
	}
}

func toAPBill(b procurement.APBill) gen.APBill {
	lines := mapSlice(b.Lines, func(l procurement.APBillLine) gen.APBillLine {
		line := gen.APBillLine{
			LineNo:      int(l.LineNo),
			Description: l.Description,
			Incomplete:  l.Incomplete,
			Account:     optionalAccountRef(l.Account),
			Quantity:    optionalDecimal(l.Quantity),
			UnitPrice:   optionalDecimal(l.UnitPrice),
			Amount:      optionalDecimal(l.Amount),
			DppAmount:   optionalDecimal(l.DPPAmount),
			PpnAmount:   optionalDecimal(l.PPNAmount),
			Pph23Amount: optionalDecimal(l.PPh23Amount),

			PpnComputed:     l.PPNComputed,
			Pph23Computed:   l.PPh23Computed,
			PpnOverridden:   l.PPNOverridden,
			Pph23Overridden: l.PPh23Overridden,
			PpnCreditable:   l.PPNCreditable,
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
	return gen.APBill{
		Id:               b.ID,
		DraftCode:        b.DraftCode,
		Number:           b.Number,
		Status:           gen.DocumentStatus(b.Status),
		ApprovalState:    approvalStateOf(b.ApprovalState),
		Vendor:           toVendorRef(b.Vendor),
		VendorBillNumber: b.VendorBillNumber,
		BillDate:         openapi_types.Date{Time: b.BillDate},
		PostingDate:      openapi_types.Date{Time: b.PostingDate},
		DueDate:          openapi_types.Date{Time: b.DueDate},
		Notes:            optionalString(b.Notes),
		Currency:         toCurrency(b.Currency),
		ExchangeRate:     b.ExchangeRate,
		TaxInvoice:       toTaxInvoice(b.TaxInvoice),
		Lines:            lines,
		Subtotal:         b.Subtotal,
		TotalDpp:         b.TotalDPP,
		TotalPpn:         b.TotalPPN,
		Total:            b.Total,
		TotalPph23:       b.TotalPPh23,
		Deductions: mapSlice(b.Deductions, func(d procurement.APBillDeduction) gen.APBillDeduction {
			deduction := gen.APBillDeduction{
				LineNo: int(d.LineNo), Description: d.Description, Account: optionalAccountRef(d.Account),
				Amount: optionalDecimal(d.Amount), Incomplete: d.Incomplete,
			}
			if d.CostCenter != nil {
				ref := toCostCenterRef(*d.CostCenter)
				deduction.CostCenter = &ref
			}
			return deduction
		}),
		TotalDeductions: b.TotalDeductions,
		Deposits: mapSlice(b.Deposits, func(d procurement.APBillDeposit) gen.APBillDeposit {
			return gen.APBillDeposit{
				VendorDepositId: d.VendorDepositID, Number: d.Number, VendorBillNumber: d.VendorBillNumber,
				Amount: d.Amount, PpnAmount: d.PPNAmount, Pph23Amount: d.PPh23Amount,
			}
		}),
		TotalDeposit:      b.TotalDeposit,
		TotalDepositPpn:   b.TotalDepositPPN,
		TotalDepositPph23: b.TotalDepositPPh23,
		NetPayable:        b.NetPayable,
		BilledVendor:      toBilledVendor(b.BilledVendor),
		Duplicates:        mapSlice(b.Duplicates, toAPBillRef),
		Settlement:        toAPBillSettlement(b.Settlement),
		Version:           int(b.Version),
		Trail:             toDocumentTrail(b.Trail),
		Provisional:       b.Provisional,
	}
}

func toBilledVendor(v procurement.BilledVendor) gen.BilledVendor {
	term := gen.InvoicePaymentTerm{NetDays: int(v.Term.NetDays)}
	if d := v.Term.Discount; d != nil {
		days := int(d.Days)
		term.DiscountPercent, term.DiscountDays = &d.Percent, &days
		term.DiscountDeadline = &openapi_types.Date{Time: d.Deadline}
	}
	return gen.BilledVendor{
		Name: v.Name, VendorType: gen.VendorType(v.Type), Npwp: v.NPWP, Nitku: v.NITKU, IsPkp: v.IsPKP, PaymentTerm: term,
	}
}

func (s *Server) ListOpenVendorDeposits(ctx context.Context, request gen.ListOpenVendorDepositsRequestObject) (gen.ListOpenVendorDepositsResponseObject, error) {
	deposits, err := s.procurement.OpenVendorDeposits(ctx, request.Params.VendorId)
	if err != nil {
		return nil, err
	}
	items := mapSlice(deposits, func(d procurement.OpenVendorDeposit) gen.OpenVendorDeposit {
		out := gen.OpenVendorDeposit{
			Id: d.ID, Number: d.Number, VendorBillNumber: d.VendorBillNumber, Description: d.Description,
			PostingDate: openapi_types.Date{Time: d.PostingDate}, Amount: d.Amount, PpnAmount: d.PPNAmount, Pph23Amount: d.PPh23Amount,
			Remaining: d.Remaining, RemainingPpn: d.RemainingPPN, RemainingPph23: d.RemainingPPh23,
		}
		if d.PaidOn != nil {
			out.PaidOn = &openapi_types.Date{Time: *d.PaidOn}
		}
		return out
	})
	return gen.ListOpenVendorDeposits200JSONResponse{Items: items}, nil
}

// apBillFilter is what the list and its export keep.
func apBillFilter(ctx context.Context, p gen.ListAPBillsParams, steps stepPermissions) procurement.APBillFilter {
	return procurement.APBillFilter{
		Own:             ownFilterOf(ctx, p.Mine, p.Returned, steps),
		VendorID:        p.VendorId,
		Status:          documentStatusOf(p.Status),
		PostingDateFrom: dateOf(p.PostingDateFrom),
		PostingDateTo:   dateOf(p.PostingDateTo),
		DueDateFrom:     dateOf(p.DueDateFrom),
		DueDateTo:       dateOf(p.DueDateTo),

		TaxInvoiceRecorded: p.TaxInvoiceRecorded,
		SettlementStatus:   settlementStatusOf(p.SettlementStatus),
		Search:             textOf(p.Search),
		Queue:              documentQueueOf(p.Queue),
		Sort:               textOf(p.Sort),
	}
}
