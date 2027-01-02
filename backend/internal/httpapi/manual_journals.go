package httpapi

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ListManualJournals(ctx context.Context, request gen.ListManualJournalsRequestObject) (gen.ListManualJournalsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	filter := manualJournalFilter(ctx, params)
	page, err := s.finance.ManualJournals().List(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.ManualJournalSummary, 0, len(page.Items))
	for _, j := range page.Items {
		items = append(items, gen.ManualJournalSummary{
			Returned:          j.Returned,
			Provisional:       j.Provisional,
			Id:                j.ID,
			DraftCode:         j.DraftCode,
			Number:            j.Number,
			JournalDate:       openapi_types.Date{Time: j.JournalDate},
			Description:       j.Description,
			ExternalReference: optionalString(j.ExternalReference),
			Status:            gen.DocumentStatus(j.Status),
			ApprovalState:     approvalStateOf(j.ApprovalState),
			Currency:          toCurrency(j.Currency),
			TotalDebit:        j.TotalDebit,
			TotalCredit:       j.TotalCredit,
		})
	}
	return gen.ListManualJournals200JSONResponse{Items: items, Total: int(page.Total), Summary: toListSummary(page.Summary)}, nil
}

func (s *Server) GetManualJournalFormOptions(ctx context.Context, _ gen.GetManualJournalFormOptionsRequestObject) (gen.GetManualJournalFormOptionsResponseObject, error) {
	options, err := s.finance.ManualJournals().FormOptions(ctx)
	if err != nil {
		return nil, err
	}
	accounts := make([]gen.AccountRef, 0, len(options.Accounts))
	for _, a := range options.Accounts {
		accounts = append(accounts, toAccountRef(a))
	}
	costCenters := make([]gen.CostCenterRef, 0, len(options.CostCenters))
	for _, c := range options.CostCenters {
		costCenters = append(costCenters, toCostCenterRef(c))
	}
	return gen.GetManualJournalFormOptions200JSONResponse{
		Currency:    toCurrency(options.Currency),
		Accounts:    accounts,
		CostCenters: costCenters,
	}, nil
}

func (s *Server) GetManualJournal(ctx context.Context, request gen.GetManualJournalRequestObject) (gen.GetManualJournalResponseObject, error) {
	journal, err := s.finance.ManualJournals().Get(ctx, request.ManualJournalId)
	if err != nil {
		return nil, err
	}
	return gen.GetManualJournal200JSONResponse(toManualJournal(journal)), nil
}

func (s *Server) CreateManualJournal(ctx context.Context, request gen.CreateManualJournalRequestObject) (gen.CreateManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	created, err := s.finance.ManualJournals().Create(ctx, user.ID, draftOf(body.JournalDate, body.Description, body.ExternalReference, body.ReverseNextMonth, body.Lines))
	if err != nil {
		return nil, err
	}
	return gen.CreateManualJournal201JSONResponse(toManualJournal(created)), nil
}

func (s *Server) CreateAccrualReversal(ctx context.Context, request gen.CreateAccrualReversalRequestObject) (gen.CreateAccrualReversalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.finance.ManualJournals().CreateAccrualReversal(ctx, user.ID, request.ManualJournalId, request.Body.JournalDate.Time)
	if err != nil {
		return nil, err
	}
	return gen.CreateAccrualReversal201JSONResponse(toManualJournal(created)), nil
}

func (s *Server) RemoveManualJournalReversalMark(ctx context.Context, request gen.RemoveManualJournalReversalMarkRequestObject) (gen.RemoveManualJournalReversalMarkResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	journal, err := s.finance.ManualJournals().RemoveReversalMark(ctx, user.ID, request.ManualJournalId)
	if err != nil {
		return nil, err
	}
	return gen.RemoveManualJournalReversalMark200JSONResponse(toManualJournal(journal)), nil
}

func (s *Server) UpdateManualJournal(ctx context.Context, request gen.UpdateManualJournalRequestObject) (gen.UpdateManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	body := request.Body
	draft := draftOf(body.JournalDate, body.Description, body.ExternalReference, body.ReverseNextMonth, body.Lines)
	updated, err := s.finance.ManualJournals().Update(ctx, user.ID, request.ManualJournalId, draft, body.Version)
	if err != nil {
		return nil, err
	}
	return gen.UpdateManualJournal200JSONResponse(toManualJournal(updated)), nil
}

