package httpapi

import (
	"context"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func (s *Server) ExportProfitAndLoss(ctx context.Context, request gen.ExportProfitAndLossRequestObject) (gen.ExportProfitAndLossResponseObject, error) {
	params := request.Params
	report, err := s.finance.ProfitAndLoss(ctx, finance.ProfitAndLossFilter{
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
		Compare:      requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Laporan Laba Rugi", rangeLabel(report.Range), report.CostCenter)
	if err != nil {
		return nil, err
	}
	periods := []string{rangeLabel(report.Range)}
	if report.Comparative != nil {
		periods = append(periods, rangeLabel(*report.Comparative))
	}
	sheet, err := newStatementSheet("Laporan Laba Rugi", header, periods)
	if err != nil {
		return nil, err
	}
	for _, row := range report.Rows {
		var opts excelize.RowOpts
		if row.Kind == finance.ProfitAndLossSubtotal {
			opts.StyleID = sheet.bold
		}
		if err := sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, opts); err != nil {
			return nil, err
		}
	}
	file, err := sheet.finish(rangeFilename("Laporan-Laba-Rugi", report.Range))
	if err != nil {
		return nil, err
	}
	return gen.ExportProfitAndLoss200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

func (s *Server) ExportBalanceSheet(ctx context.Context, request gen.ExportBalanceSheetRequestObject) (gen.ExportBalanceSheetResponseObject, error) {
	params := request.Params
	report, err := s.finance.BalanceSheet(ctx, finance.BalanceSheetFilter{
		AsOf:    params.AsOf.Time,
		Compare: requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Neraca", "Per "+dateLabel(report.AsOf), nil)
	if err != nil {
		return nil, err
	}
	periods := []string{dateLabel(report.AsOf)}
	if report.ComparativeAsOf != nil {
		periods = append(periods, dateLabel(*report.ComparativeAsOf))
	}
	sheet, err := newStatementSheet("Neraca", header, periods)
	if err != nil {
		return nil, err
	}
	for _, row := range report.Rows {
		switch row.Kind {
		case finance.BalanceSheetHeading:
			err = sheet.write([]any{row.Label}, excelize.RowOpts{StyleID: sheet.bold})
		case finance.BalanceSheetSubtotal, finance.BalanceSheetTotal:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, excelize.RowOpts{StyleID: sheet.bold})
		default:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, excelize.RowOpts{})
		}
		if err != nil {
			return nil, err
		}
	}
	file, err := sheet.finish(asOfFilename("Neraca", report.AsOf))
	if err != nil {
		return nil, err
	}
	return gen.ExportBalanceSheet200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

func (s *Server) ExportCashFlow(ctx context.Context, request gen.ExportCashFlowRequestObject) (gen.ExportCashFlowResponseObject, error) {
	params := request.Params
	report, err := s.finance.CashFlow(ctx, finance.CashFlowFilter{
		Range:   finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		Compare: requested(params.Compare),
	})
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Laporan Arus Kas", rangeLabel(report.Range), nil)
	if err != nil {
		return nil, err
	}
	periods := []string{rangeLabel(report.Range)}
	if report.Comparative != nil {
		periods = append(periods, rangeLabel(*report.Comparative))
	}
	sheet, err := newStatementSheet("Laporan Arus Kas", header, periods)
	if err != nil {
		return nil, err
	}
	for _, row := range report.Rows {
		switch row.Kind {
		case finance.CashFlowHeading:
			err = sheet.write([]any{row.Label}, excelize.RowOpts{StyleID: sheet.bold})
		case finance.CashFlowSubtotal, finance.CashFlowTotal:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, excelize.RowOpts{StyleID: sheet.bold})
		default:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, excelize.RowOpts{})
		}
		if err != nil {
			return nil, err
		}
	}
	file, err := sheet.finish(rangeFilename("Laporan-Arus-Kas", report.Range))
	if err != nil {
		return nil, err
	}
	return gen.ExportCashFlow200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// statementSheet is a financial statement's table: a Pos or Akun, then one figure for each
// period, the second being the comparative one when there is one.
type statementSheet struct {
	*reportSheet
	periods int
}

func newStatementSheet(sheetName string, header reportHeader, periods []string) (*statementSheet, error) {
	columns := []column{{"Pos / Akun", 44}}
	for _, p := range periods {
		columns = append(columns, column{p, 24})
	}
	sheet, err := newReportSheet(sheetName, header, columns, portrait)
	if err != nil {
		return nil, err
	}
	return &statementSheet{reportSheet: sheet, periods: len(periods)}, nil
}

// reportLine writes a row of the statement and, one outline level under it so a reader can
// fold them away, its Accounts.
func (s *statementSheet) reportLine(label string, a finance.ReportAmounts, accounts []finance.ReportAccount, opts excelize.RowOpts) error {
	if err := s.figures(label, a, opts); err != nil {
		return err
	}
	for _, acc := range accounts {
		if err := s.figures(acc.Account.Code+" "+acc.Account.Name, acc.ReportAmounts, excelize.RowOpts{OutlineLevel: 1}); err != nil {
			return err
		}
	}
	return nil
}

func (s *statementSheet) figures(label string, a finance.ReportAmounts, opts excelize.RowOpts) error {
	cells := []any{label}
	for _, d := range []decimal.Decimal{a.Amount, a.Comparative}[:s.periods] {
		cell, err := s.moneyCell(d)
		if err != nil {
			return err
		}
		cells = append(cells, cell)
	}
	return s.write(cells, opts)
}
