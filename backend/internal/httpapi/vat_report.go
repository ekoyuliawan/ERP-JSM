package httpapi

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// vatPeriodLayout is how a Masa Pajak is asked for.
const vatPeriodLayout = "2006-01"

// The words the screen and the print say too (lib/messages/vatReport.ts).
const (
	vatNote = "Bahan mengisi SPT Masa PPN. Kompensasi lebih bayar masa lalu tidak dihitung. " +
		"PPN Masukan tanpa Faktur Pajak, PPN yang tidak dapat dikreditkan, dan PPN uang muka yang belum " +
		"diterima tidak dijumlahkan."
	vatVoidedWarning = "Dokumen berikut, atau penerimaan uang mukanya, di-void sesudah masa ini berakhir. " +
		"SPT masa ini mungkin perlu dibetulkan."
	vatCollectedNote = "Disetor Pelanggan sendiri, tidak masuk PPN Keluaran maupun Kurang atau Lebih bayar."
	vatLedgerNote    = "Selisih wajar bila tanggal Faktur Pajak berbeda bulan dengan dokumennya, ada Jurnal Umum, " +
		"Kas Keluar, atau Kas Masuk ke Akun PPN (misalnya setoran PPN), PPN Masukan belum punya Faktur Pajak, " +
		"uang muka belum diterima atau diterima di bulan lain, atau dokumen di-void di bulan lain."
)

func (s *Server) vatReport(ctx context.Context, period string) (finance.VATReport, error) {
	month, err := time.Parse(vatPeriodLayout, period)
	if err != nil {
		return finance.VATReport{}, &core.ValidationError{Fields: []core.FieldError{
			{Field: "period", Message: "harus bulan dalam bentuk YYYY-MM"},
		}}
	}
	return s.finance.VATReport(ctx, month)
}

func (s *Server) GetVATReport(ctx context.Context, request gen.GetVATReportRequestObject) (gen.GetVATReportResponseObject, error) {
	report, err := s.vatReport(ctx, request.Params.Period)
	if err != nil {
		return nil, err
	}
	voided := make([]gen.VATRow, 0, len(report.VoidedLater))
	for _, r := range report.VoidedLater {
		row := toVATRow(r)
		row.VoidDate = &openapi_types.Date{Time: *r.VoidDate}
		voided = append(voided, row)
	}
	return gen.GetVATReport200JSONResponse{
		Currency:               toCurrency(report.Currency),
		Period:                 report.Masa.From.Format(vatPeriodLayout),
		DateFrom:               openapi_types.Date{Time: report.Masa.From},
		DateTo:                 openapi_types.Date{Time: report.Masa.To},
		Output:                 toVATSection(report.Output),
		CreditNotes:            toVATSection(report.CreditNotes),
		Input:                  toVATSection(report.Input),
		OutputCollected:        toVATSection(report.OutputCollected),
		OutputNotReceived:      toVATSection(report.OutputNotReceived),
		InputWithoutTaxInvoice: toVATSection(report.InputWithoutTaxInvoice),
		InputNotCreditable:     toVATSection(report.InputNotCreditable),
		VoidedLater:            voided,
		Balance:                report.Balance,
		OutputLedger:           toVATLedger(report.OutputLedger),
		InputLedger:            toVATLedger(report.InputLedger),
	}, nil
}

func toVATRow(r finance.VATRow) gen.VATRow {
	row := gen.VATRow{
		Kind: gen.VATDocumentKind(r.Kind), DocumentId: r.ID, DocumentNumber: r.Number,
		DocumentDate: openapi_types.Date{Time: r.Date}, PartyName: r.PartyName,
		Dpp: r.Amounts.DPP, Ppn: r.Amounts.PPN, LateCredit: r.LateCredit, ReceiptVoided: r.ReceiptVoided,
	}
	if r.PartyNPWP != "" {
		row.PartyNpwp = &r.PartyNPWP
	}
	if r.TaxInvoiceNumber != "" {
		row.TaxInvoiceNumber = &r.TaxInvoiceNumber
	}
	if r.TaxInvoiceDate != nil {
		row.TaxInvoiceDate = &openapi_types.Date{Time: *r.TaxInvoiceDate}
	}
	return row
}

