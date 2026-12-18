package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) ListPaymentTerms(ctx context.Context, request gen.ListPaymentTermsRequestObject) (gen.ListPaymentTermsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.sales.PaymentTerms(ctx, sales.PaymentTermFilter{
		IsActive: request.Params.IsActive,
		Search:   valueOr(request.Params.Search),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.PaymentTerm, 0, len(page.Items))
	for _, term := range page.Items {
		items = append(items, toPaymentTerm(term))
	}
	return gen.ListPaymentTerms200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) CreatePaymentTerm(ctx context.Context, request gen.CreatePaymentTermRequestObject) (gen.CreatePaymentTermResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.sales.CreatePaymentTerm(ctx, user.ID, sales.NewPaymentTerm{
		PaymentTermFields: paymentTermFieldsOf(*request.Body),
	})
	if err != nil {
		return nil, err
	}
	return gen.CreatePaymentTerm201JSONResponse(toPaymentTerm(created)), nil
}

func (s *Server) UpdatePaymentTerm(ctx context.Context, request gen.UpdatePaymentTermRequestObject) (gen.UpdatePaymentTermResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.sales.UpdatePaymentTerm(ctx, user.ID, request.PaymentTermId, sales.PaymentTermChange{
		PaymentTermFields: paymentTermFieldsOf(gen.PaymentTermFields{
			Name: body.Name, NetDays: body.NetDays, DiscountPercent: body.DiscountPercent, DiscountDays: body.DiscountDays,
		}),
		IsActive: body.IsActive,
		Version:  body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdatePaymentTerm200JSONResponse(toPaymentTerm(updated)), nil
}

func (s *Server) GetCustomerFormOptions(ctx context.Context, _ gen.GetCustomerFormOptionsRequestObject) (gen.GetCustomerFormOptionsResponseObject, error) {
	options, err := s.sales.CustomerFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	terms := make([]gen.PaymentTermRef, 0, len(options.PaymentTerms))
	for _, term := range options.PaymentTerms {
		terms = append(terms, toPaymentTermRef(term))
	}
	return gen.GetCustomerFormOptions200JSONResponse{PaymentTerms: terms}, nil
}

func paymentTermFieldsOf(body gen.PaymentTermFields) sales.PaymentTermFields {
	return sales.PaymentTermFields{
		Name:            body.Name,
		NetDays:         body.NetDays,
		DiscountPercent: body.DiscountPercent,
		DiscountDays:    body.DiscountDays,
	}
}

func toPaymentTerm(t sales.PaymentTerm) gen.PaymentTerm {
	ref := toPaymentTermRef(t.PaymentTermRef)
	return gen.PaymentTerm{
		Id:              t.ID,
		Name:            t.Name,
		NetDays:         ref.NetDays,
		DiscountPercent: ref.DiscountPercent,
		DiscountDays:    ref.DiscountDays,
		IsActive:        t.IsActive,
		Version:         int(t.Version),
		UpdatedAt:       t.UpdatedAt,
		UpdatedBy:       *toUserRef(t.UpdatedBy),
	}
}

func toPaymentTermRef(t sales.PaymentTermRef) gen.PaymentTermRef {
	ref := gen.PaymentTermRef{Id: t.ID, Name: t.Name, NetDays: int(t.NetDays)}
	if t.Discount != nil {
		days := int(t.Discount.Days)
		ref.DiscountPercent, ref.DiscountDays = &t.Discount.Percent, &days
	}
	return ref
}

// toInvoicePaymentTerm is the Payment Term frozen on an invoice, or nil for a DRAFT.
func toInvoicePaymentTerm(t *sales.InvoiceTerm) *gen.InvoicePaymentTerm {
	if t == nil {
		return nil
	}
	term := &gen.InvoicePaymentTerm{NetDays: int(t.NetDays)}
	if t.Discount != nil {
		days := int(t.Discount.Days)
		term.DiscountPercent, term.DiscountDays = &t.Discount.Percent, &days
		term.DiscountDeadline = &openapi_types.Date{Time: t.Discount.Deadline}
	}
	return term
}
