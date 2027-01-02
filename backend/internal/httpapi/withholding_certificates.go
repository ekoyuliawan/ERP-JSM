package httpapi

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// customersByID are the Customers a certificate or report row names, which finance holds only as
// ids because the Customer is sales' own.
func (s *Server) customersByID(ctx context.Context) (map[string]sales.CustomerRef, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	byID := make(map[string]sales.CustomerRef, len(customers))
	for _, c := range customers {
		byID[c.ID.String()] = c
	}
	return byID, nil
}

// customersHolding are the ids of the Customers whose name or code holds word, without regard to
// case; none for a blank word.
func customersHolding(customers map[string]sales.CustomerRef, word string) []uuid.UUID {
	word = strings.ToLower(strings.TrimSpace(word))
	if word == "" {
		return nil
	}
	var ids []uuid.UUID
	for _, c := range customers {
		if strings.Contains(strings.ToLower(c.Name), word) || strings.Contains(strings.ToLower(c.Code), word) {
			ids = append(ids, c.ID)
		}
	}
	return ids
}

func toWithholdingCertificates(items []finance.WithholdingCertificate, customers map[string]sales.CustomerRef) []gen.WithholdingCertificate {
	out := make([]gen.WithholdingCertificate, 0, len(items))
	for _, c := range items {
		customer := customers[c.CustomerID.String()]
		certificate := gen.WithholdingCertificate{
			Id:              c.ID,
			Customer:        gen.CustomerRef{Id: customer.ID, Code: customer.Code, Name: customer.Name},
			CustomerPayment: gen.WithholdingCertificatePayment{Id: c.CustomerPaymentID, Number: c.CustomerPaymentNumber},
			Invoice:         gen.WithholdingCertificateInvoice{Kind: gen.InvoiceKind(c.InvoiceKind), Id: c.InvoiceID, Number: c.InvoiceNumber},
			Amount:          c.Amount,
			WithheldDate:    openapi_types.Date{Time: c.WithheldDate},
			Status:          gen.WithholdingCertificateStatus(c.Status),
			Number:          c.Number,
			ReceivedAt:      c.ReceivedAt,
		}
		if c.ReceivedDate != nil {
			certificate.ReceivedDate = &openapi_types.Date{Time: *c.ReceivedDate}
		}
		certificate.PreviousNumbers = make([]gen.WithholdingPreviousNumber, 0, len(c.PreviousNumbers))
		for _, p := range c.PreviousNumbers {
			certificate.PreviousNumbers = append(certificate.PreviousNumbers, gen.WithholdingPreviousNumber{Number: p.Number, ReceivedDate: openapi_types.Date{Time: p.ReceivedDate}})
		}
		out = append(out, certificate)
	}
	return out
}

func (s *Server) ListWithholdingCertificates(ctx context.Context, request gen.ListWithholdingCertificatesRequestObject) (gen.ListWithholdingCertificatesResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	params := request.Params
	var status *finance.WithholdingCertificateStatus
	if params.Status != nil {
		value := finance.WithholdingCertificateStatus(*params.Status)
		status = &value
	}
	customers, err := s.customersByID(ctx)
	if err != nil {
		return nil, err
	}
	search := textOf(params.Search)
	page, err := s.finance.WithholdingCertificates(ctx, finance.WithholdingCertificateFilter{
		Status: status, CustomerID: params.CustomerId, DateFrom: dateOf(params.DateFrom), DateTo: dateOf(params.DateTo),
		Search: search, SearchCustomers: customersHolding(customers, search),
	}, window)
	if err != nil {
		return nil, err
	}
	return gen.ListWithholdingCertificates200JSONResponse{Items: toWithholdingCertificates(page.Items, customers), Total: int(page.Total), TotalAmount: page.TotalAmount, Currency: toCurrency(page.Currency)}, nil
}

