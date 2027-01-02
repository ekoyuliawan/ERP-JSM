package httpapi

import (
	"context"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// Kas Keluar (Cash Disbursement) and Kas Masuk (Cash Receipt) are one finance.CashMovements
// shape each (ADR 0017), and share every wire schema but their own document, list row and
// input, which name who the money moved with (payee, payer). gen.StrictServerInterface wants one
// method per operationId, so each operation keeps one thin method per kind, side by side below,
// calling into cashMovementKindAPI. A method answers its response alongside any error: the
// generated strict server ignores the response once there is one.

func (s *Server) ListCashDisbursements(ctx context.Context, r gen.ListCashDisbursementsRequestObject) (gen.ListCashDisbursementsResponseObject, error) {
	page, err := s.cashDisbursements().list(ctx, r.Params)
	return gen.ListCashDisbursements200JSONResponse(page), err
}

func (s *Server) ListCashReceipts(ctx context.Context, r gen.ListCashReceiptsRequestObject) (gen.ListCashReceiptsResponseObject, error) {
	page, err := s.cashReceipts().list(ctx, cashMovementListParams(r.Params))
	return gen.ListCashReceipts200JSONResponse(gen.CashReceiptPage{
		Items: mapSlice(page.Items, toCashReceiptSummary), Total: page.Total, Summary: page.Summary,
	}), err
}

func (s *Server) GetCashDisbursementFormOptions(ctx context.Context, _ gen.GetCashDisbursementFormOptionsRequestObject) (gen.GetCashDisbursementFormOptionsResponseObject, error) {
	options, err := s.cashDisbursements().formOptions(ctx)
	return gen.GetCashDisbursementFormOptions200JSONResponse(options), err
}

func (s *Server) GetCashReceiptFormOptions(ctx context.Context, _ gen.GetCashReceiptFormOptionsRequestObject) (gen.GetCashReceiptFormOptionsResponseObject, error) {
	options, err := s.cashReceipts().formOptions(ctx)
	return gen.GetCashReceiptFormOptions200JSONResponse(options), err
}

func (s *Server) GetCashDisbursementFilterOptions(ctx context.Context, _ gen.GetCashDisbursementFilterOptionsRequestObject) (gen.GetCashDisbursementFilterOptionsResponseObject, error) {
	options, err := s.cashMovementFilterOptions(ctx)
	return gen.GetCashDisbursementFilterOptions200JSONResponse(options), err
}

func (s *Server) GetCashReceiptFilterOptions(ctx context.Context, _ gen.GetCashReceiptFilterOptionsRequestObject) (gen.GetCashReceiptFilterOptionsResponseObject, error) {
	options, err := s.cashMovementFilterOptions(ctx)
	return gen.GetCashReceiptFilterOptions200JSONResponse(options), err
}

func (s *Server) GetCashDisbursement(ctx context.Context, r gen.GetCashDisbursementRequestObject) (gen.GetCashDisbursementResponseObject, error) {
	document, err := s.cashDisbursements().get(ctx, r.CashDisbursementId)
	return gen.GetCashDisbursement200JSONResponse(document), err
}

func (s *Server) GetCashReceipt(ctx context.Context, r gen.GetCashReceiptRequestObject) (gen.GetCashReceiptResponseObject, error) {
	document, err := s.cashReceipts().get(ctx, r.CashReceiptId)
	return gen.GetCashReceipt200JSONResponse(document), err
}

func (s *Server) CreateCashDisbursement(ctx context.Context, r gen.CreateCashDisbursementRequestObject) (gen.CreateCashDisbursementResponseObject, error) {
	created, err := s.cashDisbursements().create(ctx, r.Body)
	return gen.CreateCashDisbursement201JSONResponse(created), err
}

func (s *Server) CreateCashReceipt(ctx context.Context, r gen.CreateCashReceiptRequestObject) (gen.CreateCashReceiptResponseObject, error) {
	created, err := s.cashReceipts().create(ctx, (*cashMovementInput)(r.Body))
	return gen.CreateCashReceipt201JSONResponse(created), err
}

func (s *Server) UpdateCashDisbursement(ctx context.Context, r gen.UpdateCashDisbursementRequestObject) (gen.UpdateCashDisbursementResponseObject, error) {
	updated, err := s.cashDisbursements().update(ctx, r.CashDisbursementId, r.Body)
	return gen.UpdateCashDisbursement200JSONResponse(updated), err
}

func (s *Server) UpdateCashReceipt(ctx context.Context, r gen.UpdateCashReceiptRequestObject) (gen.UpdateCashReceiptResponseObject, error) {
	updated, err := s.cashReceipts().update(ctx, r.CashReceiptId, (*cashMovementUpdate)(r.Body))
	return gen.UpdateCashReceipt200JSONResponse(updated), err
}

func (s *Server) DeleteCashDisbursement(ctx context.Context, r gen.DeleteCashDisbursementRequestObject) (gen.DeleteCashDisbursementResponseObject, error) {
	err := s.cashDisbursements().delete(ctx, r.CashDisbursementId, r.Params.Version)
	return gen.DeleteCashDisbursement204Response{}, err
}

func (s *Server) DeleteCashReceipt(ctx context.Context, r gen.DeleteCashReceiptRequestObject) (gen.DeleteCashReceiptResponseObject, error) {
	err := s.cashReceipts().delete(ctx, r.CashReceiptId, r.Params.Version)
	return gen.DeleteCashReceipt204Response{}, err
}

func (s *Server) SubmitCashDisbursement(ctx context.Context, r gen.SubmitCashDisbursementRequestObject) (gen.SubmitCashDisbursementResponseObject, error) {
	return transition(ctx, r.CashDisbursementId, r.Body, s.cashDisbursements().steps().Submit, func(d finance.CashMovement) gen.SubmitCashDisbursementResponseObject {
		return gen.SubmitCashDisbursement200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) SubmitCashReceipt(ctx context.Context, r gen.SubmitCashReceiptRequestObject) (gen.SubmitCashReceiptResponseObject, error) {
	return transition(ctx, r.CashReceiptId, r.Body, s.cashReceipts().steps().Submit, func(d finance.CashMovement) gen.SubmitCashReceiptResponseObject {
		return gen.SubmitCashReceipt200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) ApproveCashDisbursement(ctx context.Context, r gen.ApproveCashDisbursementRequestObject) (gen.ApproveCashDisbursementResponseObject, error) {
	return transition(ctx, r.CashDisbursementId, r.Body, s.cashDisbursements().steps().Approve, func(d finance.CashMovement) gen.ApproveCashDisbursementResponseObject {
		return gen.ApproveCashDisbursement200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) ReturnCashDisbursementToDraft(ctx context.Context, r gen.ReturnCashDisbursementToDraftRequestObject) (gen.ReturnCashDisbursementToDraftResponseObject, error) {
	return returnToDraft(ctx, r.CashDisbursementId, r.Body, s.cashDisbursements().steps().ReturnToDraft, func(d finance.CashMovement) gen.ReturnCashDisbursementToDraftResponseObject {
		return gen.ReturnCashDisbursementToDraft200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) ApproveCashReceipt(ctx context.Context, r gen.ApproveCashReceiptRequestObject) (gen.ApproveCashReceiptResponseObject, error) {
	return transition(ctx, r.CashReceiptId, r.Body, s.cashReceipts().steps().Approve, func(d finance.CashMovement) gen.ApproveCashReceiptResponseObject {
		return gen.ApproveCashReceipt200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) ReturnCashReceiptToDraft(ctx context.Context, r gen.ReturnCashReceiptToDraftRequestObject) (gen.ReturnCashReceiptToDraftResponseObject, error) {
	return returnToDraft(ctx, r.CashReceiptId, r.Body, s.cashReceipts().steps().ReturnToDraft, func(d finance.CashMovement) gen.ReturnCashReceiptToDraftResponseObject {
		return gen.ReturnCashReceiptToDraft200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) PostCashDisbursement(ctx context.Context, r gen.PostCashDisbursementRequestObject) (gen.PostCashDisbursementResponseObject, error) {
	return transition(ctx, r.CashDisbursementId, r.Body, s.cashDisbursements().steps().Post, func(d finance.CashMovement) gen.PostCashDisbursementResponseObject {
		return gen.PostCashDisbursement200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) PostCashReceipt(ctx context.Context, r gen.PostCashReceiptRequestObject) (gen.PostCashReceiptResponseObject, error) {
	return transition(ctx, r.CashReceiptId, r.Body, s.cashReceipts().steps().Post, func(d finance.CashMovement) gen.PostCashReceiptResponseObject {
		return gen.PostCashReceipt200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) VoidCashDisbursement(ctx context.Context, r gen.VoidCashDisbursementRequestObject) (gen.VoidCashDisbursementResponseObject, error) {
	return voidDocument(ctx, r.CashDisbursementId, r.Body, s.cashDisbursements().steps().Void, func(d finance.CashMovement) gen.VoidCashDisbursementResponseObject {
		return gen.VoidCashDisbursement200JSONResponse(toCashMovementWire(d))
	})
}

func (s *Server) VoidCashReceipt(ctx context.Context, r gen.VoidCashReceiptRequestObject) (gen.VoidCashReceiptResponseObject, error) {
	return voidDocument(ctx, r.CashReceiptId, r.Body, s.cashReceipts().steps().Void, func(d finance.CashMovement) gen.VoidCashReceiptResponseObject {
		return gen.VoidCashReceipt200JSONResponse(toCashMovementWire(d))
	})
}

// The two kinds' own schemas are field for field the same, payee and payer both generated as
// Counterparty (x-go-name in api/openapi.yaml), so either kind's converts to the other's; the
// shared helpers take Kas Keluar's under these names, and a schema that drifts from its twin
// stops the build.
type (
	cashMovementInput       = gen.CashDisbursementInput
	cashMovementUpdate      = gen.UpdateCashDisbursementRequest
	cashMovementListParams  = gen.ListCashDisbursementsParams
	cashMovementWire        = gen.CashDisbursement
	cashMovementSummaryWire = gen.CashDisbursementSummary
	cashMovementPageWire    = gen.CashDisbursementPage
)

func toCashMovementSummaryWire(d finance.CashMovementSummary) cashMovementSummaryWire {
	return cashMovementSummaryWire{
		Returned: d.Returned, Provisional: d.Provisional,
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Counterparty: optionalString(d.Counterparty), Reference: optionalString(d.Reference), Currency: toCurrency(d.Currency), NetTotal: d.NetTotal,
	}
}

func toCashReceiptSummary(d cashMovementSummaryWire) gen.CashReceiptSummary {
	return gen.CashReceiptSummary(d)
}

func toCashMovementWire(d finance.CashMovement) cashMovementWire {
	return cashMovementWire{
		Id: d.ID, DraftCode: d.DraftCode, Number: d.Number, Status: gen.DocumentStatus(d.Status), ApprovalState: approvalStateOf(d.ApprovalState),
		CashAccount: toCashMovementCashAccount(d.CashAccount), DocumentDate: openapi_types.Date{Time: d.DocumentDate},
		Counterparty: optionalString(d.Counterparty), Reference: optionalString(d.Reference), Notes: optionalString(d.Notes),
		Currency: toCurrency(d.Currency), ExchangeRate: d.ExchangeRate, Lines: mapIndexed(d.Lines, toCashMovementLine),
		NetTotal: d.NetTotal, Version: int(d.Version), Trail: toDocumentTrail(d.Trail), Provisional: d.Provisional,
	}
}

// cashMovementKindAPI is one kind as its handlers reach it: its finance.CashMovements, whose
// Document Status actions run through the lifecycle of ledger.
type cashMovementKindAPI struct {
	ledger     finance.Service
	book       finance.CashMovements
	queueSteps stepPermissions
}

func (s *Server) cashDisbursements() cashMovementKindAPI {
	return cashMovementKindAPI{ledger: s.finance, book: s.finance.CashDisbursements(), queueSteps: cashDisbursementSteps}
}

func (s *Server) cashReceipts() cashMovementKindAPI {
	return cashMovementKindAPI{ledger: s.finance, book: s.finance.CashReceipts(), queueSteps: cashReceiptSteps}
}

// ref is the lifecycle's reference to one of the kind's documents.
func (k cashMovementKindAPI) ref(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: k.book.Source(), ID: id, Version: version}
}

func (k cashMovementKindAPI) list(ctx context.Context, p cashMovementListParams) (cashMovementPageWire, error) {
	window, err := pageOf(p.Page, p.PageSize)
	if err != nil {
		return cashMovementPageWire{}, err
	}
	filter := cashMovementFilter(ctx, p, k.queueSteps)
	page, err := k.book.List(ctx, filter, window)
	if err != nil {
		return cashMovementPageWire{}, err
	}
	return cashMovementPageWire{
		Items: mapSlice(page.Items, toCashMovementSummaryWire), Total: int(page.Total), Summary: toListSummary(page.Summary),
	}, nil
}

func (k cashMovementKindAPI) formOptions(ctx context.Context) (gen.CashMovementFormOptions, error) {
	options, err := k.book.FormOptions(ctx)
	if err != nil {
		return gen.CashMovementFormOptions{}, err
	}
	return gen.CashMovementFormOptions{
		Currency: toCurrency(options.Currency), CashAccounts: mapSlice(options.CashAccounts, toCashMovementCashAccount),
		Accounts: mapSlice(options.Accounts, toAccountRef), CostCenters: mapSlice(options.CostCenters, toCostCenterRef),
	}, nil
}

// cashMovementFilterOptions is every Cash Account, inactive ones too, that either kind's list may
// be filtered by.
func (s *Server) cashMovementFilterOptions(ctx context.Context) (gen.CashMovementFilterOptions, error) {
	accounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return gen.CashMovementFilterOptions{}, err
	}
	return gen.CashMovementFilterOptions{CashAccounts: mapSlice(accounts, toCashMovementCashAccount)}, nil
}

func (k cashMovementKindAPI) get(ctx context.Context, id uuid.UUID) (cashMovementWire, error) {
	document, err := k.book.Get(ctx, id)
	if err != nil {
		return cashMovementWire{}, err
	}
	return toCashMovementWire(document), nil
}

func (k cashMovementKindAPI) create(ctx context.Context, body *cashMovementInput) (cashMovementWire, error) {
	userID, err := currentUserWithBody(ctx, body)
	if err != nil {
		return cashMovementWire{}, err
	}
	created, err := k.book.Create(ctx, userID, cashMovementDraftOf(*body))
	if err != nil {
		return cashMovementWire{}, err
	}
	return toCashMovementWire(created), nil
}

func (k cashMovementKindAPI) update(ctx context.Context, id uuid.UUID, body *cashMovementUpdate) (cashMovementWire, error) {
	userID, err := currentUserWithBody(ctx, body)
	if err != nil {
		return cashMovementWire{}, err
	}
	draft := cashMovementDraftOf(cashMovementInput{
		CashAccountId: body.CashAccountId, DocumentDate: body.DocumentDate, Counterparty: body.Counterparty,
		Reference: body.Reference, Notes: body.Notes, Lines: body.Lines,
	})
	updated, err := k.book.Update(ctx, userID, id, draft, body.Version)
	if err != nil {
		return cashMovementWire{}, err
	}
	return toCashMovementWire(updated), nil
}

func (k cashMovementKindAPI) delete(ctx context.Context, id uuid.UUID, version int) error {
	user, err := currentUser(ctx)
	if err != nil {
		return err
	}
	return k.ledger.DeleteDraft(ctx, user.ID, k.ref(id, version))
}

// steps are the Document Status steps of the kind.
func (k cashMovementKindAPI) steps() finance.DocumentSteps[finance.CashMovement] {
	return finance.StepsOf(k.ledger, k.book.Source(), k.book.Get)
}

func cashMovementDraftOf(in cashMovementInput) finance.CashMovementDraft {
	return finance.CashMovementDraft{
		CashAccountID: in.CashAccountId, DocumentDate: in.DocumentDate.Time, Counterparty: textOrEmpty(in.Counterparty),
		Reference: textOrEmpty(in.Reference), Notes: textOrEmpty(in.Notes),
		Lines: mapSlice(in.Lines, func(l gen.CashMovementLineInput) finance.CashMovementDraftLine {
			return finance.CashMovementDraftLine{
				AccountID: idOrZero(l.AccountId), Side: finance.JournalSide(l.Side), Amount: nullDecimalOf(l.Amount),
				Description: textOrEmpty(l.Description), CostCenterID: l.CostCenterId,
			}
		}),
	}
}

func toCashMovementCashAccount(c finance.CashAccountRef) gen.CashMovementCashAccount {
	return gen.CashMovementCashAccount{
		Id: c.ID, Code: c.Code, Name: c.Name, Kind: gen.CashAccountKind(c.Kind), Account: toAccountRef(c.Account),
		AllowOverdraft: c.AllowOverdraft, IsActive: c.IsActive,
	}
}

func toCashMovementLine(i int, l finance.CashMovementLine) gen.CashMovementLine {
	line := gen.CashMovementLine{
		LineNo: i + 1, Incomplete: l.Incomplete,
		Account: optionalAccountRef(l.Account), AccountType: optionalAccountType(l.AccountType),
		Description: optionalString(l.Description),
		Side:        gen.JournalSide(l.Side), Amount: optionalDecimal(l.Amount),
	}
	if l.CostCenter != nil {
		ref := toCostCenterRef(*l.CostCenter)
		line.CostCenter = &ref
	}
	return line
}

// currentUserWithBody is what an action with a body needs before it touches a document: the
// acting User, and that the request carries a body at all.
func currentUserWithBody[B any](ctx context.Context, body *B) (uuid.UUID, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if body == nil {
		return uuid.Nil, errMissingBody
	}
	return user.ID, nil
}

// cashMovementFilter is what the list and its export keep.
func cashMovementFilter(ctx context.Context, p cashMovementListParams, steps stepPermissions) finance.CashMovementFilter {
	return finance.CashMovementFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, steps),
		Status: documentStatusOf(p.Status), CashAccountID: p.CashAccountId, DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