func toVATSection(s finance.VATSection) gen.VATSection {
	rows := make([]gen.VATRow, 0, len(s.Rows))
	for _, r := range s.Rows {
		rows = append(rows, toVATRow(r))
	}
	return gen.VATSection{Rows: rows, TotalDpp: s.Totals.DPP, TotalPpn: s.Totals.PPN}
}

func toVATLedger(l finance.VATLedger) gen.VATLedger {
	if l.Account == nil {
		return gen.VATLedger{Reported: l.Reported}
	}
	return gen.VATLedger{
		Account:    &gen.AccountRef{Id: l.Account.ID, Code: l.Account.Code, Name: l.Account.Name},
		Reported:   l.Reported,
		Movement:   &l.Movement,
		Difference: &l.Difference,
	}
}

var vatColumns = []column{
	{"Tgl. Faktur Pajak", 16},
	{"No. Faktur Pajak", 28},
	{"No. Dokumen", 20},
	{"Tgl. Dokumen", 14},
	{"Nama", 34},
	{"NPWP", 20},
	{"DPP", 18},
	{"PPN", 18},
	{"Keterangan", 34},
}

// vatBalanceLabel names a balance of PPN Keluaran less Nota Kredit less PPN Masukan.
func vatBalanceLabel(balance decimal.Decimal) string {
	if balance.IsNegative() {
		return "Lebih bayar"
	}
	return "Kurang bayar"
}

