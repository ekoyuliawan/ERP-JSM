package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) ListCustomers(ctx context.Context, request gen.ListCustomersRequestObject) (gen.ListCustomersResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.sales.Customers(ctx, sales.CustomerFilter{
		IsActive: request.Params.IsActive,
		Search:   valueOr(request.Params.Search),
		Sort:     valueOr(request.Params.Sort),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.Customer, 0, len(page.Items))
	for _, c := range page.Items {
		items = append(items, toCustomer(c))
	}
	return gen.ListCustomers200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) GetCustomer(ctx context.Context, request gen.GetCustomerRequestObject) (gen.GetCustomerResponseObject, error) {
	found, err := s.sales.Customer(ctx, request.CustomerId)
	if err != nil {
		return nil, err
	}
	return gen.GetCustomer200JSONResponse(toCustomer(found)), nil
}

func (s *Server) CreateCustomer(ctx context.Context, request gen.CreateCustomerRequestObject) (gen.CreateCustomerResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.sales.CreateCustomer(ctx, user.ID, sales.NewCustomer{
		Code: body.Code,
		CustomerFields: sales.CustomerFields{
			Name:           body.Name,
			NPWP:           valueOr(body.Npwp),
			NITKU:          valueOr(body.Nitku),
			BillingAddress: body.BillingAddress,
			PaymentTermID:  body.PaymentTermId,
			WithholdsPPh23: body.WithholdsPph23 != nil && *body.WithholdsPph23,
			VATCollector:   vatCollectorOf(body.VatCollector),
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateCustomer201JSONResponse(toCustomer(created)), nil
}

func (s *Server) UpdateCustomer(ctx context.Context, request gen.UpdateCustomerRequestObject) (gen.UpdateCustomerResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.sales.UpdateCustomer(ctx, user.ID, request.CustomerId, sales.CustomerChange{
		CustomerFields: sales.CustomerFields{
			Name:           body.Name,
			NPWP:           valueOr(body.Npwp),
			NITKU:          valueOr(body.Nitku),
			BillingAddress: body.BillingAddress,
			PaymentTermID:  body.PaymentTermId,
			WithholdsPPh23: body.WithholdsPph23 != nil && *body.WithholdsPph23,
			VATCollector:   vatCollectorOf(body.VatCollector),
		},
		IsActive: body.IsActive,
		Version:  body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateCustomer200JSONResponse(toCustomer(updated)), nil
}

// vatCollectorOf reads an optional Pemungut PPN, blank when not sent.
func vatCollectorOf(v *gen.VATCollector) sales.VATCollector {
	if v == nil {
		return ""
	}
	return sales.VATCollector(*v)
}

// valueOr reads an optional string, with a missing one as empty.
func valueOr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func toCustomer(c sales.Customer) gen.Customer {
	return gen.Customer{
		Id:             c.ID,
		Code:           c.Code,
		Name:           c.Name,
		Npwp:           c.NPWP,
		Nitku:          c.NITKU,
		BillingAddress: c.BillingAddress,
		PaymentTerm:    toPaymentTermRef(c.PaymentTerm),
		WithholdsPph23: c.WithholdsPPh23,
		VatCollector:   gen.VATCollector(c.VATCollector),
		IsActive:       c.IsActive,
		Version:        int(c.Version),
		CreatedAt:      c.CreatedAt,
		CreatedBy:      *toUserRef(c.CreatedBy),
		UpdatedAt:      c.UpdatedAt,
		UpdatedBy:      *toUserRef(c.UpdatedBy),
	}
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
