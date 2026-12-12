package httpapi

import (
	"context"
	"fmt"
	"iter"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// newKop heads an export of title over period for the User of ctx, printed now in the
// container's time zone.
func (s *Server) newKop(ctx context.Context, title, period string, costCenter *core.CostCenterRef) (reportKop, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return reportKop{}, err
	}
	company, err := s.core.CompanySettings(ctx)
	if err != nil {
		return reportKop{}, err
	}
	return reportKop{
		company: company, title: title, period: period, costCenter: costCenter,
		printedAt: time.Now(), printedBy: user.Email,
	}, nil
}

func (s *Server) ExportTrialBalance(ctx context.Context, request gen.ExportTrialBalanceRequestObject) (gen.ExportTrialBalanceResponseObject, error) {
	r := finance.ReportRange{From: request.Params.DateFrom.Time, To: request.Params.DateTo.Time}
	report, err := s.finance.TrialBalance(ctx, r)
	if err != nil {
		return nil, err
	}
	kop, err := s.newKop(ctx, "Neraca Saldo", rangeWords(r), nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Neraca Saldo", []float64{12, 36, 18, 18, 18, 18, 18, 18}, kop) //nolint:forbidigo // column widths, not money.
	if err != nil {
		return nil, err
	}
	err = sheet.heading("Kode Akun", "Nama Akun", "Saldo Awal Debit", "Saldo Awal Kredit",
		"Mutasi Debit", "Mutasi Kredit", "Saldo Akhir Debit", "Saldo Akhir Kredit")
	if err != nil {
		return nil, err
	}
	writeAmounts := func(lead []any, a finance.TrialBalanceAmounts, opts ...excelize.RowOpts) error {
		cells := lead
		for _, d := range []decimal.Decimal{a.OpeningDebit, a.OpeningCredit, a.Debit, a.Credit, a.ClosingDebit, a.ClosingCredit} {
			cell, err := sheet.amount(d)
			if err != nil {
				return err
			}
			cells = append(cells, cell)
		}
		return sheet.write(cells, opts...)
	}
	for _, row := range report.Rows {
		if err := writeAmounts(texts(row.Account.Code, row.Account.Name), row.TrialBalanceAmounts); err != nil {
			return nil, err
		}
	}
	if err := writeAmounts([]any{nil, "Total"}, report.Totals); err != nil {
		return nil, err
	}
	book, err := sheet.bytes()
	if err != nil {
		return nil, err
	}
	return gen.ExportTrialBalance200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
			Body:          book,
			Headers:       gen.ReportExportResponseHeaders{ContentDisposition: exportDisposition("Neraca-Saldo", r)},
			ContentLength: int64(book.Len()),
		},
	}, nil
}

func (s *Server) ExportGeneralLedger(ctx context.Context, request gen.ExportGeneralLedgerRequestObject) (gen.ExportGeneralLedgerResponseObject, error) {
	params := request.Params
	filter := finance.GeneralLedgerFilter{
		AccountID:    params.AccountId,
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
	}
	var sheet *reportSheet
	err := s.finance.GeneralLedgerAll(ctx, filter, func(ledger finance.GeneralLedger, lines iter.Seq2[finance.GeneralLedgerLine, error]) error {
		kop, err := s.newKop(ctx, "Buku Besar "+ledger.Account.Code+" "+ledger.Account.Name, rangeWords(ledger.Range), ledger.CostCenter)
		if err != nil {
			return err
		}
		// The kop, the heading, the opening row, every line and the closing row.
		if rows := int64(kop.rows()) + 3 + ledger.Total; rows > excelize.TotalRows {
			return &core.ValidationError{Fields: []core.FieldError{{
				Field: "date_to",
				Message: fmt.Sprintf("Buku Besar rentang ini butuh %d baris, melebihi batas Excel %d baris; persempit rentangnya",
					rows, excelize.TotalRows),
			}}}
		}
		sheet, err = newReportSheet("Buku Besar", []float64{12, 18, 36, 28, 12, 18, 18, 18, 10}, kop) //nolint:forbidigo // column widths, not money.
		if err != nil {
			return err
		}
		if err := sheet.heading("Tanggal", "Nomor", "Keterangan", "Memo", "Pusat Biaya", "Debit", "Kredit", "Saldo", "Posisi"); err != nil {
			return err
		}
		if err := sheet.balanceRow("Saldo Awal", ledger.Opening); err != nil {
			return err
		}
		for line, err := range lines {
			if err != nil {
				return err
			}
			if err := sheet.ledgerLine(line); err != nil {
				return err
			}
		}
		return sheet.balanceRow("Saldo Akhir", ledger.Closing)
	})
	if err != nil {
		return nil, err
	}
	book, err := sheet.bytes()
	if err != nil {
		return nil, err
	}
	return gen.ExportGeneralLedger200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
			Body:          book,
			Headers:       gen.ReportExportResponseHeaders{ContentDisposition: exportDisposition("Buku-Besar", filter.Range)},
			ContentLength: int64(book.Len()),
		},
	}, nil
}

// balanceRow is the opening or closing row of a ledger: a label and the balance.
func (s *reportSheet) balanceRow(label string, b finance.Balance) error {
	amount, err := s.amount(b.Amount)
	if err != nil {
		return err
	}
	cells := []any{nil, nil, label, nil, nil, nil, nil, amount}
	if side := sideWord(b.Side); side != "" {
		cells = append(cells, side)
	}
	return s.write(cells, excelize.RowOpts{StyleID: s.bold})
}

func (s *reportSheet) ledgerLine(l finance.GeneralLedgerLine) error {
	amount, err := s.amount(l.Amount)
	if err != nil {
		return err
	}
	balance, err := s.amount(l.Balance.Amount)
	if err != nil {
		return err
	}
	var memo, costCenter, debit, credit any
	if l.Memo != "" {
		memo = l.Memo
	}
	if l.CostCenter != nil {
		costCenter = l.CostCenter.Code
	}
	if l.Side == finance.JournalSideDebit {
		debit = amount
	} else {
		credit = amount
	}
	return s.write([]any{s.day(l.EntryDate), l.SourceNumber, l.Description, memo, costCenter, debit, credit, balance, sideWord(l.Balance.Side)})
}
