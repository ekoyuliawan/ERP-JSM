package httpapi

import (
	"context"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// transition answers one versioned Document Status action of a Source Document (Ajukan,
// Kembalikan ke Draf, Posting): run moves the document id on behalf of the current User at the
// version the body names, and respond answers the document as it then is.
func transition[D, R any](
	ctx context.Context, id uuid.UUID, body *gen.DocumentTransitionRequest,
	run func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error), respond func(D) R,
) (R, error) {
	var none R
	user, err := currentUser(ctx)
	if err != nil {
		return none, err
	}
	if body == nil {
		return none, errMissingBody
	}
	doc, err := run(ctx, user.ID, id, body.Version)
	if err != nil {
		return none, err
	}
	return respond(doc), nil
}

// returnToDraft answers Kembalikan ke Draf as transition does, handing run the Return Reason the
// body names.
func returnToDraft[D, R any](
	ctx context.Context, id uuid.UUID, body *gen.DocumentReturnRequest,
	run func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (D, error), respond func(D) R,
) (R, error) {
	version, reason := returnedBody(body)
	return transition(ctx, id, version, func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
		return run(ctx, by, id, version, reason)
	}, respond)
}

// returnedBody is a return's body as its version, the form every status action takes, and reason.
func returnedBody(body *gen.DocumentReturnRequest) (*gen.DocumentTransitionRequest, string) {
	if body == nil {
		return nil, ""
	}
	return &gen.DocumentTransitionRequest{Version: body.Version}, textOf(body.Reason)
}

// voidDocument answers Void as transition does, handing run the date and reason the body names.
func voidDocument[D, R any](
	ctx context.Context, id uuid.UUID, body *gen.DocumentVoidRequest,
	run func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (D, error), respond func(D) R,
) (R, error) {
	var none R
	userID, err := currentUserWithBody(ctx, body)
	if err != nil {
		return none, err
	}
	doc, err := run(ctx, userID, id, body.Version, finance.DocumentVoid{Date: body.VoidDate.Time, Reason: body.Reason})
	if err != nil {
		return none, err
	}
	return respond(doc), nil
}

// mapSlice converts every element of in on its own, for a wire list that is just its domain
// slice's elements converted one by one.
func mapSlice[In, Out any](in []In, convert func(In) Out) []Out {
	out := make([]Out, 0, len(in))
	for _, v := range in {
		out = append(out, convert(v))
	}
	return out
}

// mapIndexed is mapSlice for a conversion that also needs the element's position, such as a
// Source Document line's LineNo.
func mapIndexed[In, Out any](in []In, convert func(i int, v In) Out) []Out {
	out := make([]Out, 0, len(in))
	for i, v := range in {
		out = append(out, convert(i, v))
	}
	return out
}

// toDocumentTrail is the one mapper of every Source Document's Document Trail.
func toDocumentTrail(t finance.DocumentTrail) gen.DocumentTrail {
	return gen.DocumentTrail{
		CreatedAt:            t.CreatedAt,
		CreatedBy:            *toUserRef(t.CreatedBy),
		UpdatedAt:            t.UpdatedAt,
		UpdatedBy:            *toUserRef(t.UpdatedBy),
		SubmittedAt:          t.SubmittedAt,
		SubmittedBy:          optionalUserRef(t.SubmittedBy),
		ApprovedAt:           t.ApprovedAt,
		ApprovedBy:           optionalUserRef(t.ApprovedBy),
		PostedAt:             t.PostedAt,
		PostedBy:             optionalUserRef(t.PostedBy),
		JournalEntry:         optionalJournalEntry(t.JournalEntry),
		VoidedAt:             t.VoidedAt,
		VoidedBy:             optionalUserRef(t.VoidedBy),
		VoidDate:             optionalDate(t.VoidDate),
		VoidReason:           optionalString(t.VoidReason),
		ReversalJournalEntry: optionalJournalEntry(t.ReversalJournalEntry),
		ReturnedAt:           t.ReturnedAt,
		ReturnedBy:           optionalUserRef(t.ReturnedBy),
		ReturnReason:         optionalString(t.ReturnReason),
	}
}

func settlementStatusOf(status *gen.SettlementStatus) *finance.SettlementStatus {
	if status == nil {
		return nil
	}
	s := finance.SettlementStatus(*status)
	return &s
}

