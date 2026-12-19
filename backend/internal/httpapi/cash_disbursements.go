// Kas Keluar's rules are shared with Kas Masuk in modules/finance/cash_movement.go, the
// CRUD/cycle pattern itself through cashMovementAction, voidCashMovement, currentUserWithBody,
// mapSlice and mapIndexed in this package's own cash_movement.go, and now their wire types too
// (CashMovementCashAccount, CashMovementLine, CashMovementLineInput, CashMovementFormOptions,
// CashMovementFilterOptions in api/openapi.yaml). What is left is one Go method per operationId,
// each a distinct name the generated gen.StrictServerInterface demands, calling straight into
// that shared form; there is no further logic or type left here to extract.
//
//nolint:dupl // mirrors cash_receipts.go method for method; see the comment above for why.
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
	return gen.ListCashDisbursements200JSONResponse{Items: mapSlice(page.Items, toCashDisbursementSummary), Total: int(page.Total)}, nil
}

func (s *Server) GetCashDisbursementFormOptions(ctx context.Context, _ gen.GetCashDisbursementFormOptionsRequestObject) (gen.GetCashDisbursementFormOptionsResponseObject, error) {
	options, err := s.finance.CashDisbursementFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCashDisbursementFormOptions200JSONResponse(
		cashMovementFormOptions(options.Currency, options.CashAccounts, options.Accounts, options.CostCenters),
	), nil
}

func (s *Server) GetCashDisbursementFilterOptions(ctx context.Context, _ gen.GetCashDisbursementFilterOptionsRequestObject) (gen.GetCashDisbursementFilterOptionsResponseObject, error) {
	accounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCashDisbursementFilterOptions200JSONResponse{CashAccounts: mapSlice(accounts, toCashMovementCashAccount)}, nil
}

func (s *Server) GetCashDisbursement(ctx context.Context, request gen.GetCashDisbursementRequestObject) (gen.GetCashDisbursementResponseObject, error) {
	document, err := s.finance.CashDisbursement(ctx, request.CashDisbursementId)
	if err != nil {
		return nil, err
	}
	return gen.GetCashDisbursement200JSONResponse(toCashDisbursement(document)), nil
}

func (s *Server) CreateCashDisbursement(ctx context.Context, request gen.CreateCashDisbursementRequestObject) (gen.CreateCashDisbursementResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	created, err := s.finance.CreateCashDisbursement(ctx, userID, cashDisbursementDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCashDisbursement201JSONResponse(toCashDisbursement(created)), nil
}

func (s *Server) UpdateCashDisbursement(ctx context.Context, request gen.UpdateCashDisbursementRequestObject) (gen.UpdateCashDisbursementResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	body := request.Body
	draft := cashDisbursementDraftOf(gen.CashDisbursementInput{
		CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate, Payee: body.Payee,
		Reference: body.Reference, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := s.finance.UpdateCashDisbursement(ctx, userID, request.CashDisbursementId, draft, body.Version)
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
	run := cashMovementAction(s.finance.SubmitDocument, cashDisbursementRef, s.finance.CashDisbursement)
	return transition(ctx, request.CashDisbursementId, request.Body, run, func(d finance.CashDisbursement) gen.SubmitCashDisbursementResponseObject {
		return gen.SubmitCashDisbursement200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) PostCashDisbursement(ctx context.Context, request gen.PostCashDisbursementRequestObject) (gen.PostCashDisbursementResponseObject, error) {
	run := cashMovementAction(s.finance.PostDocument, cashDisbursementRef, s.finance.CashDisbursement)
	return transition(ctx, request.CashDisbursementId, request.Body, run, func(d finance.CashDisbursement) gen.PostCashDisbursementResponseObject {
		return gen.PostCashDisbursement200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) ReturnCashDisbursementToDraft(ctx context.Context, request gen.ReturnCashDisbursementToDraftRequestObject) (gen.ReturnCashDisbursementToDraftResponseObject, error) {
	run := cashMovementAction(s.finance.ReturnDocumentToDraft, cashDisbursementRef, s.finance.CashDisbursement)
	return transition(ctx, request.CashDisbursementId, request.Body, run, func(d finance.CashDisbursement) gen.ReturnCashDisbursementToDraftResponseObject {
		return gen.ReturnCashDisbursementToDraft200JSONResponse(toCashDisbursement(d))
	})
}

func (s *Server) VoidCashDisbursement(ctx context.Context, request gen.VoidCashDisbursementRequestObject) (gen.VoidCashDisbursementResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	ref := cashDisbursementRef(request.CashDisbursementId, request.Body.Version)
	void := finance.DocumentVoid{Date: request.Body.VoidDate.Time, Reason: request.Body.Reason}
	voided, err := voidCashMovement(ctx, userID, ref, void, s.finance.VoidDocument, s.finance.CashDisbursement)
	if err != nil {
		return nil, err
	}
	return gen.VoidCashDisbursement200JSONResponse(toCashDisbursement(voided)), nil
}

func cashDisbursementRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: finance.JournalSourceCashDisbursement, ID: id, Version: version}
}

func cashDisbursementDraftOf(in gen.CashDisbursementInput) finance.CashDisbursementDraft {
	return finance.CashDisbursementDraft{
		CashAccountID: in.CashAccountId, DocumentDate: in.DocumentDate.Time, Payee: textOrEmpty(in.Payee),
		Reference: textOrEmpty(in.Reference), Notes: textOrEmpty(in.Notes),
		Lines: mapSlice(in.Lines, cashDisbursementDraftLineOf),
	}
}

func cashDisbursementDraftLineOf(l gen.CashMovementLineInput) finance.CashDisbursementDraftLine {
	return finance.CashDisbursementDraftLine{
		AccountID: l.AccountId, Side: finance.JournalSide(l.Side), Amount: l.Amount,
		Description: textOrEmpty(l.Description), CostCenterID: l.CostCenterId,
	}
}

func toCashDisbursementSummary(d finance.CashDisbursementSummary) gen.CashDisbursementSummary {
	return gen.CashDisbursementSummary{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Payee: optionalString(d.Payee), Reference: optionalString(d.Reference), Currency: toCurrency(d.Currency), NetTotal: d.NetTotal,
	}
}

func toCashDisbursement(d finance.CashDisbursement) gen.CashDisbursement {
	return gen.CashDisbursement{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Payee: optionalString(d.Payee), Reference: optionalString(d.Reference), Notes: optionalString(d.Notes),
		Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate, Lines: mapIndexed(d.Lines, toCashMovementLine),
		NetTotal: d.NetTotal, Version: int(d.Version), Trail: toDocumentTrail(d.Trail),
	}
}
