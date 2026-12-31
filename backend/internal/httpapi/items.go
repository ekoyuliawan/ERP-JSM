package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func (s *Server) ListItems(ctx context.Context, request gen.ListItemsRequestObject) (gen.ListItemsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.sales.Items(ctx, core.ItemFilter{
		IsActive: request.Params.IsActive,
		Search:   valueOr(request.Params.Search),
		Sort:     valueOr(request.Params.Sort),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.Item, 0, len(page.Items))
	for _, item := range page.Items {
		items = append(items, toItem(item))
	}
	return gen.ListItems200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) CreateItem(ctx context.Context, request gen.CreateItemRequestObject) (gen.CreateItemResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.sales.CreateItem(ctx, user.ID, sales.NewItem{
		Code: body.Code,
		Name: body.Name,
		Unit: body.Unit,
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{
			RevenueAccountID: body.RevenueAccountId,
			DefaultTaxCodeID: body.DefaultTaxCodeId,
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateItem201JSONResponse(toItem(created)), nil
}

func (s *Server) UpdateItem(ctx context.Context, request gen.UpdateItemRequestObject) (gen.UpdateItemResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.sales.UpdateItem(ctx, user.ID, request.ItemId, sales.ItemChange{
		Name:     body.Name,
		Unit:     body.Unit,
		IsActive: body.IsActive,
		Version:  body.Version,
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{
			RevenueAccountID: body.RevenueAccountId,
			DefaultTaxCodeID: body.DefaultTaxCodeId,
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateItem200JSONResponse(toItem(updated)), nil
}

func (s *Server) GetItemFormOptions(ctx context.Context, _ gen.GetItemFormOptionsRequestObject) (gen.GetItemFormOptionsResponseObject, error) {
	options, err := s.sales.ItemFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	accounts := make([]gen.AccountRef, 0, len(options.RevenueAccounts))
	for _, a := range options.RevenueAccounts {
		accounts = append(accounts, toAccountRef(a))
	}
	taxCodes := make([]gen.TaxCodeRef, 0, len(options.TaxCodes))
	for _, t := range options.TaxCodes {
		taxCodes = append(taxCodes, toTaxCodeRef(t))
	}
	return gen.GetItemFormOptions200JSONResponse{RevenueAccounts: accounts, TaxCodes: taxCodes}, nil
}

func toTaxCodeRef(t finance.TaxCodeRef) gen.TaxCodeRef {
	return gen.TaxCodeRef{Id: t.ID, Code: t.Code, Name: t.Name, IsActive: t.IsActive}
}

func toItem(item sales.Item) gen.Item {
	out := gen.Item{
		Id:        item.ID,
		Code:      item.Code,
		Name:      item.Name,
		ItemType:  gen.ItemType(item.Type),
		Unit:      item.Unit,
		IsActive:  item.IsActive,
		Version:   int(item.Version),
		UpdatedAt: item.UpdatedAt,
		UpdatedBy: *toUserRef(item.UpdatedBy),
	}
	if item.RevenueAccount != nil {
		account := toAccountRef(*item.RevenueAccount)
		out.RevenueAccount = &account
	}
	if item.DefaultTaxCode != nil {
		taxCode := toTaxCodeRef(*item.DefaultTaxCode)
		out.DefaultTaxCode = &taxCode
	}
	return out
}