// standingFields are a list row's outstanding and settlement_status, both absent for a document
// that is not POSTED.
func standingFields(standing *finance.SettlementStanding) (*decimal.Decimal, *gen.SettlementStatus) {
	if standing == nil {
		return nil, nil
	}
	status := gen.SettlementStatus(standing.Status)
	return &standing.Outstanding, &status
}

// documentStatusOf is a document list's status filter as the request gives it.
func documentStatusOf(status *gen.DocumentStatus) *finance.DocumentStatus {
	if status == nil {
		return nil
	}
	s := finance.DocumentStatus(*status)
	return &s
}

// stepPermissions are the Permissions of the two steps a Diajukan document waits for.
type stepPermissions struct{ approve, post gen.Permission }

var (
	manualJournalSteps     = stepPermissions{gen.PermissionManualJournalApprove, gen.PermissionManualJournalPost}
	salesInvoiceSteps      = stepPermissions{gen.PermissionSalesInvoiceApprove, gen.PermissionSalesInvoicePost}
	customerDepositSteps   = stepPermissions{gen.PermissionCustomerDepositApprove, gen.PermissionCustomerDepositPost}
	customerPaymentSteps   = stepPermissions{gen.PermissionCustomerPaymentApprove, gen.PermissionCustomerPaymentPost}
	customerRefundSteps    = stepPermissions{gen.PermissionCustomerRefundApprove, gen.PermissionCustomerRefundPost}
	creditNoteSteps        = stepPermissions{gen.PermissionCreditNoteApprove, gen.PermissionCreditNotePost}
	openingReceivableSteps = stepPermissions{gen.PermissionOpeningReceivableApprove, gen.PermissionOpeningReceivablePost}
	apBillSteps            = stepPermissions{gen.PermissionAPBillApprove, gen.PermissionAPBillPost}
	vendorDepositSteps     = stepPermissions{gen.PermissionVendorDepositApprove, gen.PermissionVendorDepositPost}
	vendorPaymentSteps     = stepPermissions{gen.PermissionVendorPaymentApprove, gen.PermissionVendorPaymentPost}
	openingPayableSteps    = stepPermissions{gen.PermissionOpeningPayableApprove, gen.PermissionOpeningPayablePost}
	cashDisbursementSteps  = stepPermissions{gen.PermissionCashDisbursementApprove, gen.PermissionCashDisbursementPost}
	cashReceiptSteps       = stepPermissions{gen.PermissionCashReceiptApprove, gen.PermissionCashReceiptPost}
	cashTransferSteps      = stepPermissions{gen.PermissionCashTransferApprove, gen.PermissionCashTransferPost}
)

// ownFilterOf is what `mine` and `returned` keep of a list, and who its queues leave their own
// submission out for: only a User who takes one of the kind's steps. To anyone else a queue that
// left it out would say nothing waits (#824). A request with no Session never reaches a handler;
// should one, "mine" keeps nothing rather than everyone's.
func ownFilterOf(ctx context.Context, mine, returned *bool, steps stepPermissions) finance.OwnFilter {
	user, err := currentUser(ctx)
	if err != nil {
		user.ID = uuid.Nil
	}
	own := finance.OwnFilter{Returned: returned != nil && *returned}
	if user.Can(core.Permission(steps.approve)) || user.Can(core.Permission(steps.post)) {
		own.Viewer = user.ID
	}
	if mine != nil && *mine {
		own.CreatedBy = &user.ID
	}
	return own
}

func documentQueueOf(queue *gen.DocumentQueue) *finance.DocumentQueue {
	if queue == nil {
		return nil
	}
	q := finance.DocumentQueue(*queue)
	return &q
}

func toListSummary(s finance.ListSummary) gen.DocumentListSummary {
	var summary gen.DocumentListSummary
	summary.Queues.All, summary.Queues.Open, summary.Queues.Overdue = int(s.All), int(s.Open), int(s.Overdue)
	summary.Queues.Submitted, summary.Queues.NoTaxInvoice = int(s.Submitted), int(s.NoTaxInvoice)
	if s.ApprovalRequired {
		awaiting := int(s.AwaitingApproval)
		summary.Queues.AwaitingApproval = &awaiting
	}
	if s.Unreversed != nil {
		unreversed := int(*s.Unreversed)
		summary.Queues.Unreversed = &unreversed
	}
	summary.Posted.Count, summary.Posted.Total, summary.Posted.Outstanding = int(s.Posted), s.Total, s.Outstanding
	return summary
}

// textOf is a text parameter that was not sent as none.
func textOf(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
