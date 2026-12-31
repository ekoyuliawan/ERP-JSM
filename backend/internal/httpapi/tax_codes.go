package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListTaxCodes(ctx context.Context, request gen.ListTaxCodesRequestObject) (gen.ListTaxCodesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.finance.TaxCodes(ctx, finance.TaxCodeFilter{IsActive: request.Params.IsActive, Sort: valueOr(request.Params.Sort)}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.TaxCode, 0, len(page.Items))
	for _, c := range page.Items {
		items = append(items, toTaxCode(c))
	}
	return gen.ListTaxCodes200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) CreateTaxCode(ctx context.Context, request gen.CreateTaxCodeRequestObject) (gen.CreateTaxCodeResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.finance.CreateTaxCode(ctx, user.ID, finance.NewTaxCode{
		Code:           body.Code,
		Name:           body.Name,
		DPPNumerator:   body.DppNumerator,
		DPPDenominator: body.DppDenominator,
		PPNRate:        body.PpnRate,
		PPh23Rate:      body.Pph23Rate,
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateTaxCode201JSONResponse(toTaxCode(created)), nil
}

func (s *Server) UpdateTaxCode(ctx context.Context, request gen.UpdateTaxCodeRequestObject) (gen.UpdateTaxCodeResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.finance.UpdateTaxCode(ctx, user.ID, request.TaxCodeId, finance.TaxCodeChange{
		Name:     body.Name,
		IsActive: body.IsActive,
		Version:  body.Version,

		RuleFieldsSent: ruleFieldsSent(body),
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateTaxCode200JSONResponse(toTaxCode(updated)), nil
}

func toTaxCode(c finance.TaxCode) gen.TaxCode {
	return gen.TaxCode{
		Id:             c.ID,
		Code:           c.Code,
		Name:           c.Name,
		DppNumerator:   int(c.DPPNumerator),
		DppDenominator: int(c.DPPDenominator),
		PpnRate:        c.PPNRate,
		Pph23Rate:      c.PPh23Rate,
		IsActive:       c.IsActive,
		Version:        int(c.Version),
		UpdatedAt:      c.UpdatedAt,
		UpdatedBy:      *toUserRef(c.UpdatedBy),
	}
}

// ruleFieldsSent names each tax rule field the update body carries.
func ruleFieldsSent(body *gen.UpdateTaxCodeRequest) []string {
	var fields []string
	for _, f := range []struct {
		name string
		sent bool
	}{
		{"dpp_denominator", body.DppDenominator != nil},
		{"dpp_numerator", body.DppNumerator != nil},
		{"pph23_rate", body.Pph23Rate != nil},
		{"ppn_rate", body.PpnRate != nil},
	} {
		if f.sent {
			fields = append(fields, f.name)
		}
	}
	return fields
}
