package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// Transfer Kas/Bank (Cash Transfer): one finance.CashTransfers, whose other Document Status
// actions run through the lifecycle of finance.Service like every Source Document's. A method
// answers its response alongside any error: the generated strict server ignores the response once
// there is one.

func (s *Server) ListCashTransfers(ctx context.Context, r gen.ListCashTransfersRequestObject) (gen.ListCashTransfersResponseObject, error) {
	window, err := pageOf(r.Params.Page, r.Params.PageSize)
	if err != nil {
		return gen.ListCashTransfers200JSONResponse{}, err
	}
	filter := cashTransferFilter(ctx, r.Params)
	page, err := s.finance.CashTransfers().List(ctx, filter, window)
	if err != nil {
		return gen.ListCashTransfers200JSONResponse{}, err
	}
	return gen.ListCashTransfers200JSONResponse(gen.CashTransferPage{
		Items: mapSlice(page.Items, toCashTransferSummary), Total: int(page.Total), Summary: toListSummary(page.Summary),
	}), nil
}

func (s *Server) GetCashTransferFormOptions(ctx context.Context, _ gen.GetCashTransferFormOptionsRequestObject) (gen.GetCashTransferFormOptionsResponseObject, error) {
	options, err := s.finance.CashTransfers().FormOptions(ctx)
	if err != nil {
		return gen.GetCashTransferFormOptions200JSONResponse{}, err
	}
	return gen.GetCashTransferFormOptions200JSONResponse{
		Currency: toCurrency(options.Currency), CashAccounts: mapSlice(options.CashAccounts, toCashMovementCashAccount),
		FeeAccounts: mapSlice(options.FeeAccounts, toAccountRef), CostCenters: mapSlice(options.CostCenters, toCostCenterRef),
	}, nil
}

func (s *Server) GetCashTransferFilterOptions(ctx context.Context, _ gen.GetCashTransferFilterOptionsRequestObject) (gen.GetCashTransferFilterOptionsResponseObject, error) {
	options, err := s.cashMovementFilterOptions(ctx)
	return gen.GetCashTransferFilterOptions200JSONResponse(options), err
}

func (s *Server) GetCashTransfer(ctx context.Context, r gen.GetCashTransferRequestObject) (gen.GetCashTransferResponseObject, error) {
	document, err := s.cashTransferByID(ctx, r.CashTransferId)
	return gen.GetCashTransfer200JSONResponse(document), err
}

func (s *Server) CreateCashTransfer(ctx context.Context, r gen.CreateCashTransferRequestObject) (gen.CreateCashTransferResponseObject, error) {
	userID, err := currentUserWithBody(ctx, r.Body)
	if err != nil {
		return gen.CreateCashTransfer201JSONResponse{}, err
	}
	created, err := s.finance.CashTransfers().Create(ctx, userID, cashTransferDraftOf(*r.Body))
	if err != nil {
		return gen.CreateCashTransfer201JSONResponse{}, err
	}
	return gen.CreateCashTransfer201JSONResponse(toCashTransfer(created)), nil
}

func (s *Server) UpdateCashTransfer(ctx context.Context, r gen.UpdateCashTransferRequestObject) (gen.UpdateCashTransferResponseObject, error) {
	userID, err := currentUserWithBody(ctx, r.Body)
	if err != nil {
		return gen.UpdateCashTransfer200JSONResponse{}, err
	}
	draft := cashTransferDraftOf(gen.CashTransferInput{
		SourceCashAccountId: r.Body.SourceCashAccountId, DestinationCashAccountId: r.Body.DestinationCashAccountId,
		DocumentDate: r.Body.DocumentDate, Amount: r.Body.Amount, Reference: r.Body.Reference, Notes: r.Body.Notes,
		FeeAccountId: r.Body.FeeAccountId, FeeAmount: r.Body.FeeAmount, FeeCostCenterId: r.Body.FeeCostCenterId, FeeBearer: r.Body.FeeBearer,
	})
	updated, err := s.finance.CashTransfers().Update(ctx, userID, r.CashTransferId, draft, r.Body.Version)
	if err != nil {
		return gen.UpdateCashTransfer200JSONResponse{}, err
	}
	return gen.UpdateCashTransfer200JSONResponse(toCashTransfer(updated)), nil
}

func (s *Server) DeleteCashTransfer(ctx context.Context, r gen.DeleteCashTransferRequestObject) (gen.DeleteCashTransferResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return gen.DeleteCashTransfer204Response{}, err
	}
	err = s.finance.DeleteDraft(ctx, user.ID, cashTransferRef(r.CashTransferId, r.Params.Version))
	return gen.DeleteCashTransfer204Response{}, err
}

func (s *Server) SubmitCashTransfer(ctx context.Context, r gen.SubmitCashTransferRequestObject) (gen.SubmitCashTransferResponseObject, error) {
	document, err := s.moveCashTransfer(ctx, finance.Service.SubmitDocument, r.CashTransferId, r.Body)
	return gen.SubmitCashTransfer200JSONResponse(document), err
}

func (s *Server) ReturnCashTransferToDraft(ctx context.Context, r gen.ReturnCashTransferToDraftRequestObject) (gen.ReturnCashTransferToDraftResponseObject, error) {
	version, reason := returnedBody(r.Body)
	document, err := s.moveCashTransfer(ctx, ledgerReturn(reason), r.CashTransferId, version)
	return gen.ReturnCashTransferToDraft200JSONResponse(document), err
}