func (s *Server) GetWithholdingCertificateFilterOptions(ctx context.Context, _ gen.GetWithholdingCertificateFilterOptionsRequestObject) (gen.GetWithholdingCertificateFilterOptionsResponseObject, error) {
	customers, err := s.sales.AllCustomers(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetWithholdingCertificateFilterOptions200JSONResponse{Customers: toCustomerRefs(customers)}, nil
}

func (s *Server) ReceiveWithholdingCertificates(ctx context.Context, request gen.ReceiveWithholdingCertificatesRequestObject) (gen.ReceiveWithholdingCertificatesResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	received, err := s.finance.ReceiveWithholdingCertificates(ctx, user.ID, request.Body.CertificateIds, finance.WithholdingReceipt{
		Number: request.Body.Number, Date: request.Body.ReceivedDate.Time,
	})
	if err != nil {
		return nil, err
	}
	customers, err := s.customersByID(ctx)
	if err != nil {
		return nil, err
	}
	return gen.ReceiveWithholdingCertificates200JSONResponse{Items: toWithholdingCertificates(received, customers)}, nil
}

func (s *Server) ReceiveWithholdingCorrections(ctx context.Context, request gen.ReceiveWithholdingCorrectionsRequestObject) (gen.ReceiveWithholdingCorrectionsResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	received, err := s.finance.ReceiveWithholdingCorrections(ctx, user.ID, request.Body.CertificateIds, finance.WithholdingReceipt{
		Number: request.Body.Number, Date: request.Body.ReceivedDate.Time,
	})
	if err != nil {
		return nil, err
	}
	customers, err := s.customersByID(ctx)
	if err != nil {
		return nil, err
	}
	return gen.ReceiveWithholdingCorrections200JSONResponse{Items: toWithholdingCertificates(received, customers)}, nil
}

func (s *Server) CancelWithholdingCertificateReceipt(ctx context.Context, request gen.CancelWithholdingCertificateReceiptRequestObject) (gen.CancelWithholdingCertificateReceiptResponseObject, error) {
	if request.Body == nil {
		return nil, errMissingBody
	}
	cancelled, err := s.finance.CancelWithholdingReceipt(ctx, request.Body.CertificateIds)
	if err != nil {
		return nil, err
	}
	customers, err := s.customersByID(ctx)
	if err != nil {
		return nil, err
	}
	return gen.CancelWithholdingCertificateReceipt200JSONResponse{Items: toWithholdingCertificates(cancelled, customers)}, nil
}

func toUnreceivedAging(a finance.WithholdingAging) gen.UnreceivedWithholdingCertificateAging {
	return gen.UnreceivedWithholdingCertificateAging{
		Count: int(a.Certificates), Total: a.Total, Age030: a.Age0To30, Age3160: a.Age31To60, Age6190: a.Age61To90, AgeOver90: a.AgeOver90,
	}
}

// unreceivedByCustomer is the report of Bukti Potong not yet received on asOf, its rows in Customer
// code order as both the screen and the Excel export show them, with the Customers they name.
func (s *Server) unreceivedByCustomer(ctx context.Context, asOf time.Time) (finance.UnreceivedWithholdingCertificates, map[string]sales.CustomerRef, error) {
	report, err := s.finance.UnreceivedWithholdingCertificates(ctx, asOf)
	if err != nil {
		return report, nil, err
	}
	customers, err := s.customersByID(ctx)
	if err != nil {
		return report, nil, err
	}
	slices.SortFunc(report.Rows, func(a, b finance.UnreceivedWithholdingCertificateRow) int {
		return cmp.Compare(customers[a.CustomerID.String()].Code, customers[b.CustomerID.String()].Code)
	})
	return report, customers, nil
}

func (s *Server) GetUnreceivedWithholdingCertificates(ctx context.Context, request gen.GetUnreceivedWithholdingCertificatesRequestObject) (gen.GetUnreceivedWithholdingCertificatesResponseObject, error) {
	report, customers, err := s.unreceivedByCustomer(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	rows := make([]gen.UnreceivedWithholdingCertificateRow, 0, len(report.Rows))
	for _, r := range report.Rows {
		customer := customers[r.CustomerID.String()]
		rows = append(rows, gen.UnreceivedWithholdingCertificateRow{
			Customer: gen.CustomerRef{Id: customer.ID, Code: customer.Code, Name: customer.Name}, Aging: toUnreceivedAging(r.Aging),
		})
	}
	return gen.GetUnreceivedWithholdingCertificates200JSONResponse{
		AsOf: openapi_types.Date{Time: report.AsOf}, Rows: rows, Totals: toUnreceivedAging(report.Totals), Currency: toCurrency(report.Currency),
	}, nil
}

var unreceivedColumns = []column{
	{"Pelanggan", 36},
	{"Jumlah", 10},
	{"0–30 hari", 18},
	{"31–60 hari", 18},
	{"61–90 hari", 18},
	{"> 90 hari", 20},
	{"Total PPh 23", 18},
}

func (s *Server) ExportUnreceivedWithholdingCertificates(ctx context.Context, request gen.ExportUnreceivedWithholdingCertificatesRequestObject) (gen.ExportUnreceivedWithholdingCertificatesResponseObject, error) {
	report, customers, err := s.unreceivedByCustomer(ctx, request.Params.AsOf.Time)
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Bukti Potong belum diterima", "Per "+dateLabel(report.AsOf), nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Bukti Potong belum diterima", header, unreceivedColumns, landscape)
	if err != nil {
		return nil, err
	}
	for _, r := range report.Rows {
		customer := customers[r.CustomerID.String()]
		if err := sheet.unreceivedRow(customer.Code+" "+customer.Name, r.Aging); err != nil {
			return nil, err
		}
	}
	if err := sheet.unreceivedRow("Total", report.Totals, excelize.RowOpts{StyleID: sheet.bold}); err != nil {
		return nil, err
	}
	file, err := sheet.finish(asOfFilename("Bukti-Potong-Belum-Diterima", report.AsOf))
	if err != nil {
		return nil, err
	}
	return gen.ExportUnreceivedWithholdingCertificates200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

func (s *reportSheet) unreceivedRow(label string, a finance.WithholdingAging, opts ...excelize.RowOpts) error {
	cells := []any{label, a.Certificates}
	for _, d := range []decimal.Decimal{a.Age0To30, a.Age31To60, a.Age61To90, a.AgeOver90, a.Total} {
		cell, err := s.moneyCell(d)
		if err != nil {
			return err
		}
		cells = append(cells, cell)
	}
	return s.write(cells, opts...)
}
