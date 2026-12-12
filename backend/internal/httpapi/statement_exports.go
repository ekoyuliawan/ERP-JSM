package httpapi

import (
	"context"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// statementColumns are a Pos or Akun, then one figure for each period.
func statementColumns(periods ...string) []column {
	columns := []column{{"Pos / Akun", 44}}
	for _, p := range periods {
		columns = append(columns, column{p, 24})
	}
	return columns
}

func (s *Server) ExportProfitAndLoss(ctx context.Context, request gen.ExportProfitAndLossRequestObject) (gen.ExportProfitAndLossResponseObject, error) {
	params := request.Params
	report, err := s.finance.ProfitAndLoss(ctx, finance.ProfitAndLossFilter{
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
		Compare:      params.Compare != nil && *params.Compare,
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
	sheet, err := newReportSheet("Laporan Laba Rugi", header, statementColumns(periods...))
	if err != nil {
		return nil, err
	}
	compared := report.Comparative != nil
	for _, row := range report.Rows {
		var opts excelize.RowOpts
		if row.Kind == finance.ProfitAndLossSubtotal {
			opts.StyleID = sheet.bold
		}
		if err := sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, compared, opts); err != nil {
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
		Compare: params.Compare != nil && *params.Compare,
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
	sheet, err := newReportSheet("Neraca", header, statementColumns(periods...))
	if err != nil {
		return nil, err
	}
	compared := report.ComparativeAsOf != nil
	for _, row := range report.Rows {
		switch row.Kind {
		case finance.BalanceSheetHeading:
			err = sheet.write([]any{row.Label}, excelize.RowOpts{StyleID: sheet.bold})
		case finance.BalanceSheetSubtotal, finance.BalanceSheetTotal:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, compared, excelize.RowOpts{StyleID: sheet.bold})
		default:
			err = sheet.reportLine(row.Label, row.ReportAmounts, row.Accounts, compared, excelize.RowOpts{})
		}
		if err != nil {
			return nil, err
		}
	}
	file, err := sheet.finish("Neraca_" + report.AsOf.Format(time.DateOnly) + ".xlsx")
	if err != nil {
		return nil, err
	}
	return gen.ExportBalanceSheet200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// reportLine writes a row of a financial statement and, one outline level under it so a
// reader can fold them away, its Accounts.
func (s *reportSheet) reportLine(
	label string, a finance.ReportAmounts, accounts []finance.ReportAccount, compared bool, opts excelize.RowOpts,
) error {
	if err := s.statementFigures(label, a, compared, opts); err != nil {
		return err
	}
	for _, acc := range accounts {
		if err := s.statementFigures(acc.Account.Code+" "+acc.Account.Name, acc.ReportAmounts, compared, excelize.RowOpts{OutlineLevel: 1}); err != nil {
			return err
		}
	}
	return nil
}

// statementFigures writes label, its figure, and the comparative one when compared.
func (s *reportSheet) statementFigures(label string, a finance.ReportAmounts, compared bool, opts excelize.RowOpts) error {
	figures := []decimal.Decimal{a.Amount}
	if compared {
		figures = append(figures, a.Comparative)
	}
	cells := []any{label}
	for _, d := range figures {
		cell, err := s.moneyCell(d)
		if err != nil {
			return err
		}
		cells = append(cells, cell)
	}
	return s.write(cells, opts)
}
