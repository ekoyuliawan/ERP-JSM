package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListBankReconciliations(ctx context.Context, request gen.ListBankReconciliationsRequestObject) (gen.ListBankReconciliationsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	page, err := s.finance.BankReconciliations(ctx, finance.BankReconciliationFilter{CashAccountID: request.Params.CashAccountId}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.BankReconciliationSummary, 0, len(page.Items))
	for _, r := range page.Items {
		items = append(items, gen.BankReconciliationSummary{
			Id:               r.ID,
			CashAccount:      toCashAccountRef(r.CashAccount),
			StatementDate:    openapi_types.Date{Time: r.StatementDate},
			StatementBalance: r.StatementBalance,
			Status:           gen.BankReconciliationStatus(r.Status),
			CompletedBy:      optionalUserRef(r.CompletedBy),
			CompletedAt:      r.CompletedAt,
			Version:          int(r.Version),
		})
	}
	return gen.ListBankReconciliations200JSONResponse{Items: items, Total: int(page.Total), Currency: toCurrency(page.Currency)}, nil
}

func (s *Server) CreateBankReconciliation(ctx context.Context, request gen.CreateBankReconciliationRequestObject) (gen.CreateBankReconciliationResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.finance.CreateBankReconciliation(ctx, user.ID, finance.NewBankReconciliation{
		CashAccountID:    body.CashAccountId,
		StatementDate:    body.StatementDate.Time,
		StatementBalance: body.StatementBalance,
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateBankReconciliation201JSONResponse(toBankReconciliation(created)), nil
}

func (s *Server) GetBankReconciliation(ctx context.Context, request gen.GetBankReconciliationRequestObject) (gen.GetBankReconciliationResponseObject, error) {
	reconciliation, err := s.finance.BankReconciliation(ctx, request.BankReconciliationId)
	if err != nil {
		return nil, err
	}
	return gen.GetBankReconciliation200JSONResponse(toBankReconciliation(reconciliation)), nil
}

func (s *Server) UpdateBankReconciliation(ctx context.Context, request gen.UpdateBankReconciliationRequestObject) (gen.UpdateBankReconciliationResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	updated, err := s.finance.UpdateBankReconciliation(ctx, user.ID, request.BankReconciliationId, finance.BankReconciliationChange{
		StatementDate:    body.StatementDate.Time,
		StatementBalance: body.StatementBalance,
		TickedLineIDs:    body.TickedLineIds,
		Version:          body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateBankReconciliation200JSONResponse(toBankReconciliation(updated)), nil
}

func (s *Server) CompleteBankReconciliation(ctx context.Context, request gen.CompleteBankReconciliationRequestObject) (gen.CompleteBankReconciliationResponseObject, error) {
	return transition(ctx, request.BankReconciliationId, request.Body, s.finance.CompleteBankReconciliation, func(r finance.BankReconciliation) gen.CompleteBankReconciliationResponseObject {
		return gen.CompleteBankReconciliation200JSONResponse(toBankReconciliation(r))
	})
}

func (s *Server) ReopenBankReconciliation(ctx context.Context, request gen.ReopenBankReconciliationRequestObject) (gen.ReopenBankReconciliationResponseObject, error) {
	return transition(ctx, request.BankReconciliationId, request.Body, s.finance.ReopenBankReconciliation, func(r finance.BankReconciliation) gen.ReopenBankReconciliationResponseObject {
		return gen.ReopenBankReconciliation200JSONResponse(toBankReconciliation(r))
	})
}

func (s *Server) GetBankReconciliationFormOptions(ctx context.Context, _ gen.GetBankReconciliationFormOptionsRequestObject) (gen.GetBankReconciliationFormOptionsResponseObject, error) {
	active, err := s.finance.ActiveCashAccounts(ctx)
	if err != nil {
		return nil, err
	}
	refs := make([]gen.CashAccountRef, 0, len(active))
	for _, c := range active {
		refs = append(refs, toCashAccountRef(c))
	}
	return gen.GetBankReconciliationFormOptions200JSONResponse{CashAccounts: refs}, nil
}

func toCashAccountRef(c finance.CashAccountRef) gen.CashAccountRef {
	return gen.CashAccountRef{Id: c.ID, Code: c.Code, Name: c.Name, Kind: gen.CashAccountKind(c.Kind), Account: toAccountRef(c.Account)}
}

func toBankReconciliation(r finance.BankReconciliation) gen.BankReconciliation {
	lines := make([]gen.BankReconciliationLine, 0, len(r.Lines))
	for _, l := range r.Lines {
		lines = append(lines, gen.BankReconciliationLine{
			Id:           l.ID,
			EntryDate:    openapi_types.Date{Time: l.EntryDate},
			SourceType:   l.SourceType,
			SourceNumber: l.SourceNumber,
			Description:  l.Description,
			Memo:         optionalString(l.Memo),
			Side:         gen.JournalSide(l.Side),
			Amount:       l.Amount,
			IsTicked:     l.IsTicked,
		})
	}
	return gen.BankReconciliation{
		Id:                r.ID,
		CashAccount:       toCashAccountRef(r.CashAccount),
		StatementDate:     openapi_types.Date{Time: r.StatementDate},
		StatementBalance:  r.StatementBalance,
		Status:            gen.BankReconciliationStatus(r.Status),
		BookBalance:       r.BookBalance,
		ReceiptsInTransit: r.ReceiptsInTransit,
		PaymentsInTransit: r.PaymentsInTransit,
		Difference:        r.Difference,
		Lines:             lines,
		Currency:          toCurrency(r.Currency),
		Version:           int(r.Version),
		CompletedBy:       optionalUserRef(r.CompletedBy),
		CompletedAt:       r.CompletedAt,
		ReopenedBy:        optionalUserRef(r.ReopenedBy),
		ReopenedAt:        r.ReopenedAt,
		UpdatedAt:         r.UpdatedAt,
		UpdatedBy:         *toUserRef(r.UpdatedBy),
	}
}