func (s *Server) ExportVATReport(ctx context.Context, request gen.ExportVATReportRequestObject) (gen.ExportVATReportResponseObject, error) {
	report, err := s.vatReport(ctx, request.Params.Period)
	if err != nil {
		return nil, err
	}
	month := report.Masa.From
	header, err := s.newReportHeader(ctx, "Laporan PPN", "Masa Pajak "+monthLabel(month), nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Laporan PPN", header, vatColumns, landscape)
	if err != nil {
		return nil, err
	}
	sections := []struct {
		title       string
		sectionNote string
		section     finance.VATSection
		// optional sections are left out while they have no row, so a report without collected PPN
		// reads as it did before the section existed.
		optional bool
	}{
		{title: "PPN Keluaran", section: report.Output},
		{title: "Nota Kredit", section: report.CreditNotes},
		{title: "PPN dipungut Pelanggan", sectionNote: vatCollectedNote, section: report.OutputCollected, optional: true},
		{title: "PPN Masukan", section: report.Input},
		{title: "PPN uang muka belum diterima (tidak dijumlahkan)", section: report.OutputNotReceived},
		{title: "PPN Masukan tanpa Faktur Pajak (tidak dijumlahkan)", section: report.InputWithoutTaxInvoice},
		{title: "PPN tidak dapat dikreditkan (tidak dijumlahkan)", section: report.InputNotCreditable},
	}
	for _, part := range sections {
		if part.optional && len(part.section.Rows) == 0 {
			continue
		}
		if err := sheet.vatSection(part.title, part.sectionNote, part.section); err != nil {
			return nil, err
		}
	}
	if len(report.VoidedLater) > 0 {
		if err := sheet.write([]any{"Dibatalkan sesudah masa ini"}, excelize.RowOpts{StyleID: sheet.bold}); err != nil {
			return nil, err
		}
		if err := sheet.write([]any{vatVoidedWarning}); err != nil {
			return nil, err
		}
		for _, r := range report.VoidedLater {
			note := "Dibatalkan " + dateLabel(*r.VoidDate)
			if r.ReceiptVoided {
				note = "Penerimaan dibatalkan " + dateLabel(*r.VoidDate)
			}
			if r.LateCredit {
				note += ", dikreditkan lewat 3 masa"
			}
			if err := sheet.vatRow(r, note); err != nil {
				return nil, err
			}
		}
	}
	summary := []struct {
		label  string
		amount decimal.Decimal
	}{
		{"PPN Keluaran", report.Output.Totals.PPN},
		{"Nota Kredit", report.CreditNotes.Totals.PPN},
		{"PPN Masukan", report.Input.Totals.PPN},
		{vatBalanceLabel(report.Balance), report.Balance.Abs()},
	}
	if err := sheet.write([]any{"Ringkasan"}, excelize.RowOpts{StyleID: sheet.bold}); err != nil {
		return nil, err
	}
	for _, line := range summary {
		if err := sheet.vatAmount(line.label, line.amount, excelize.RowOpts{}); err != nil {
			return nil, err
		}
	}
	if err := sheet.write([]any{"Pembanding buku besar"}, excelize.RowOpts{StyleID: sheet.bold}); err != nil {
		return nil, err
	}
	if err := sheet.vatLedger("PPN Keluaran", report.OutputLedger); err != nil {
		return nil, err
	}
	if err := sheet.vatLedger("PPN Masukan", report.InputLedger); err != nil {
		return nil, err
	}
	for _, note := range []string{vatLedgerNote, vatNote} {
		if err := sheet.write([]any{note}); err != nil {
			return nil, err
		}
	}
	file, err := sheet.finish("Laporan-PPN_" + month.Format(vatPeriodLayout) + ".xlsx")
	if err != nil {
		return nil, err
	}
	return gen.ExportVATReport200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// vatSection writes the section's title, the note under it if any, its rows and its totals.
func (s *reportSheet) vatSection(title, sectionNote string, section finance.VATSection) error {
	if err := s.write([]any{title}, excelize.RowOpts{StyleID: s.bold}); err != nil {
		return err
	}
	if sectionNote != "" {
		if err := s.write([]any{sectionNote}); err != nil {
			return err
		}
	}
	for _, r := range section.Rows {
		note := ""
		if r.LateCredit {
			note = "Dikreditkan lewat 3 masa"
		}
		if err := s.vatRow(r, note); err != nil {
			return err
		}
	}
	dpp, err := s.moneyCell(section.Totals.DPP)
	if err != nil {
		return err
	}
	ppn, err := s.moneyCell(section.Totals.PPN)
	if err != nil {
		return err
	}
	return s.write([]any{"Jumlah " + title, nil, nil, nil, nil, nil, dpp, ppn}, excelize.RowOpts{StyleID: s.bold})
}

func (s *reportSheet) vatRow(r finance.VATRow, note string) error {
	var fakturDate, fakturNumber, npwp, keterangan any
	if r.TaxInvoiceDate != nil {
		fakturDate, fakturNumber = s.dateCell(*r.TaxInvoiceDate), r.TaxInvoiceNumber
	} else {
		fakturNumber = "Faktur Pajak belum dicatat"
	}
	if r.PartyNPWP != "" {
		npwp = r.PartyNPWP
	}
	if note != "" {
		keterangan = note
	}
	dpp, err := s.moneyCell(r.Amounts.DPP)
	if err != nil {
		return err
	}
	ppn, err := s.moneyCell(r.Amounts.PPN)
	if err != nil {
		return err
	}
	return s.write([]any{fakturDate, fakturNumber, r.Number, s.dateCell(r.Date), r.PartyName, npwp, dpp, ppn, keterangan})
}

// vatLedger writes the comparison of one section with its Account.
func (s *reportSheet) vatLedger(name string, l finance.VATLedger) error {
	account := "Belum ditunjuk di Pemetaan Akun"
	if l.Account != nil {
		account = l.Account.Code + " " + l.Account.Name
	}
	if err := s.write([]any{name + " — " + account}); err != nil {
		return err
	}
	if l.Account != nil {
		if err := s.vatAmount("Mutasi buku besar "+name, l.Movement, excelize.RowOpts{}); err != nil {
			return err
		}
	}
	if err := s.vatAmount("Di laporan "+name, l.Reported, excelize.RowOpts{}); err != nil {
		return err
	}
	if l.Account == nil {
		return nil
	}
	return s.vatAmount("Selisih "+name, l.Difference, excelize.RowOpts{})
}

// vatAmount writes a label with its amount in the PPN column.
func (s *reportSheet) vatAmount(label string, amount decimal.Decimal, opts excelize.RowOpts) error {
	cell, err := s.moneyCell(amount)
	if err != nil {
		return err
	}
	return s.write([]any{label, nil, nil, nil, nil, nil, nil, cell}, opts)
}
