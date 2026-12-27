package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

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

func (s *Server) ExportReceivablesAging(ctx context.Context, request gen.ExportReceivablesAgingRequestObject) (gen.ExportReceivablesAgingResponseObject, error) {
	report, err := s.sales.ReceivablesAging(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	parties := make([]agingParty, 0, len(report.Customers))
	for _, c := range report.Customers {
		rows := make([]agingRow, 0, len(c.Invoices))
		for _, i := range c.Invoices {
			rows = append(rows, agingRow{
				label: i.Number, date: i.InvoiceDate, due: i.DueDate, daysOverdue: i.DaysOverdue, bucket: i.Bucket, outstanding: i.Outstanding,
			})
		}
		parties = append(parties, agingParty{
			heading: c.Customer.Code + " " + c.Customer.Name, totalLabel: "Total " + c.Customer.Code,
			rows: rows, credit: c.Credit, buckets: c.Buckets, balance: c.Balance,
		})
	}
	file, err := s.exportAging(ctx, agingExport{
		title: "Umur Piutang", filename: "Umur-Piutang", partyColumn: "Pelanggan / Faktur", dateColumn: "Tanggal Faktur",
		asOf: report.AsOf, parties: parties,
		totals: agingParty{totalLabel: "Total", credit: report.Totals.Credit, buckets: report.Totals.Buckets, balance: report.Totals.Balance},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportReceivablesAging200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}
