package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListCashAccounts(ctx context.Context, request gen.ListCashAccountsRequestObject) (gen.ListCashAccountsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.finance.CashAccounts(ctx, finance.CashAccountFilter{IsActive: request.Params.IsActive}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.CashAccount, 0, len(page.Items))
	for _, c := range page.Items {
		items = append(items, toCashAccount(c))
	}
	return gen.ListCashAccounts200JSONResponse{Items: items, Total: int(page.Total), Currency: toCurrency(page.Currency)}, nil
}

func (s *Server) CreateCashAccount(ctx context.Context, request gen.CreateCashAccountRequestObject) (gen.CreateCashAccountResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.finance.CreateCashAccount(ctx, user.ID, finance.NewCashAccount{
		Code:      body.Code,
		Name:      body.Name,
		Kind:      finance.CashAccountKind(body.Kind),
		AccountID: body.AccountId,
		BankDetails: finance.BankDetails{
			BankName:      textOf(body.BankName),
			AccountNumber: textOf(body.AccountNumber),
			AccountHolder: textOf(body.AccountHolder),
		},
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateCashAccount201JSONResponse(toCashAccount(created)), nil
}

func (s *Server) UpdateCashAccount(ctx context.Context, request gen.UpdateCashAccountRequestObject) (gen.UpdateCashAccountResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.finance.UpdateCashAccount(ctx, user.ID, request.CashAccountId, finance.CashAccountChange{
		Name:           body.Name,
		Kind:           finance.CashAccountKind(body.Kind),
		AccountID:      body.AccountId,
		AllowOverdraft: body.AllowOverdraft,
		IsActive:       body.IsActive,
		Version:        body.Version,
		BankDetails: finance.BankDetails{
			BankName:      textOf(body.BankName),
			AccountNumber: textOf(body.AccountNumber),
			AccountHolder: textOf(body.AccountHolder),
		},
		CodeSent: body.Code != nil,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateCashAccount200JSONResponse(toCashAccount(updated)), nil
}

func (s *Server) GetCashAccountFormOptions(ctx context.Context, _ gen.GetCashAccountFormOptionsRequestObject) (gen.GetCashAccountFormOptionsResponseObject, error) {
	candidates, err := s.finance.CashAccountCandidates(ctx)
	if err != nil {
		return nil, err
	}
	accounts := make([]gen.AccountRef, 0, len(candidates))
	for _, a := range candidates {
		accounts = append(accounts, toAccountRef(a))
	}
	return gen.GetCashAccountFormOptions200JSONResponse{Accounts: accounts}, nil
}

func toCashAccount(c finance.CashAccount) gen.CashAccount {
	return gen.CashAccount{
		Id:             c.ID,
		Code:           c.Code,
		Name:           c.Name,
		Kind:           gen.CashAccountKind(c.Kind),
		BankName:       optionalText(c.BankName),
		AccountNumber:  optionalText(c.AccountNumber),
		AccountHolder:  optionalText(c.AccountHolder),
		Account:        toAccountRef(c.Account),
		AllowOverdraft: c.AllowOverdraft,
		IsActive:       c.IsActive,
		Balance:        c.Balance,
		Version:        int(c.Version),
		UpdatedAt:      c.UpdatedAt,
		UpdatedBy:      *toUserRef(c.UpdatedBy),
	}
}

func textOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// optionalText leaves an empty text out of the response.
func optionalText(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
