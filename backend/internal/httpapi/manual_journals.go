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
	filter := finance.ManualJournalFilter{DateFrom: dateOf(params.DateFrom), DateTo: dateOf(params.DateTo)}
	if params.Status != nil {
		status := finance.ManualJournalStatus(*params.Status)
		filter.Status = &status
	}
	page, err := s.finance.ManualJournals(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.ManualJournalSummary, 0, len(page.Items))
	for _, j := range page.Items {
		items = append(items, gen.ManualJournalSummary{
			Id:                j.ID,
			DraftCode:         j.DraftCode,
			Number:            j.Number,
			JournalDate:       openapi_types.Date{Time: j.JournalDate},
			Description:       j.Description,
			ExternalReference: optionalString(j.ExternalReference),
			Status:            gen.ManualJournalStatus(j.Status),
			Currency:          toCurrency(j.Currency),
			TotalDebit:        j.TotalDebit,
			TotalCredit:       j.TotalCredit,
		})
	}
	return gen.ListManualJournals200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) GetManualJournalFormOptions(ctx context.Context, _ gen.GetManualJournalFormOptionsRequestObject) (gen.GetManualJournalFormOptionsResponseObject, error) {
	options, err := s.finance.ManualJournalFormOptions(ctx)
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
	journal, err := s.finance.ManualJournal(ctx, request.ManualJournalId)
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
	created, err := s.finance.CreateManualJournal(ctx, user.ID, draftOf(body.JournalDate, body.Description, body.ExternalReference, body.Lines))
	if err != nil {
		return nil, err
	}
	return gen.CreateManualJournal201JSONResponse(toManualJournal(created)), nil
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
	draft := draftOf(body.JournalDate, body.Description, body.ExternalReference, body.Lines)
	updated, err := s.finance.UpdateManualJournal(ctx, user.ID, request.ManualJournalId, draft, body.Version)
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
	if err := s.finance.DeleteManualJournal(ctx, user.ID, request.ManualJournalId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteManualJournal204Response{}, nil
}

func (s *Server) SubmitManualJournal(ctx context.Context, request gen.SubmitManualJournalRequestObject) (gen.SubmitManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	submitted, err := s.finance.SubmitManualJournal(ctx, user.ID, request.ManualJournalId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.SubmitManualJournal200JSONResponse(toManualJournal(submitted)), nil
}

func (s *Server) PostManualJournal(ctx context.Context, request gen.PostManualJournalRequestObject) (gen.PostManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	posted, err := s.finance.PostManualJournal(ctx, user.ID, request.ManualJournalId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.PostManualJournal200JSONResponse(toManualJournal(posted)), nil
}

func (s *Server) VoidManualJournal(ctx context.Context, request gen.VoidManualJournalRequestObject) (gen.VoidManualJournalResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	voided, err := s.finance.VoidManualJournal(ctx, user.ID, request.ManualJournalId, request.Body.Version, finance.ManualJournalVoid{
		Date: request.Body.VoidDate.Time, Reason: request.Body.Reason,
	})
	if err != nil {
		return nil, err
	}
	return gen.VoidManualJournal200JSONResponse(toManualJournal(voided)), nil
}

func (s *Server) ReturnManualJournalToDraft(ctx context.Context, request gen.ReturnManualJournalToDraftRequestObject) (gen.ReturnManualJournalToDraftResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	returned, err := s.finance.ReturnManualJournalToDraft(ctx, user.ID, request.ManualJournalId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.ReturnManualJournalToDraft200JSONResponse(toManualJournal(returned)), nil
}

func draftOf(date openapi_types.Date, description string, reference *string, lines []gen.ManualJournalLineInput) finance.ManualJournalDraft {
	draft := finance.ManualJournalDraft{
		JournalDate:       date.Time,
		Description:       description,
		ExternalReference: textOrEmpty(reference),
		Lines:             make([]finance.ManualJournalDraftLine, 0, len(lines)),
	}
	for _, l := range lines {
		draft.Lines = append(draft.Lines, finance.ManualJournalDraftLine{
			AccountID:    l.AccountId,
			Side:         finance.JournalSide(l.Side),
			Amount:       l.Amount,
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
			Account: toAccountRef(l.Account),
			Side:    gen.JournalSide(l.Side),
			Amount:  l.Amount,
			Memo:    optionalString(l.Memo),
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		lines = append(lines, line)
	}
	journal := gen.ManualJournal{
		Id:                j.ID,
		DraftCode:         j.DraftCode,
		Number:            j.Number,
		JournalDate:       openapi_types.Date{Time: j.JournalDate},
		Description:       j.Description,
		ExternalReference: optionalString(j.ExternalReference),
		Status:            gen.ManualJournalStatus(j.Status),
		Currency:          toCurrency(j.Currency),
		ExchangeRate:      j.ExchangeRate,
		Lines:             lines,
		TotalDebit:        j.TotalDebit,
		TotalCredit:       j.TotalCredit,
		Version:           int(j.Version),
		CreatedAt:         j.CreatedAt,
		CreatedBy:         *toUserRef(j.CreatedBy),
		UpdatedAt:         j.UpdatedAt,
		UpdatedBy:         *toUserRef(j.UpdatedBy),
		SubmittedAt:       j.SubmittedAt,
		PostedAt:          j.PostedAt,
		VoidedAt:          j.VoidedAt,
		VoidReason:        optionalString(j.VoidReason),
	}
	if j.SubmittedBy != nil {
		journal.SubmittedBy = toUserRef(*j.SubmittedBy)
	}
	if j.PostedBy != nil {
		journal.PostedBy = toUserRef(*j.PostedBy)
	}
	if j.VoidedBy != nil {
		journal.VoidedBy = toUserRef(*j.VoidedBy)
	}
	if j.VoidDate != nil {
		journal.VoidDate = &openapi_types.Date{Time: *j.VoidDate}
	}
	if j.JournalEntry != nil {
		entry := toJournalEntry(*j.JournalEntry)
		journal.JournalEntry = &entry
	}
	if j.ReversalEntry != nil {
		reversal := toJournalEntry(*j.ReversalEntry)
		journal.ReversalJournalEntry = &reversal
	}
	return journal
}

func toJournalEntry(e finance.JournalEntry) gen.JournalEntry {
	lines := make([]gen.JournalEntryLine, 0, len(e.Lines))
	for _, l := range e.Lines {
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
		lines = append(lines, line)
	}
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
