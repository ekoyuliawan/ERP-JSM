package httpapi

import (
	"context"
	"errors"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListAccounts(ctx context.Context, _ gen.ListAccountsRequestObject) (gen.ListAccountsResponseObject, error) {
	nodes, err := s.finance.Accounts(ctx)
	if err != nil {
		return nil, err
	}
	return gen.ListAccounts200JSONResponse{Items: toAccountNodes(nodes)}, nil
}

func (s *Server) CreateAccount(ctx context.Context, request gen.CreateAccountRequestObject) (gen.CreateAccountResponseObject, error) {
	current, ok := sessionFrom(ctx)
	if !ok {
		return nil, errors.New("permission-guarded operation reached without a session")
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	in := finance.NewAccount{
		Code:       body.Code,
		Name:       body.Name,
		Type:       finance.AccountType(body.AccountType),
		ParentID:   body.ParentId,
		IsPostable: body.IsPostable,
	}
	if body.IsCostCenterRequired != nil {
		in.IsCostCenterRequired = *body.IsCostCenterRequired
	}
	if body.IsProjectRequired != nil {
		in.IsProjectRequired = *body.IsProjectRequired
	}
	account, err := s.finance.CreateAccount(ctx, current.user.ID, in)
	if err != nil {
		return nil, err
	}
	return gen.CreateAccount201JSONResponse(toAccount(account)), nil
}

func (s *Server) UpdateAccount(ctx context.Context, request gen.UpdateAccountRequestObject) (gen.UpdateAccountResponseObject, error) {
	current, ok := sessionFrom(ctx)
	if !ok {
		return nil, errors.New("permission-guarded operation reached without a session")
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	account, err := s.finance.UpdateAccount(ctx, current.user.ID, request.AccountId, finance.AccountChange{
		Code:                 body.Code,
		Name:                 body.Name,
		Type:                 finance.AccountType(body.AccountType),
		ParentID:             body.ParentId,
		IsPostable:           body.IsPostable,
		IsActive:             body.IsActive,
		IsCostCenterRequired: body.IsCostCenterRequired,
		IsProjectRequired:    body.IsProjectRequired,
		Version:              body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateAccount200JSONResponse(toAccount(account)), nil
}

func toAccountNodes(nodes []finance.AccountNode) []gen.AccountTreeNode {
	out := make([]gen.AccountTreeNode, 0, len(nodes))
	for _, node := range nodes {
		out = append(out, gen.AccountTreeNode{Account: toAccount(node.Account), Children: toAccountNodes(node.Children)})
	}
	return out
}

func toAccount(a finance.Account) gen.Account {
	return gen.Account{
		Id:                   a.ID,
		Code:                 a.Code,
		Name:                 a.Name,
		AccountType:          gen.AccountType(a.Type),
		ParentId:             a.ParentID,
		IsPostable:           a.IsPostable,
		IsActive:             a.IsActive,
		IsCostCenterRequired: a.IsCostCenterRequired,
		IsProjectRequired:    a.IsProjectRequired,
		Version:              int(a.Version),
		UpdatedAt:            a.UpdatedAt,
		UpdatedBy:            &gen.UserRef{Id: a.UpdatedBy.ID, Email: a.UpdatedBy.Email},
	}
}
