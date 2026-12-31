package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) GetGeneralLedgerOptions(ctx context.Context, _ gen.GetGeneralLedgerOptionsRequestObject) (gen.GetGeneralLedgerOptionsResponseObject, error) {
	options, err := s.finance.GeneralLedgerOptions(ctx)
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
	return gen.GetGeneralLedgerOptions200JSONResponse{Accounts: accounts, CostCenters: costCenters}, nil
}

func (s *Server) GetGeneralLedger(ctx context.Context, request gen.GetGeneralLedgerRequestObject) (gen.GetGeneralLedgerResponseObject, error) {
	params := request.Params
	window, err := pageOf(params.Page, params.PageSize)
	if err != nil {
		return nil, err
	}
	ledger, err := s.finance.GeneralLedger(ctx, finance.GeneralLedgerFilter{
		AccountID:    params.AccountId,
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.GeneralLedgerLine, 0, len(ledger.Items))
	for _, l := range ledger.Items {
		line := gen.GeneralLedgerLine{
			EntryDate:    openapi_types.Date{Time: l.EntryDate},
			SourceType:   string(l.SourceType),
			SourceId:     l.SourceID,
			SourceNumber: l.SourceNumber,
			EntryKind:    gen.GeneralLedgerLineEntryKind(l.Kind),
			Description:  l.Description,
			Memo:         optionalString(l.Memo),
			Side:         gen.JournalSide(l.Side),
			Amount:       l.Amount,
			Balance:      toBalance(l.Balance),
		}
		if l.CostCenter != nil {
			ref := toCostCenterRef(*l.CostCenter)
			line.CostCenter = &ref
		}
		items = append(items, line)
	}
	response := gen.GetGeneralLedger200JSONResponse{
		Account:        toAccountRef(ledger.Account),
		Currency:       toCurrency(ledger.Currency),
		DateFrom:       openapi_types.Date{Time: ledger.Range.From},
		DateTo:         openapi_types.Date{Time: ledger.Range.To},
		OpeningBalance: toBalance(ledger.Opening),
		ClosingBalance: toBalance(ledger.Closing),
		TotalDebit:     ledger.TotalDebit,
		TotalCredit:    ledger.TotalCredit,
		Items:          items,
		Total:          int(ledger.Total),
	}
	if ledger.CostCenter != nil {
		ref := toCostCenterRef(*ledger.CostCenter)
		response.CostCenter = &ref
	}
	return response, nil
}

func (s *Server) GetTrialBalance(ctx context.Context, request gen.GetTrialBalanceRequestObject) (gen.GetTrialBalanceResponseObject, error) {
	report, err := s.finance.TrialBalance(ctx, finance.ReportRange{From: request.Params.DateFrom.Time, To: request.Params.DateTo.Time})
	if err != nil {
		return nil, err
	}
	rows := make([]gen.TrialBalanceRow, 0, len(report.Rows))
	for _, r := range report.Rows {
		rows = append(rows, gen.TrialBalanceRow{
			Account:       toAccountRef(r.Account),
			OpeningDebit:  r.OpeningDebit,
			OpeningCredit: r.OpeningCredit,
			Debit:         r.Debit,
			Credit:        r.Credit,
			ClosingDebit:  r.ClosingDebit,
			ClosingCredit: r.ClosingCredit,
		})
	}
	totals := report.Totals
	return gen.GetTrialBalance200JSONResponse{
		Currency: toCurrency(report.Currency),
		DateFrom: openapi_types.Date{Time: report.Range.From},
		DateTo:   openapi_types.Date{Time: report.Range.To},
		Rows:     rows,
		Totals: gen.TrialBalanceAmounts{
			OpeningDebit: totals.OpeningDebit, OpeningCredit: totals.OpeningCredit,
			Debit: totals.Debit, Credit: totals.Credit,
			ClosingDebit: totals.ClosingDebit, ClosingCredit: totals.ClosingCredit,
		},
	}, nil
}

func toBalance(b finance.Balance) gen.Balance {
	balance := gen.Balance{Amount: b.Amount}
	if b.Side != "" {
		side := gen.JournalSide(b.Side)
		balance.Side = &side
	}
	return balance
}

func (s *Server) GetProfitAndLoss(ctx context.Context, request gen.GetProfitAndLossRequestObject) (gen.GetProfitAndLossResponseObject, error) {
	params := request.Params
	report, err := s.finance.ProfitAndLoss(ctx, finance.ProfitAndLossFilter{
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
		Compare:      requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	// The comparative figure is reported only when there is a comparative range.
	comparative := func(a finance.ReportAmounts) *decimal.Decimal {
		if report.Comparative == nil {
			return nil
		}
		return &a.Comparative
	}
	rows := make([]gen.ProfitAndLossRow, 0, len(report.Rows))
	for _, r := range report.Rows {
		rows = append(rows, gen.ProfitAndLossRow{
			Kind: gen.ProfitAndLossRowKind(r.Kind), Code: r.Code, Label: r.Label,
			Amount: r.Amount, ComparativeAmount: comparative(r.ReportAmounts), Accounts: toReportAccounts(r.Accounts, comparative),
		})
	}
	response := gen.GetProfitAndLoss200JSONResponse{
		Currency:    toCurrency(report.Currency),
		DateFrom:    openapi_types.Date{Time: report.Range.From},
		DateTo:      openapi_types.Date{Time: report.Range.To},
		HasUnmapped: report.HasUnmapped,
		Rows:        rows,
	}
	if report.Comparative != nil {
		response.Comparative = &gen.ReportRange{
			DateFrom: openapi_types.Date{Time: report.Comparative.From},
			DateTo:   openapi_types.Date{Time: report.Comparative.To},
		}
	}
	if report.CostCenter != nil {
		ref := toCostCenterRef(*report.CostCenter)
		response.CostCenter = &ref
	}
	return response, nil
}

func toReportAccounts(accounts []finance.ReportAccount, comparative func(finance.ReportAmounts) *decimal.Decimal) []gen.ReportAccount {
	out := make([]gen.ReportAccount, 0, len(accounts))
	for _, a := range accounts {
		out = append(out, gen.ReportAccount{
			Account: toAccountRef(a.Account), Amount: a.Amount, ComparativeAmount: comparative(a.ReportAmounts),
		})
	}
	return out
}

func (s *Server) GetBalanceSheet(ctx context.Context, request gen.GetBalanceSheetRequestObject) (gen.GetBalanceSheetResponseObject, error) {
	params := request.Params
	report, err := s.finance.BalanceSheet(ctx, finance.BalanceSheetFilter{
		AsOf:    params.AsOf.Time,
		Compare: requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	// The comparative figure is reported only when there is a Fiscal Year to compare with.
	comparative := func(a finance.ReportAmounts) *decimal.Decimal {
		if report.ComparativeAsOf == nil {
			return nil
		}
		return &a.Comparative
	}
	rows := make([]gen.BalanceSheetRow, 0, len(report.Rows))
	for _, r := range report.Rows {
		row := gen.BalanceSheetRow{
			Kind: gen.BalanceSheetRowKind(r.Kind), Code: r.Code, Label: r.Label,
			Accounts: toReportAccounts(r.Accounts, comparative),
		}
		// A heading carries no figures.
		if r.Kind != finance.BalanceSheetHeading {
			row.Amount, row.ComparativeAmount = &r.Amount, comparative(r.ReportAmounts)
		}
		rows = append(rows, row)
	}
	response := gen.GetBalanceSheet200JSONResponse{
		Currency:        toCurrency(report.Currency),
		AsOf:            openapi_types.Date{Time: report.AsOf},
		FiscalYearStart: openapi_types.Date{Time: report.FiscalYearStart},
		HasUnmapped:     report.HasUnmapped,
		Rows:            rows,
	}
	if report.ComparativeAsOf != nil {
		response.ComparativeAsOf = &openapi_types.Date{Time: *report.ComparativeAsOf}
	}
	return response, nil
}

func (s *Server) GetCashFlow(ctx context.Context, request gen.GetCashFlowRequestObject) (gen.GetCashFlowResponseObject, error) {
	params := request.Params
	report, err := s.finance.CashFlow(ctx, finance.CashFlowFilter{
		Range:   finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		Compare: requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	// The comparative figure is reported only when there is a comparative range.
	comparative := func(a finance.ReportAmounts) *decimal.Decimal {
		if report.Comparative == nil {
			return nil
		}
		return &a.Comparative
	}
	rows := make([]gen.CashFlowRow, 0, len(report.Rows))
	for _, r := range report.Rows {
		row := gen.CashFlowRow{
			Kind: gen.CashFlowRowKind(r.Kind), Code: r.Code, Label: r.Label,
			Accounts: toReportAccounts(r.Accounts, comparative),
		}
		// A heading carries no figures.
		if r.Kind != finance.CashFlowHeading {
			row.Amount, row.ComparativeAmount = &r.Amount, comparative(r.ReportAmounts)
		}
		rows = append(rows, row)
	}
	response := gen.GetCashFlow200JSONResponse{
		Currency:    toCurrency(report.Currency),
		DateFrom:    openapi_types.Date{Time: report.Range.From},
		DateTo:      openapi_types.Date{Time: report.Range.To},
		HasUnmapped: report.HasUnmapped,
		Rows:        rows,
	}
	if report.Comparative != nil {
		response.Comparative = &gen.ReportRange{
			DateFrom: openapi_types.Date{Time: report.Comparative.From},
			DateTo:   openapi_types.Date{Time: report.Comparative.To},
		}
	}
	return response, nil
}

// requested reads an optional boolean query parameter, false when absent.
func requested(flag *bool) bool {
	return flag != nil && *flag
}
