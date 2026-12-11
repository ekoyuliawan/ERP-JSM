package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListAccounts(ctx context.Context, request gen.ListAccountsRequestObject) (gen.ListAccountsResponseObject, error) {
	filter := finance.AccountFilter{Unmapped: request.Params.Unmapped != nil && *request.Params.Unmapped}
	nodes, err := s.finance.Accounts(ctx, filter)
	if err != nil {
		return nil, err
	}
	return gen.ListAccounts200JSONResponse{Items: toAccountNodes(nodes)}, nil
}

func (s *Server) CreateAccount(ctx context.Context, request gen.CreateAccountRequestObject) (gen.CreateAccountResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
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
		ReportLine: (*finance.ReportLineCode)(body.ReportLine),
	}
	if body.IsCostCenterRequired != nil {
		in.IsCostCenterRequired = *body.IsCostCenterRequired
	}
	if body.IsProjectRequired != nil {
		in.IsProjectRequired = *body.IsProjectRequired
	}
	account, err := s.finance.CreateAccount(ctx, user.ID, in)
	if err != nil {
		return nil, err
	}
	return gen.CreateAccount201JSONResponse(toAccount(account)), nil
}

func (s *Server) UpdateAccount(ctx context.Context, request gen.UpdateAccountRequestObject) (gen.UpdateAccountResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	account, err := s.finance.UpdateAccount(ctx, user.ID, request.AccountId, finance.AccountChange{
		Code:                 body.Code,
		Name:                 body.Name,
		Type:                 finance.AccountType(body.AccountType),
		ParentID:             body.ParentId,
		IsPostable:           body.IsPostable,
		IsActive:             body.IsActive,
		IsCostCenterRequired: body.IsCostCenterRequired,
		IsProjectRequired:    body.IsProjectRequired,
		ReportLine:           (*finance.ReportLineCode)(body.ReportLine),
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
		ReportLine:           (*gen.ReportLineCode)(a.ReportLine),
		Version:              int(a.Version),
		UpdatedAt:            a.UpdatedAt,
		UpdatedBy:            toUserRef(a.UpdatedBy),
	}
}

func (s *Server) ListReportLines(_ context.Context, _ gen.ListReportLinesRequestObject) (gen.ListReportLinesResponseObject, error) {
	lines := s.finance.ReportLines()
	items := make([]gen.ReportLine, 0, len(lines))
	for _, line := range lines {
		items = append(items, gen.ReportLine{
			Code:        gen.ReportLineCode(line.Code),
			Label:       line.Label,
			Group:       gen.ReportLineGroup(line.Group),
			AccountType: gen.AccountType(line.AccountType),
		})
	}
	return gen.ListReportLines200JSONResponse{Items: items}, nil
}
