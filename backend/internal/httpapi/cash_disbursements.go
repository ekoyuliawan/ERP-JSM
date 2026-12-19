package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListCashDisbursements(ctx context.Context, request gen.ListCashDisbursementsRequestObject) (gen.ListCashDisbursementsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	filter := finance.CashDisbursementFilter{
		Status: documentStatusOf(params.Status), CashAccountID: params.CashAccountId, DateFrom: dateOf(params.DateFrom), DateTo: dateOf(params.DateTo),
	}
	page, err := s.finance.CashDisbursements(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.CashDisbursementSummary, 0, len(page.Items))
	for _, d := range page.Items {
		items = append(items, gen.CashDisbursementSummary{
			Id:           d.ID,
			DraftCode:    d.DraftCode,
			Number:       d.Number,
			Status:       gen.DocumentStatus(d.Status),
			CashAccount:  toCashDisbursementCashAccount(d.CashAccount),
			DocumentDate: openapi_types.Date{Time: d.DocumentDate},
			Payee:        optionalString(d.Payee),
			Reference:    optionalString(d.Reference),
			Currency:     toCurrency(d.Currency),
			NetTotal:     d.NetTotal,
		})
	}
	return gen.ListCashDisbursements200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) GetCashDisbursementFormOptions(ctx context.Context, _ gen.GetCashDisbursementFormOptionsRequestObject) (gen.GetCashDisbursementFormOptionsResponseObject, error) {
	options, err := s.finance.CashDisbursementFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	cashAccounts := make([]gen.CashDisbursementCashAccount, 0, len(options.CashAccounts))
	for _, c := range options.CashAccounts {
		cashAccounts = append(cashAccounts, toCashDisbursementCashAccount(c))
	}
	accounts := make([]gen.AccountRef, 0, len(options.Accounts))
	for _, a := range options.Accounts {
		accounts = append(accounts, toAccountRef(a))
	}
	costCenters := make([]gen.CostCenterRef, 0, len(options.CostCenters))
	for _, c := range options.CostCenters {
		costCenters = append(costCenters, toCostCenterRef(c))
	}
	return gen.GetCashDisbursementFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), CashAccounts: cashAccounts, Accounts: accounts, CostCenters: costCenters,
	}, nil
}

func (s *Server) GetCashDisbursementFilterOptions(ctx context.Context, _ gen.GetCashDisbursementFilterOptionsRequestObject) (gen.GetCashDisbursementFilterOptionsResponseObject, error) {
	accounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return nil, err
	}
	cashAccounts := make([]gen.CashDisbursementCashAccount, 0, len(accounts))
	for _, c := range accounts {
		cashAccounts = append(cashAccounts, toCashDisbursementCashAccount(c))
	}
	return gen.GetCashDisbursementFilterOptions200JSONResponse{CashAccounts: cashAccounts}, nil
}

func (s *Server) GetCashDisbursement(ctx context.Context, request gen.GetCashDisbursementRequestObject) (gen.GetCashDisbursementResponseObject, error) {
	document, err := s.finance.CashDisbursement(ctx, request.CashDisbursementId)
	if err != nil {
		return nil, err
	}
	return gen.GetCashDisbursement200JSONResponse(toCashDisbursement(document)), nil
}

