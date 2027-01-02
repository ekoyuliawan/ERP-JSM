package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

// A Uang Muka Vendor is a Tagihan Vendor of one value (ADR 0021), so these handlers share the ones
// of ap_bills.go and only map its one line to and from the single value of the wire.

// requireDepositRead refuses a User who works on a Faktur Pajak or a Bukti Potong but may not see a
// Uang Muka Vendor.
func requireDepositRead(user core.User) error {
	if !user.Can(core.Permission(gen.PermissionVendorDepositRead)) {
		return errPermissionDenied
	}
	return nil
}

func (s *Server) ListVendorDeposits(ctx context.Context, request gen.ListVendorDepositsRequestObject) (gen.ListVendorDepositsResponseObject, error) {
	page, err := listBills(ctx, s.procurement.VendorDeposits(), vendorDepositSteps, gen.ListAPBillsParams(request.Params))
	if err != nil {
		return nil, err
	}
	return gen.ListVendorDeposits200JSONResponse(page), nil
}

func (s *Server) CreateVendorDeposit(ctx context.Context, request gen.CreateVendorDepositRequestObject) (gen.CreateVendorDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.procurement.VendorDeposits().Create(ctx, user.ID, vendorDepositDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateVendorDeposit201JSONResponse(toVendorDeposit(created)), nil
}

func (s *Server) GetVendorDeposit(ctx context.Context, request gen.GetVendorDepositRequestObject) (gen.GetVendorDepositResponseObject, error) {
	deposit, err := s.procurement.VendorDeposits().Get(ctx, request.VendorDepositId)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorDeposit200JSONResponse(toVendorDeposit(deposit)), nil
}

func (s *Server) UpdateVendorDeposit(ctx context.Context, request gen.UpdateVendorDepositRequestObject) (gen.UpdateVendorDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := vendorDepositDraftOf(gen.VendorDepositInput{
		VendorId: body.VendorId, VendorBillNumber: body.VendorBillNumber, BillDate: body.BillDate,
		PostingDate: body.PostingDate, DueDate: body.DueDate, Notes: body.Notes, Description: body.Description,
		Amount: body.Amount, TaxCodeId: body.TaxCodeId, PpnAmount: body.PpnAmount, Pph23Amount: body.Pph23Amount,
		PpnCreditable: body.PpnCreditable, TaxInvoiceNumber: body.TaxInvoiceNumber, TaxInvoiceDate: body.TaxInvoiceDate, TaxInvoiceFirstDate: body.TaxInvoiceFirstDate,
	})
	updated, err := s.procurement.VendorDeposits().Update(ctx, user.ID, request.VendorDepositId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateVendorDeposit200JSONResponse(toVendorDeposit(updated)), nil
}

func (s *Server) DeleteVendorDeposit(ctx context.Context, request gen.DeleteVendorDepositRequestObject) (gen.DeleteVendorDepositResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.procurement.VendorDeposits().Delete(ctx, user.ID, request.VendorDepositId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteVendorDeposit204Response{}, nil
}

func (s *Server) SubmitVendorDeposit(ctx context.Context, request gen.SubmitVendorDepositRequestObject) (gen.SubmitVendorDepositResponseObject, error) {
	return transition(ctx, request.VendorDepositId, request.Body, s.procurement.VendorDeposits().Submit, func(b procurement.APBill) gen.SubmitVendorDepositResponseObject {
		return gen.SubmitVendorDeposit200JSONResponse(toVendorDeposit(b))
	})
}

func (s *Server) ApproveVendorDeposit(ctx context.Context, request gen.ApproveVendorDepositRequestObject) (gen.ApproveVendorDepositResponseObject, error) {
	return transition(ctx, request.VendorDepositId, request.Body, s.procurement.VendorDeposits().Approve, func(b procurement.APBill) gen.ApproveVendorDepositResponseObject {
		return gen.ApproveVendorDeposit200JSONResponse(toVendorDeposit(b))
	})
}

func (s *Server) ReturnVendorDepositToDraft(ctx context.Context, request gen.ReturnVendorDepositToDraftRequestObject) (gen.ReturnVendorDepositToDraftResponseObject, error) {
	return returnToDraft(ctx, request.VendorDepositId, request.Body, s.procurement.VendorDeposits().ReturnToDraft, func(b procurement.APBill) gen.ReturnVendorDepositToDraftResponseObject {
		return gen.ReturnVendorDepositToDraft200JSONResponse(toVendorDeposit(b))
	})
}

func (s *Server) PostVendorDeposit(ctx context.Context, request gen.PostVendorDepositRequestObject) (gen.PostVendorDepositResponseObject, error) {
	return transition(ctx, request.VendorDepositId, request.Body, s.procurement.VendorDeposits().Post, func(b procurement.APBill) gen.PostVendorDepositResponseObject {
		return gen.PostVendorDeposit200JSONResponse(toVendorDeposit(b))
	})
}

func (s *Server) VoidVendorDeposit(ctx context.Context, request gen.VoidVendorDepositRequestObject) (gen.VoidVendorDepositResponseObject, error) {
	return voidDocument(ctx, request.VendorDepositId, request.Body, s.procurement.VendorDeposits().Void, func(b procurement.APBill) gen.VoidVendorDepositResponseObject {
		return gen.VoidVendorDeposit200JSONResponse(toVendorDeposit(b))
	})
}

func (s *Server) RecordVendorDepositTaxInvoice(ctx context.Context, request gen.RecordVendorDepositTaxInvoiceRequestObject) (gen.RecordVendorDepositTaxInvoiceResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	// The operation asks for the Permission of the Faktur Pajak; seeing the document asks for its own.
	if err := requireDepositRead(user); err != nil {
		return nil, err
	}
	recorded, err := recordBillTaxInvoice(ctx, s.procurement.VendorDeposits(), request.VendorDepositId, request.Body)
	if err != nil {
		return nil, err
	}
	return gen.RecordVendorDepositTaxInvoice200JSONResponse(toVendorDeposit(recorded)), nil
}

func (s *Server) GetVendorDepositFormOptions(ctx context.Context, _ gen.GetVendorDepositFormOptionsRequestObject) (gen.GetVendorDepositFormOptionsResponseObject, error) {
	options, err := s.procurement.VendorDeposits().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorDepositFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency),
		Vendors:  mapSlice(options.Vendors, toBillableVendor),
		TaxCodes: mapSlice(options.TaxCodes, toInvoiceTaxCode),
	}, nil
}

func (s *Server) GetVendorDepositFilterOptions(ctx context.Context, _ gen.GetVendorDepositFilterOptionsRequestObject) (gen.GetVendorDepositFilterOptionsResponseObject, error) {
	vendors, err := s.procurement.AllVendors(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetVendorDepositFilterOptions200JSONResponse{Vendors: mapSlice(vendors, toVendorRef)}, nil
}

// vendorDepositDraftOf is the one line a Uang Muka Vendor is kept as.
func vendorDepositDraftOf(body gen.VendorDepositInput) procurement.APBillDraft {
	return procurement.APBillDraft{
		VendorID:         body.VendorId,
		VendorBillNumber: body.VendorBillNumber,
		BillDate:         body.BillDate.Time,
		PostingDate:      body.PostingDate.Time,
		DueDate:          body.DueDate.Time,
		Notes:            valueOr(body.Notes),
		TaxInvoice:       taxInvoiceInputOf(body.TaxInvoiceNumber, body.TaxInvoiceDate, body.TaxInvoiceFirstDate),
		Lines: []procurement.APBillLineInput{{
			Description: body.Description,
			UnitPrice:   nullDecimalOf(body.Amount),
			TaxCodeID:   body.TaxCodeId,

			PPNAmount:        body.PpnAmount,
			PPh23Amount:      body.Pph23Amount,
			PPNNotCreditable: body.PpnCreditable != nil && !*body.PpnCreditable,
		}},
	}
}

func toVendorDeposit(b procurement.APBill) gen.VendorDeposit {
	// Saving writes one line (procurement.apDocument), or none when nothing of it is filled in yet.
	line := procurement.APBillLine{PPNCreditable: true}
	if len(b.Lines) > 0 {
		line = b.Lines[0]
	}
	// Without a Keterangan the line is incomplete and has no amount yet, while the Nominal typed is its
	// price: a Uang Muka's quantity is one.
	amount := line.Amount
	if !amount.Valid {
		amount = line.UnitPrice
	}
	deposit := gen.VendorDeposit{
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

		Provisional: b.Provisional,
		Description: line.Description,
		Amount:      optionalDecimal(amount),
		DppAmount:   optionalDecimal(line.DPPAmount),
		PpnAmount:   optionalDecimal(line.PPNAmount),
		Pph23Amount: optionalDecimal(line.PPh23Amount),

		PpnComputed:     line.PPNComputed,
		Pph23Computed:   line.PPh23Computed,
		PpnOverridden:   line.PPNOverridden,
		Pph23Overridden: line.PPh23Overridden,
		PpnCreditable:   line.PPNCreditable,

		Total:        b.Total,
		NetPayable:   b.NetPayable,
		BilledVendor: toBilledVendor(b.BilledVendor),
		Duplicates:   mapSlice(b.Duplicates, toAPBillRef),
		Settlement:   toAPBillSettlement(b.Settlement),
		Version:      int(b.Version),
		Trail:        toDocumentTrail(b.Trail),
	}
	if balance := b.Balance; balance != nil {
		deposit.Balance = &gen.VendorDepositBalance{
			Remaining: balance.Remaining,
			Uses: mapSlice(balance.Uses, func(u procurement.DepositUse) gen.VendorDepositUse {
				return gen.VendorDepositUse{
					ApBillId: u.APBillID, Number: u.Number, PostingDate: openapi_types.Date{Time: u.PostingDate}, Amount: u.Amount,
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
