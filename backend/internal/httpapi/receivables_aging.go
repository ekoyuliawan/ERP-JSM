package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

func toAgingAmounts(a sales.AgingAmounts) gen.AgingAmounts {
	return gen.AgingAmounts{
		Current: a.Current, Days130: a.Days1To30, Days3160: a.Days31To60, Days6190: a.Days61To90, Over90: a.Over90, Total: a.Total,
	}
}

func (s *Server) GetReceivablesAging(ctx context.Context, request gen.GetReceivablesAgingRequestObject) (gen.GetReceivablesAgingResponseObject, error) {
	report, err := s.sales.ReceivablesAging(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	customers := make([]gen.ReceivablesAgingCustomer, 0, len(report.Customers))
	for _, c := range report.Customers {
		invoices := make([]gen.AgingInvoice, 0, len(c.Invoices))
		for _, i := range c.Invoices {
			invoices = append(invoices, gen.AgingInvoice{
				Kind: gen.InvoiceKind(i.Kind), Id: i.ID, Number: i.Number,
				InvoiceDate: openapi_types.Date{Time: i.InvoiceDate}, DueDate: openapi_types.Date{Time: i.DueDate},
				DaysOverdue: i.DaysOverdue, Outstanding: i.Outstanding, Bucket: gen.AgingBucket(i.Bucket),
			})
		}
		customers = append(customers, gen.ReceivablesAgingCustomer{
			Customer: gen.CustomerRef{Id: c.Customer.ID, Code: c.Customer.Code, Name: c.Customer.Name},
			Invoices: invoices, Buckets: toAgingAmounts(c.Buckets), Credit: c.Credit, Balance: c.Balance,
		})
	}
	return gen.GetReceivablesAging200JSONResponse{
		AsOf: openapi_types.Date{Time: report.AsOf}, Currency: toCurrency(report.Currency), Customers: customers,
		Totals: gen.ReceivablesAgingTotals{Buckets: toAgingAmounts(report.Totals.Buckets), Credit: report.Totals.Credit, Balance: report.Totals.Balance},
	}, nil
}

var receivablesAgingColumns = []column{
	{"Pelanggan / Faktur", 36},
	{"Tanggal Faktur", 14},
	{"Jatuh Tempo", 14},
	{"Hari Lewat", 10},
	{"Belum Jatuh Tempo", 20},
	{"1-30 Hari", 18},
	{"31-60 Hari", 18},
	{"61-90 Hari", 18},
	{"> 90 Hari", 18},
	{"Jumlah", 18},
}

func (s *Server) ExportReceivablesAging(ctx context.Context, request gen.ExportReceivablesAgingRequestObject) (gen.ExportReceivablesAgingResponseObject, error) {
	report, err := s.sales.ReceivablesAging(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Umur Piutang", "Per "+dateLabel(report.AsOf), nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Umur Piutang", header, receivablesAgingColumns, landscape)
	if err != nil {
		return nil, err
	}
	for _, c := range report.Customers {
		if err := sheet.write([]any{c.Customer.Code + " " + c.Customer.Name}, excelize.RowOpts{StyleID: sheet.bold}); err != nil {
			return nil, err
		}
		for _, i := range c.Invoices {
			if err := sheet.agingInvoice(i); err != nil {
				return nil, err
			}
		}
		if err := sheet.agingCredit(c.Credit, 1); err != nil {
			return nil, err
		}
		if err := sheet.agingTotal("Total "+c.Customer.Code, c.Buckets, c.Balance); err != nil {
			return nil, err
		}
	}
	if err := sheet.agingCredit(report.Totals.Credit, 0); err != nil {
		return nil, err
	}
	if err := sheet.agingTotal("Total", report.Totals.Buckets, report.Totals.Balance); err != nil {
		return nil, err
	}
	file, err := sheet.finish(asOfFilename("Umur-Piutang", report.AsOf))
	if err != nil {
		return nil, err
	}
	return gen.ExportReceivablesAging200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// agingInvoice writes an open invoice: its amount stands in the column of its age group and again in Jumlah.
func (s *reportSheet) agingInvoice(i sales.AgingInvoice) error {
	amount, err := s.moneyCell(i.Outstanding)
	if err != nil {
		return err
	}
	cells := []any{i.Number, s.dateCell(i.InvoiceDate), s.dateCell(i.DueDate), i.DaysOverdue, nil, nil, nil, nil, nil, amount}
	cells[agingBucketColumn(i.Bucket)] = amount
	return s.write(cells, excelize.RowOpts{OutlineLevel: 1})
}

// agingBucketColumn is the index of the cell an age group's amount stands in.
func agingBucketColumn(b sales.AgingBucket) int {
	switch b {
	case sales.AgingDays1To30:
		return 5
	case sales.AgingDays31To60:
		return 6
	case sales.AgingDays61To90:
		return 7
	case sales.AgingOver90:
		return 8
	default:
		return 4
	}
}

// agingCredit writes the Kredit Pelanggan row as a deduction in Jumlah, at outline level, folding under
// its Customer's heading when the level is 1; none when there is no credit.
func (s *reportSheet) agingCredit(credit decimal.Decimal, level int) error {
	if credit.IsZero() {
		return nil
	}
	amount, err := s.moneyCell(credit.Neg())
	if err != nil {
		return err
	}
	return s.write([]any{"Kredit Pelanggan", nil, nil, nil, nil, nil, nil, nil, nil, amount}, excelize.RowOpts{OutlineLevel: level})
}

// agingTotal writes a bold total row: the five age groups as they stand, then Jumlah less the credit.
func (s *reportSheet) agingTotal(label string, buckets sales.AgingAmounts, balance decimal.Decimal) error {
	cells := []any{label, nil, nil, nil}
	for _, d := range []decimal.Decimal{buckets.Current, buckets.Days1To30, buckets.Days31To60, buckets.Days61To90, buckets.Over90, balance} {
		cell, err := s.moneyCell(d)
		if err != nil {
			return err
		}
		cells = append(cells, cell)
	}
	return s.write(cells, excelize.RowOpts{StyleID: s.bold})
}