func (s *Server) CreateCashDisbursement(ctx context.Context, request gen.CreateCashDisbursementRequestObject) (gen.CreateCashDisbursementResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.finance.CreateCashDisbursement(ctx, user.ID, cashDisbursementDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCashDisbursement201JSONResponse(toCashDisbursement(created)), nil
}

func (s *Server) UpdateCashDisbursement(ctx context.Context, request gen.UpdateCashDisbursementRequestObject) (gen.UpdateCashDisbursementResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := cashDisbursementDraftOf(gen.CashDisbursementInput{
		CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate, Payee: body.Payee,
		Reference: body.Reference, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := s.finance.UpdateCashDisbursement(ctx, user.ID, request.CashDisbursementId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCashDisbursement200JSONResponse(toCashDisbursement(updated)), nil
}

func (s *Server) DeleteCashDisbursement(ctx context.Context, request gen.DeleteCashDisbursementRequestObject) (gen.DeleteCashDisbursementResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	err = s.finance.DeleteDraft(ctx, user.ID, cashDisbursementRef(request.CashDisbursementId, request.Params.Version))
	if err != nil {
		return nil, err
	}
	return gen.DeleteCashDisbursement204Response{}, nil
}

func (s *Server) SubmitCashDisbursement(ctx context.Context, request gen.SubmitCashDisbursementRequestObject) (gen.SubmitCashDisbursementResponseObject, error) {
	return transition(ctx, request.CashDisbursementId, request.Body, s.cashDisbursementAction(s.finance.SubmitDocument), func(d finance.CashDisbursement) gen.SubmitCashDisbursementResponseObject {
		return gen.SubmitCashDisbursement200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) PostCashDisbursement(ctx context.Context, request gen.PostCashDisbursementRequestObject) (gen.PostCashDisbursementResponseObject, error) {
	return transition(ctx, request.CashDisbursementId, request.Body, s.cashDisbursementAction(s.finance.PostDocument), func(d finance.CashDisbursement) gen.PostCashDisbursementResponseObject {
		return gen.PostCashDisbursement200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) ReturnCashDisbursementToDraft(ctx context.Context, request gen.ReturnCashDisbursementToDraftRequestObject) (gen.ReturnCashDisbursementToDraftResponseObject, error) {
	return transition(ctx, request.CashDisbursementId, request.Body, s.cashDisbursementAction(s.finance.ReturnDocumentToDraft), func(d finance.CashDisbursement) gen.ReturnCashDisbursementToDraftResponseObject {
		return gen.ReturnCashDisbursementToDraft200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) VoidCashDisbursement(ctx context.Context, request gen.VoidCashDisbursementRequestObject) (gen.VoidCashDisbursementResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	ref := cashDisbursementRef(request.CashDisbursementId, request.Body.Version)
	void := finance.DocumentVoid{Date: request.Body.VoidDate.Time, Reason: request.Body.Reason}
	if err := s.finance.VoidDocument(ctx, user.ID, ref, void); err != nil {
		return nil, err
	}
	voided, err := s.finance.CashDisbursement(ctx, request.CashDisbursementId)
	if err != nil {
		return nil, err
	}
	return gen.VoidCashDisbursement200JSONResponse(toCashDisbursement(voided)), nil
}

func cashDisbursementRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: finance.JournalSourceCashDisbursement, ID: id, Version: version}
}

// cashDisbursementAction is a Document Status action of the lifecycle as the Cash Disbursement
// it left behind, for transition.
func (s *Server) cashDisbursementAction(
	act func(ctx context.Context, by uuid.UUID, ref finance.DocumentRef) error,
) func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (finance.CashDisbursement, error) {
	return func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (finance.CashDisbursement, error) {
		if err := act(ctx, by, cashDisbursementRef(id, version)); err != nil {
			return finance.CashDisbursement{}, err
		}
		return s.finance.CashDisbursement(ctx, id)
	}
}

func cashDisbursementDraftOf(in gen.CashDisbursementInput) finance.CashDisbursementDraft {
	draft := finance.CashDisbursementDraft{
		CashAccountID: in.CashAccountId,
		DocumentDate:  in.DocumentDate.Time,
		Payee:         textOrEmpty(in.Payee),
		Reference:     textOrEmpty(in.Reference),
		Notes:         textOrEmpty(in.Notes),
		Lines:         make([]finance.CashDisbursementDraftLine, 0, len(in.Lines)),
	}
	for _, l := range in.Lines {
		draft.Lines = append(draft.Lines, finance.CashDisbursementDraftLine{
			AccountID:    l.AccountId,
			Side:         finance.JournalSide(l.Side),
			Amount:       l.Amount,
			Description:  textOrEmpty(l.Description),
			CostCenterID: l.CostCenterId,
		})
	}
	return draft
}

func toCashDisbursementCashAccount(c finance.CashAccountRef) gen.CashDisbursementCashAccount {
	return gen.CashDisbursementCashAccount{
		Id: c.ID, Code: c.Code, Name: c.Name, Kind: gen.CashAccountKind(c.Kind), Account: toAccountRef(c.Account),
		AllowOverdraft: c.AllowOverdraft, IsActive: c.IsActive,
	}
}

func toCashDisbursement(d finance.CashDisbursement) gen.CashDisbursement {
	lines := make([]gen.CashDisbursementLine, 0, len(d.Lines))
	for i, l := range d.Lines {
		line := gen.CashDisbursementLine{
			LineNo:      i + 1,
			Account:     toAccountRef(l.Account),
			Description: optionalString(l.Description),
			Side:        gen.JournalSide(l.Side),
			Amount:      l.Amount,
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	return gen.CashDisbursement{
		Id:           d.ID,
		DraftCode:    d.DraftCode,
		Number:       d.Number,
		Status:       gen.DocumentStatus(d.Status),
		CashAccount:  toCashDisbursementCashAccount(d.CashAccount),
		DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Payee:        optionalString(d.Payee),
		Reference:    optionalString(d.Reference),
		Notes:        optionalString(d.Notes),
		Currency:     toCurrency(d.Currency),
		ExchangeRate: d.ExchangeRate,
		Lines:        lines,
		NetTotal:     d.NetTotal,
		Version:      int(d.Version),
		Trail:        toDocumentTrail(d.Trail),
	}
}