func (s *Server) DeleteManualJournal(ctx context.Context, request gen.DeleteManualJournalRequestObject) (gen.DeleteManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.finance.ManualJournals().Delete(ctx, user.ID, request.ManualJournalId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteManualJournal204Response{}, nil
}

func (s *Server) SubmitManualJournal(ctx context.Context, request gen.SubmitManualJournalRequestObject) (gen.SubmitManualJournalResponseObject, error) {
	return transition(ctx, request.ManualJournalId, request.Body, s.finance.ManualJournals().Submit, func(j finance.ManualJournal) gen.SubmitManualJournalResponseObject {
		return gen.SubmitManualJournal200JSONResponse(toManualJournal(j))
	})
}

func (s *Server) PostManualJournal(ctx context.Context, request gen.PostManualJournalRequestObject) (gen.PostManualJournalResponseObject, error) {
	return transition(ctx, request.ManualJournalId, request.Body, s.finance.ManualJournals().Post, func(j finance.ManualJournal) gen.PostManualJournalResponseObject {
		return gen.PostManualJournal200JSONResponse(toManualJournal(j))
	})
}

func (s *Server) VoidManualJournal(ctx context.Context, request gen.VoidManualJournalRequestObject) (gen.VoidManualJournalResponseObject, error) {
	return voidDocument(ctx, request.ManualJournalId, (*gen.DocumentVoidRequest)(request.Body), s.finance.ManualJournals().Void, func(j finance.ManualJournal) gen.VoidManualJournalResponseObject {
		return gen.VoidManualJournal200JSONResponse(toManualJournal(j))
	})
}

func (s *Server) ApproveManualJournal(ctx context.Context, request gen.ApproveManualJournalRequestObject) (gen.ApproveManualJournalResponseObject, error) {
	return transition(ctx, request.ManualJournalId, request.Body, s.finance.ManualJournals().Approve, func(j finance.ManualJournal) gen.ApproveManualJournalResponseObject {
		return gen.ApproveManualJournal200JSONResponse(toManualJournal(j))
	})
}

func (s *Server) ReturnManualJournalToDraft(ctx context.Context, request gen.ReturnManualJournalToDraftRequestObject) (gen.ReturnManualJournalToDraftResponseObject, error) {
	return returnToDraft(ctx, request.ManualJournalId, request.Body, s.finance.ManualJournals().ReturnToDraft, func(j finance.ManualJournal) gen.ReturnManualJournalToDraftResponseObject {
		return gen.ReturnManualJournalToDraft200JSONResponse(toManualJournal(j))
	})
}

func draftOf(date openapi_types.Date, description string, reference *string, reverseNextMonth *bool, lines []gen.ManualJournalLineInput) finance.ManualJournalDraft {
	draft := finance.ManualJournalDraft{
		JournalDate:       date.Time,
		Description:       description,
		ExternalReference: textOrEmpty(reference),
		ReverseNextMonth:  reverseNextMonth != nil && *reverseNextMonth,
		Lines:             make([]finance.ManualJournalDraftLine, 0, len(lines)),
	}
	for _, l := range lines {
		draft.Lines = append(draft.Lines, finance.ManualJournalDraftLine{
			AccountID:    idOrZero(l.AccountId),
			Side:         finance.JournalSide(l.Side),
			Amount:       nullDecimalOf(l.Amount),
			CostCenterID: l.CostCenterId,
			Memo:         textOrEmpty(l.Memo),
		})
	}
	return draft
}

func toManualJournal(j finance.ManualJournal) gen.ManualJournal {
	lines := make([]gen.ManualJournalLine, 0, len(j.Lines))
	for _, l := range j.Lines {
		line := gen.ManualJournalLine{
			Incomplete:  l.Incomplete,
			Account:     optionalAccountRef(l.Account),
			AccountType: optionalAccountType(l.AccountType),
			Side:        gen.JournalSide(l.Side),
			Amount:      optionalDecimal(l.Amount),
			Memo:        optionalString(l.Memo),
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	var removedAt *time.Time
	var removedBy *gen.UserRef
	if removal := j.ReversalMarkRemoved; removal != nil {
		removedAt = &removal.At
		removedBy = toUserRef(removal.By)
	}
	return gen.ManualJournal{
		ReversalMarkRemovedAt: removedAt,
		ReversalMarkRemovedBy: removedBy,
		Id:                    j.ID,
		DraftCode:             j.DraftCode,
		Number:                j.Number,
		JournalDate:           openapi_types.Date{Time: j.JournalDate},
		Description:           j.Description,
		ExternalReference:     optionalString(j.ExternalReference),
		ReverseNextMonth:      j.ReverseNextMonth,
		Status:                gen.DocumentStatus(j.Status),
		ApprovalState:         approvalStateOf(j.ApprovalState),
		Currency:              toCurrency(j.Currency),
		ExchangeRate:          j.ExchangeRate,
		Lines:                 lines,
		TotalDebit:            j.TotalDebit,
		TotalCredit:           j.TotalCredit,
		Version:               int(j.Version),
		Trail:                 toDocumentTrail(j.Trail),
		Provisional:           j.Provisional,
		Reverses:              optionalJournalLink(j.Reverses),
		Reversals:             journalLinks(j.Reversals),
	}
}

func toJournalLink(l finance.ManualJournalLink) gen.ManualJournalLink {
	return gen.ManualJournalLink{
		Id: l.ID, DraftCode: l.DraftCode, Number: l.Number,
		JournalDate: openapi_types.Date{Time: l.JournalDate}, Status: gen.DocumentStatus(l.Status),
	}
}

func optionalJournalLink(l *finance.ManualJournalLink) *gen.ManualJournalLink {
	if l == nil {
		return nil
	}
	link := toJournalLink(*l)
	return &link
}

// journalLinks is nil when there are none, so the field is left out.
func journalLinks(links []finance.ManualJournalLink) *[]gen.ManualJournalLink {
	if len(links) == 0 {
		return nil
	}
	mapped := mapSlice(links, toJournalLink)
	return &mapped
}

func toJournalEntryLine(l finance.JournalEntryLine) gen.JournalEntryLine {
	line := gen.JournalEntryLine{
		Account:      toAccountRef(l.Account),
		Side:         gen.JournalSide(l.Side),
		CurrencyCode: l.CurrencyCode,
		ExchangeRate: l.ExchangeRate,
		AmountTx:     l.AmountTx,
		AmountBase:   l.AmountBase,
		Memo:         optionalString(l.Memo),
	}
	if l.CostCenter != nil {
		ref := toCostCenterRef(*l.CostCenter)
		line.CostCenter = &ref
	}
	return line
}

func toJournalEntry(e finance.JournalEntry) gen.JournalEntry {
	lines := mapSlice(e.Lines, toJournalEntryLine)
	return gen.JournalEntry{
		Id:                     e.ID,
		EntryDate:              openapi_types.Date{Time: e.EntryDate},
		EntryKind:              gen.JournalEntryEntryKind(e.Kind),
		SourceType:             string(e.SourceType),
		SourceNumber:           e.SourceNumber,
		Description:            e.Description,
		ReversesJournalEntryId: e.ReversesJournalEntryID,
		Lines:                  lines,
	}
}

func toCurrency(c finance.Currency) gen.Currency {
	return gen.Currency{Code: c.Code, MinorUnit: c.MinorUnit}
}

func toAccountRef(a finance.AccountRef) gen.AccountRef {
	return gen.AccountRef{Id: a.ID, Code: a.Code, Name: a.Name}
}

func toCostCenterRef(c core.CostCenterRef) gen.CostCenterRef {
	return gen.CostCenterRef{Id: c.ID, Code: c.Code, Name: c.Name}
}

func dateOf(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

func optionalString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func textOrEmpty(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// manualJournalFilter is what the list and its export keep.
func manualJournalFilter(ctx context.Context, p gen.ListManualJournalsParams) finance.ManualJournalFilter {
	return finance.ManualJournalFilter{
		Own:    ownFilterOf(ctx, p.Mine, p.Returned, manualJournalSteps),
		Status: documentStatusOf(p.Status), DateFrom: dateOf(p.DateFrom), DateTo: dateOf(p.DateTo),
		Search: textOf(p.Search), Queue: documentQueueOf(p.Queue), Sort: textOf(p.Sort),
	}
}
