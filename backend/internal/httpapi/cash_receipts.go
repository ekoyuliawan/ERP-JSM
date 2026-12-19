// Kas Masuk's rules are shared with Kas Keluar in modules/finance/cash_movement.go, the
// CRUD/cycle pattern itself through cashMovementAction, voidCashMovement, currentUserWithBody,
// mapSlice and mapIndexed in this package's own cash_movement.go, and now their wire types too
// (CashMovementCashAccount, CashMovementLine, CashMovementLineInput, CashMovementFormOptions,
// CashMovementFilterOptions in api/openapi.yaml). What is left is one Go method per operationId,
// each a distinct name the generated gen.StrictServerInterface demands, calling straight into
// that shared form; there is no further logic or type left here to extract.
//
//nolint:dupl // mirrors cash_disbursements.go method for method; see the comment above for why.
package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListCashReceipts(ctx context.Context, request gen.ListCashReceiptsRequestObject) (gen.ListCashReceiptsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	filter := finance.CashReceiptFilter{
		Status: documentStatusOf(params.Status), CashAccountID: params.CashAccountId, DateFrom: dateOf(params.DateFrom), DateTo: dateOf(params.DateTo),
	}
	page, err := s.finance.CashReceipts(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	return gen.ListCashReceipts200JSONResponse{Items: mapSlice(page.Items, toCashReceiptSummary), Total: int(page.Total)}, nil
}

func (s *Server) GetCashReceiptFormOptions(ctx context.Context, _ gen.GetCashReceiptFormOptionsRequestObject) (gen.GetCashReceiptFormOptionsResponseObject, error) {
	options, err := s.finance.CashReceiptFormOptions(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCashReceiptFormOptions200JSONResponse(
		cashMovementFormOptions(options.Currency, options.CashAccounts, options.Accounts, options.CostCenters),
	), nil
}

func (s *Server) GetCashReceiptFilterOptions(ctx context.Context, _ gen.GetCashReceiptFilterOptionsRequestObject) (gen.GetCashReceiptFilterOptionsResponseObject, error) {
	accounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCashReceiptFilterOptions200JSONResponse{CashAccounts: mapSlice(accounts, toCashMovementCashAccount)}, nil
}

func (s *Server) GetCashReceipt(ctx context.Context, request gen.GetCashReceiptRequestObject) (gen.GetCashReceiptResponseObject, error) {
	document, err := s.finance.CashReceipt(ctx, request.CashReceiptId)
	if err != nil {
		return nil, err
	}
	return gen.GetCashReceipt200JSONResponse(toCashReceipt(document)), nil
}

func (s *Server) CreateCashReceipt(ctx context.Context, request gen.CreateCashReceiptRequestObject) (gen.CreateCashReceiptResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	created, err := s.finance.CreateCashReceipt(ctx, userID, cashReceiptDraftOf(*request.Body))
	if err != nil {
		return nil, err
	}
	return gen.CreateCashReceipt201JSONResponse(toCashReceipt(created)), nil
}

func (s *Server) UpdateCashReceipt(ctx context.Context, request gen.UpdateCashReceiptRequestObject) (gen.UpdateCashReceiptResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	body := request.Body
	draft := cashReceiptDraftOf(gen.CashReceiptInput{
		CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate, Payer: body.Payer,
		Reference: body.Reference, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := s.finance.UpdateCashReceipt(ctx, userID, request.CashReceiptId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCashReceipt200JSONResponse(toCashReceipt(updated)), nil
}

func (s *Server) DeleteCashReceipt(ctx context.Context, request gen.DeleteCashReceiptRequestObject) (gen.DeleteCashReceiptResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	err = s.finance.DeleteDraft(ctx, user.ID, cashReceiptRef(request.CashReceiptId, request.Params.Version))
	if err != nil {
		return nil, err
	}
	return gen.DeleteCashReceipt204Response{}, nil
}

func (s *Server) SubmitCashReceipt(ctx context.Context, request gen.SubmitCashReceiptRequestObject) (gen.SubmitCashReceiptResponseObject, error) {
	run := cashMovementAction(s.finance.SubmitDocument, cashReceiptRef, s.finance.CashReceipt)
	return transition(ctx, request.CashReceiptId, request.Body, run, func(d finance.CashReceipt) gen.SubmitCashReceiptResponseObject {
		return gen.SubmitCashReceipt200JSONResponse(toCashReceipt(d))
	})
}

func (s *Server) PostCashReceipt(ctx context.Context, request gen.PostCashReceiptRequestObject) (gen.PostCashReceiptResponseObject, error) {
	run := cashMovementAction(s.finance.PostDocument, cashReceiptRef, s.finance.CashReceipt)
	return transition(ctx, request.CashReceiptId, request.Body, run, func(d finance.CashReceipt) gen.PostCashReceiptResponseObject {
		return gen.PostCashReceipt200JSONResponse(toCashReceipt(d))
	})
}

func (s *Server) ReturnCashReceiptToDraft(ctx context.Context, request gen.ReturnCashReceiptToDraftRequestObject) (gen.ReturnCashReceiptToDraftResponseObject, error) {
	run := cashMovementAction(s.finance.ReturnDocumentToDraft, cashReceiptRef, s.finance.CashReceipt)
	return transition(ctx, request.CashReceiptId, request.Body, run, func(d finance.CashReceipt) gen.ReturnCashReceiptToDraftResponseObject {
		return gen.ReturnCashReceiptToDraft200JSONResponse(toCashReceipt(d))
	})
}

func (s *Server) VoidCashReceipt(ctx context.Context, request gen.VoidCashReceiptRequestObject) (gen.VoidCashReceiptResponseObject, error) {
	userID, err := currentUserWithBody(ctx, request.Body)
	if err != nil {
		return nil, err
	}
	ref := cashReceiptRef(request.CashReceiptId, request.Body.Version)
	void := finance.DocumentVoid{Date: request.Body.VoidDate.Time, Reason: request.Body.Reason}
	voided, err := voidCashMovement(ctx, userID, ref, void, s.finance.VoidDocument, s.finance.CashReceipt)
	if err != nil {
		return nil, err
	}
	return gen.VoidCashReceipt200JSONResponse(toCashReceipt(voided)), nil
}

func cashReceiptRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: finance.JournalSourceCashReceipt, ID: id, Version: version}
}

func cashReceiptDraftOf(in gen.CashReceiptInput) finance.CashReceiptDraft {
	return finance.CashReceiptDraft{
		CashAccountID: in.CashAccountId, DocumentDate: in.DocumentDate.Time, Payer: textOrEmpty(in.Payer),
		Reference: textOrEmpty(in.Reference), Notes: textOrEmpty(in.Notes),
		Lines: mapSlice(in.Lines, cashReceiptDraftLineOf),
	}
}

func cashReceiptDraftLineOf(l gen.CashMovementLineInput) finance.CashReceiptDraftLine {
	return finance.CashReceiptDraftLine{
		AccountID: l.AccountId, Side: finance.JournalSide(l.Side), Amount: l.Amount,
		Description: textOrEmpty(l.Description), CostCenterID: l.CostCenterId,
	}
}

func toCashReceiptSummary(d finance.CashReceiptSummary) gen.CashReceiptSummary {
	return gen.CashReceiptSummary{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Payer: optionalString(d.Payer), Reference: optionalString(d.Reference), Currency: toCurrency(d.Currency), NetTotal: d.NetTotal,
	}
}

func toCashReceipt(d finance.CashReceipt) gen.CashReceipt {
	return gen.CashReceipt{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Payer: optionalString(d.Payer), Reference: optionalString(d.Reference), Notes: optionalString(d.Notes),
		Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate, Lines: mapIndexed(d.Lines, toCashMovementLine),
		NetTotal: d.NetTotal, Version: int(d.Version), Trail: toDocumentTrail(d.Trail),
	}
}
