package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

func (s *Server) ListVendors(ctx context.Context, request gen.ListVendorsRequestObject) (gen.ListVendorsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.procurement.Vendors(ctx, procurement.VendorFilter{
		IsActive: request.Params.IsActive,
		Search:   valueOr(request.Params.Search),
		Sort:     valueOr(request.Params.Sort),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.Vendor, 0, len(page.Items))
	for _, v := range page.Items {
		items = append(items, toVendor(v))
	}
	return gen.ListVendors200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) GetVendor(ctx context.Context, request gen.GetVendorRequestObject) (gen.GetVendorResponseObject, error) {
	found, err := s.procurement.Vendor(ctx, request.VendorId)
	if err != nil {
		return nil, err
	}
	return gen.GetVendor200JSONResponse(toVendor(found)), nil
}

func (s *Server) CreateVendor(ctx context.Context, request gen.CreateVendorRequestObject) (gen.CreateVendorResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.procurement.CreateVendor(ctx, user.ID, procurement.NewVendor{
		Code: body.Code,
		VendorFields: procurement.VendorFields{
			Name:              body.Name,
			Type:              procurement.VendorType(body.VendorType),
			NPWP:              valueOr(body.Npwp),
			NITKU:             valueOr(body.Nitku),
			IsPKP:             body.IsPkp != nil && *body.IsPkp,
			Address:           valueOr(body.Address),
			PaymentTermID:     body.PaymentTermId,
			BankName:          valueOr(body.BankName),
			BankAccountNumber: valueOr(body.BankAccountNumber),
			BankAccountHolder: valueOr(body.BankAccountHolder),
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateVendor201JSONResponse(toVendor(created)), nil
}

func (s *Server) UpdateVendor(ctx context.Context, request gen.UpdateVendorRequestObject) (gen.UpdateVendorResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.procurement.UpdateVendor(ctx, user.ID, request.VendorId, procurement.VendorChange{
		VendorFields: procurement.VendorFields{
			Name:              body.Name,
			Type:              procurement.VendorType(body.VendorType),
			NPWP:              valueOr(body.Npwp),
			NITKU:             valueOr(body.Nitku),
			IsPKP:             body.IsPkp != nil && *body.IsPkp,
			Address:           valueOr(body.Address),
			PaymentTermID:     body.PaymentTermId,
			BankName:          valueOr(body.BankName),
			BankAccountNumber: valueOr(body.BankAccountNumber),
			BankAccountHolder: valueOr(body.BankAccountHolder),
		},
		IsActive: body.IsActive,
		Version:  body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateVendor200JSONResponse(toVendor(updated)), nil
}

func toVendor(v procurement.Vendor) gen.Vendor {
	return gen.Vendor{
		Id:                v.ID,
		Code:              v.Code,
		Name:              v.Name,
		VendorType:        gen.VendorType(v.Type),
		Npwp:              v.NPWP,
		Nitku:             v.NITKU,
		IsPkp:             v.IsPKP,
		Address:           v.Address,
		PaymentTerm:       toPaymentTermRef(v.PaymentTerm),
		BankName:          v.BankName,
		BankAccountNumber: v.BankAccountNumber,
		BankAccountHolder: v.BankAccountHolder,
		IsActive:          v.IsActive,
		Version:           int(v.Version),
		CreatedAt:         v.CreatedAt,
		CreatedBy:         *toUserRef(v.CreatedBy),
		UpdatedAt:         v.UpdatedAt,
		UpdatedBy:         *toUserRef(v.UpdatedBy),
	}
}

func (s *Server) GetVendorFormOptions(ctx context.Context, _ gen.GetVendorFormOptionsRequestObject) (gen.GetVendorFormOptionsResponseObject, error) {
	options, err := s.procurement.VendorFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	terms := make([]gen.PaymentTermRef, 0, len(options.PaymentTerms))
	for _, term := range options.PaymentTerms {
		terms = append(terms, toPaymentTermRef(term))
	}
	return gen.GetVendorFormOptions200JSONResponse{PaymentTerms: terms}, nil
}