func (s *Server) PostCashTransfer(ctx context.Context, r gen.PostCashTransferRequestObject) (gen.PostCashTransferResponseObject, error) {
	document, err := s.moveCashTransfer(ctx, finance.Service.PostDocument, r.CashTransferId, r.Body)
	return gen.PostCashTransfer200JSONResponse(document), err
}

func (s *Server) VoidCashTransfer(ctx context.Context, r gen.VoidCashTransferRequestObject) (gen.VoidCashTransferResponseObject, error) {
	userID, err := currentUserWithBody(ctx, r.Body)
	if err != nil {
		return gen.VoidCashTransfer200JSONResponse{}, err
	}
	ref := cashTransferRef(r.CashTransferId, r.Body.Version)
	if err := s.finance.VoidDocument(ctx, userID, ref, finance.DocumentVoid{Date: r.Body.VoidDate.Time, Reason: r.Body.Reason}); err != nil {
		return gen.VoidCashTransfer200JSONResponse{}, err
	}
	document, err := s.cashTransferByID(ctx, r.CashTransferId)
	return gen.VoidCashTransfer200JSONResponse(document), err
}

func cashTransferRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: finance.JournalSourceCashTransfer, ID: id, Version: version}
}

func (s *Server) cashTransferByID(ctx context.Context, id uuid.UUID) (gen.CashTransfer, error) {
	document, err := s.finance.CashTransfers().Get(ctx, id)
	if err != nil {
		return gen.CashTransfer{}, err
	}
	return toCashTransfer(document), nil
}

// moveCashTransfer runs a Document Status action of the lifecycle (Ajukan, Kembalikan ke Draf,
// Posting) and answers with the document it left behind.
func (s *Server) moveCashTransfer(
	ctx context.Context, act func(ledger finance.Service, ctx context.Context, by uuid.UUID, ref finance.DocumentRef) error,
	id uuid.UUID, body *gen.DocumentTransitionRequest,
) (gen.CashTransfer, error) {
	run := func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (gen.CashTransfer, error) {
		if err := act(s.finance, ctx, by, cashTransferRef(id, version)); err != nil {
			return gen.CashTransfer{}, err
		}
		return s.cashTransferByID(ctx, id)
	}
	return transition(ctx, id, body, run, func(d gen.CashTransfer) gen.CashTransfer { return d })
}

func cashTransferDraftOf(in gen.CashTransferInput) finance.CashTransferDraft {
	draft := finance.CashTransferDraft{
		SourceCashAccountID: in.SourceCashAccountId, DestinationCashAccountID: in.DestinationCashAccountId,
		DocumentDate: in.DocumentDate.Time, Amount: in.Amount, Reference: textOrEmpty(in.Reference), Notes: textOrEmpty(in.Notes),
		Fee: finance.CashTransferFeeDraft{CostCenterID: in.FeeCostCenterId, Amount: decimalOrNil(in.FeeAmount)},
	}
	if in.FeeAccountId != nil {
		draft.Fee.AccountID = *in.FeeAccountId
	}
	if in.FeeBearer != nil {
		draft.Fee.Bearer = finance.CashTransferFeeBearer(*in.FeeBearer)
	}
	return draft
}

func decimalOrNil(d *gen.Decimal4) *decimal.Decimal {
	if d == nil {
		return nil
	}
	v := decimal.Decimal(*d)
	return &v
}

func toCashTransfer(d finance.CashTransfer) gen.CashTransfer {
	out := gen.CashTransfer{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		SourceCashAccount: toCashMovementCashAccount(d.SourceCashAccount), DestinationCashAccount: toCashMovementCashAccount(d.DestinationCashAccount),
		DocumentDate: openapi_types.Date{Time: d.DocumentDate}, Amount: d.Amount, Reference: optionalString(d.Reference), Notes: optionalString(d.Notes),
		OutflowAmount: d.Outflow, InflowAmount: d.Inflow, Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate,
		Version: int(d.Version), Trail: toDocumentTrail(d.Trail),
	}
	if d.Fee != nil {
		account, amount, bearer := toAccountRef(d.Fee.Account), d.Fee.Amount, gen.CashTransferFeeBearer(d.Fee.Bearer)
		out.FeeAccount, out.FeeAmount, out.FeeBearer = &account, &amount, &bearer
		if d.Fee.CostCenter != nil {
			center := toCostCenterRef(*d.Fee.CostCenter)
			out.FeeCostCenter = &center
		}
	}
	return out
}

func toCashTransferSummary(d finance.CashTransferSummary) gen.CashTransferSummary {
	return gen.CashTransferSummary{
		Returned: d.Returned,
		Id:       d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status),
		SourceCashAccount: toCashMovementCashAccount(d.SourceCashAccount), DestinationCashAccount: toCashMovementCashAccount(d.DestinationCashAccount),
		DocumentDate: openapi_types.Date{Time: d.DocumentDate}, Reference: optionalString(d.Reference), Currency: toCurrency(d.Currency), Amount: d.Amount,
	}
}

// cashTransferFilter is what the list and its export keep.
func cashTransferFilter(ctx context.Context, p gen.ListCashTransfersParams) finance.CashTransferFilter {
	return finance.CashTransferFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned),
		Status: documentStatusOf(p.Status), CashAccountID: p.CashAccountId,
		DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
