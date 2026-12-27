package httpapi

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

func (s *Server) GetPayablesAging(ctx context.Context, request gen.GetPayablesAgingRequestObject) (gen.GetPayablesAgingResponseObject, error) {
	report, err := s.procurement.PayablesAging(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	vendors := make([]gen.PayablesAgingVendor, 0, len(report.Vendors))
	for _, v := range report.Vendors {
		bills := make([]gen.AgingBill, 0, len(v.Bills))
		for _, b := range v.Bills {
			bills = append(bills, gen.AgingBill{
				Kind: gen.BillKind(b.Kind), Id: b.ID, Number: b.Number, VendorBillNumber: b.VendorBillNumber,
				BillDate: openapi_types.Date{Time: b.BillDate}, DueDate: openapi_types.Date{Time: b.DueDate},
				DaysOverdue: b.DaysOverdue, Outstanding: b.Outstanding, Bucket: gen.AgingBucket(b.Bucket),
			})
		}
		vendors = append(vendors, gen.PayablesAgingVendor{
			Vendor: gen.VendorRef{Id: v.Vendor.ID, Code: v.Vendor.Code, Name: v.Vendor.Name},
			Bills:  bills, Buckets: toAgingAmounts(v.Buckets),
		})
	}
	return gen.GetPayablesAging200JSONResponse{
		AsOf: openapi_types.Date{Time: report.AsOf}, Currency: toCurrency(report.Currency), Vendors: vendors,
		Totals: toAgingAmounts(report.Totals),
	}, nil
}

// agingBillLabel names a bill as Pembayaran Vendor does: a Tagihan Vendor or Uang Muka Vendor by its
// number, then the Vendor's; an old bill by the Vendor's number, then its Saldo Awal Utang's.
func agingBillLabel(b procurement.AgingBill) string {
	if b.Kind == procurement.BillKindOpening {
		return b.VendorBillNumber + " (" + b.Number + ")"
	}
	return b.Number + " (" + b.VendorBillNumber + ")"
}

func (s *Server) ExportPayablesAging(ctx context.Context, request gen.ExportPayablesAgingRequestObject) (gen.ExportPayablesAgingResponseObject, error) {
	report, err := s.procurement.PayablesAging(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	parties := make([]agingParty, 0, len(report.Vendors))
	for _, v := range report.Vendors {
		rows := make([]agingRow, 0, len(v.Bills))
		for _, b := range v.Bills {
			rows = append(rows, agingRow{
				label: agingBillLabel(b), date: b.BillDate, due: b.DueDate, daysOverdue: b.DaysOverdue, bucket: b.Bucket, outstanding: b.Outstanding,
			})
		}
		parties = append(parties, agingParty{
			heading: v.Vendor.Code + " " + v.Vendor.Name, totalLabel: "Total " + v.Vendor.Code,
			rows: rows, buckets: v.Buckets, balance: v.Buckets.Total,
		})
	}
	file, err := s.exportAging(ctx, agingExport{
		title: "Umur Utang", filename: "Umur-Utang", partyColumn: "Vendor / Tagihan", dateColumn: "Tanggal Tagihan",
		asOf: report.AsOf, parties: parties,
		totals: agingParty{totalLabel: "Total", buckets: report.Totals, balance: report.Totals.Total},
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportPayablesAging200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}
