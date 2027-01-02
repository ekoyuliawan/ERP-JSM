package httpapi

import (
	"context"
	"slices"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
)

// withholdingKinds are the documents whose PPh 23 user may see and record: a Uang Muka Vendor asks
// for its own read Permission on top of the one of the operation.
func withholdingKinds(user core.User) []procurement.BillKind {
	kinds := []procurement.BillKind{procurement.BillKindAPBill}
	if requireDepositRead(user) == nil {
		kinds = append(kinds, procurement.BillKindVendorDeposit)
	}
	return kinds
}

func (s *Server) ListVendorWithholdings(ctx context.Context, request gen.ListVendorWithholdingsRequestObject) (gen.ListVendorWithholdingsResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	page, err := s.procurement.VendorWithholdings(ctx, procurement.VendorWithholdingFilter{
		Kinds:    withholdingKinds(user),
		VendorID: params.VendorId, Recorded: params.Recorded,
		PostingDateFrom: dateOf(params.PostingDateFrom), PostingDateTo: dateOf(params.PostingDateTo),
		Search: textOf(params.Search),
	}, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.VendorWithholding, 0, len(page.Items))
	for _, w := range page.Items {
		item := gen.VendorWithholding{
			ApBillId: w.APBillID, Kind: gen.BillKind(w.Kind), BillNumber: w.BillNumber,
			Vendor:      gen.VendorRef{Id: w.Vendor.ID, Code: w.Vendor.Code, Name: w.Vendor.Name},
			Npwp:        w.NPWP,
			PostingDate: openapi_types.Date{Time: w.PostingDate},
			Base:        w.Base, Pph23: w.PPh23, CertificateNumber: w.CertificateNumber,
		}
		if w.CertificateDate != nil {
			item.CertificateDate = &openapi_types.Date{Time: *w.CertificateDate}
		}
		items = append(items, item)
	}
	return gen.ListVendorWithholdings200JSONResponse{
		Items: items, Total: int(page.Total), TotalBase: page.TotalBase, TotalPph23: page.TotalPPh23, Currency: toCurrency(page.Currency),
	}, nil
}

func (s *Server) RecordVendorWithholdingCertificate(
	ctx context.Context, request gen.RecordVendorWithholdingCertificateRequestObject,
) (gen.RecordVendorWithholdingCertificateResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	err = s.procurement.RecordVendorWithholding(ctx, user.ID, withholdingKinds(user), request.Body.ApBillIds, procurement.VendorWithholdingCertificate{
		Number: request.Body.Number, Date: request.Body.Date.Time,
	})
	if err != nil {
		return nil, err
	}
	return gen.RecordVendorWithholdingCertificate204Response{}, nil
}

func (s *Server) CancelVendorWithholdingCertificate(
	ctx context.Context, request gen.CancelVendorWithholdingCertificateRequestObject,
) (gen.CancelVendorWithholdingCertificateResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	if err := s.procurement.CancelVendorWithholding(ctx, withholdingKinds(user), request.Body.ApBillIds); err != nil {
		return nil, err
	}
	return gen.CancelVendorWithholdingCertificate204Response{}, nil
}

var vendorWithholdingColumns = []column{
	{"Vendor", 36},
	{"NPWP", 20},
	{"Tanggal pembukuan", 18},
	{"Tagihan", 20},
	{"Dasar PPh 23", 18},
	{"PPh 23", 18},
	{"Nomor Bukti Potong", 22},
	{"Tanggal Bukti Potong", 20},
}

// vendorWithholdingPeriod is the export's line of what it was narrowed to.
func vendorWithholdingPeriod(from, to *time.Time, recorded *bool) string {
	var period string
	switch {
	case from != nil && to != nil:
		period = rangeLabel(finance.ReportRange{From: *from, To: *to})
	case from != nil:
		period = "Sejak " + dateLabel(*from)
	case to != nil:
		period = "Sampai " + dateLabel(*to)
	default:
		period = "Semua tanggal pembukuan"
	}
	if recorded != nil {
		if *recorded {
			return period + ", Bukti Potong sudah dibuat"
		}
		return period + ", Bukti Potong belum dibuat"
	}
	return period
}

func (s *Server) ExportVendorWithholdings(ctx context.Context, request gen.ExportVendorWithholdingsRequestObject) (gen.ExportVendorWithholdingsResponseObject, error) {
	params := request.Params
	from, to := dateOf(params.PostingDateFrom), dateOf(params.PostingDateTo)
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	report, err := s.procurement.AllVendorWithholdings(ctx, procurement.VendorWithholdingFilter{
		Kinds: withholdingKinds(user), VendorID: params.VendorId, Recorded: params.Recorded, PostingDateFrom: from, PostingDateTo: to,
		Search: textOf(params.Search),
	})
	if err != nil {
		return nil, err
	}
	period := vendorWithholdingPeriod(from, to, params.Recorded)
	// A total of what a word found must not be read as the total of the range.
	if word := strings.TrimSpace(textOf(params.Search)); word != "" {
		period += ", Cari: " + word
	}
	if params.VendorId != nil {
		// A total of one Vendor must not be read as the total of the range.
		vendors, err := s.procurement.AllVendors(ctx)
		if err != nil {
			return nil, err
		}
		if i := slices.IndexFunc(vendors, func(v procurement.VendorRef) bool { return v.ID == *params.VendorId }); i >= 0 {
			period += ", Vendor " + vendors[i].Code + " " + vendors[i].Name
		}
	}
	header, err := s.newReportHeader(ctx, "Bukti Potong Vendor", period, nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Bukti Potong Vendor", header, vendorWithholdingColumns, landscape)
	if err != nil {
		return nil, err
	}
	for _, w := range report.Items {
		if err := sheet.vendorWithholdingRow(w); err != nil {
			return nil, err
		}
	}
	if err := sheet.vendorWithholdingTotals(report.TotalBase, report.TotalPPh23); err != nil {
		return nil, err
	}
	name := "Bukti-Potong-Vendor"
	if from != nil && to != nil {
		name = rangeFilename(name, finance.ReportRange{From: *from, To: *to})
	} else {
		name += ".xlsx"
	}
	file, err := sheet.finish(name)
	if err != nil {
		return nil, err
	}
	return gen.ExportVendorWithholdings200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

func (s *reportSheet) vendorWithholdingRow(w procurement.VendorWithholding) error {
	base, err := s.moneyCell(w.Base)
	if err != nil {
		return err
	}
	pph23, err := s.moneyCell(w.PPh23)
	if err != nil {
		return err
	}
	var npwp, number, date any
	if w.NPWP != nil {
		npwp = *w.NPWP
	}
	if w.CertificateNumber != nil {
		number = *w.CertificateNumber
	}
	if w.CertificateDate != nil {
		date = s.dateCell(*w.CertificateDate)
	}
	return s.write([]any{w.Vendor.Code + " " + w.Vendor.Name, npwp, s.dateCell(w.PostingDate), w.BillNumber, base, pph23, number, date})
}

func (s *reportSheet) vendorWithholdingTotals(base, pph23 decimal.Decimal) error {
	baseCell, err := s.moneyCell(base)
	if err != nil {
		return err
	}
	pph23Cell, err := s.moneyCell(pph23)
	if err != nil {
		return err
	}
	return s.write([]any{"Total", nil, nil, nil, baseCell, pph23Cell}, excelize.RowOpts{StyleID: s.bold})
}
