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

// newReportHeader heads an export of title over period for the User of ctx, printed now in
// the container's time zone.
func (s *Server) newReportHeader(ctx context.Context, title, period string, costCenter *core.CostCenterRef) (reportHeader, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return reportHeader{}, err
	}
	company, err := s.core.CompanySettings(ctx)
	if err != nil {
		return reportHeader{}, err
	}
	return reportHeader{
		company: company, title: title, period: period, costCenter: costCenter,
		printedAt: time.Now(), printedBy: user.Name,
	}, nil
}

var trialBalanceColumns = []column{
	{"Kode Akun", 12},
	{"Nama Akun", 36},
	{"Saldo Awal Debit", 18},
	{"Saldo Awal Kredit", 18},
	{"Mutasi Debit", 18},
	{"Mutasi Kredit", 18},
	{"Saldo Akhir Debit", 18},
	{"Saldo Akhir Kredit", 18},
}

func (s *Server) ExportTrialBalance(ctx context.Context, request gen.ExportTrialBalanceRequestObject) (gen.ExportTrialBalanceResponseObject, error) {
	r := finance.ReportRange{From: request.Params.DateFrom.Time, To: request.Params.DateTo.Time}
	report, err := s.finance.TrialBalance(ctx, r)
	if err != nil {
		return nil, err
	}
	header, err := s.newReportHeader(ctx, "Neraca Saldo", rangeLabel(r), nil)
	if err != nil {
		return nil, err
	}
	sheet, err := newReportSheet("Neraca Saldo", header, trialBalanceColumns, landscape)
	if err != nil {
		return nil, err
	}
	for _, row := range report.Rows {
		if err := sheet.trialBalanceRow(labelCells(row.Account.Code, row.Account.Name), row.TrialBalanceAmounts); err != nil {
			return nil, err
		}
	}
	if err := sheet.trialBalanceRow([]any{nil, "Total"}, report.Totals); err != nil {
		return nil, err
	}
	file, err := sheet.finish(rangeFilename("Neraca-Saldo", r))
	if err != nil {
		return nil, err
	}
	return gen.ExportTrialBalance200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// trialBalanceRow writes lead, then a's six columns.
func (s *reportSheet) trialBalanceRow(lead []any, a finance.TrialBalanceAmounts) error {
	cells := lead
	for _, d := range []decimal.Decimal{a.OpeningDebit, a.OpeningCredit, a.Debit, a.Credit, a.ClosingDebit, a.ClosingCredit} {
		cell, err := s.moneyCell(d)
		if err != nil {
			return err
		}
		cells = append(cells, cell)
	}
	return s.write(cells)
}

var generalLedgerColumns = []column{
	{"Tanggal", 12},
	{"Nomor", 18},
	{"Keterangan", 36},
	{"Memo", 28},
	{"Pusat Biaya", 12},
	{"Debit", 18},
	{"Kredit", 18},
	{"Saldo", 18},
	{"Posisi", 10},
}

func (s *Server) ExportGeneralLedger(ctx context.Context, request gen.ExportGeneralLedgerRequestObject) (gen.ExportGeneralLedgerResponseObject, error) {
	params := request.Params
	filter := finance.GeneralLedgerFilter{
		AccountID:    params.AccountId,
		Range:        finance.ReportRange{From: params.DateFrom.Time, To: params.DateTo.Time},
		CostCenterID: params.CostCenterId,
	}
	var file gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse
	err := s.finance.GeneralLedgerAll(ctx, filter, func(ledger finance.GeneralLedger, lines iter.Seq2[finance.GeneralLedgerLine, error]) error {
		header, err := s.newReportHeader(ctx, "Buku Besar "+ledger.Account.Code+" "+ledger.Account.Name, rangeLabel(ledger.Range), ledger.CostCenter)
		if err != nil {
			return err
		}
		// The header, the table's heading, the opening row, every line and the closing row.
		if rows := int64(header.rowsTaken()) + 3 + ledger.Total; rows > excelize.TotalRows {
			return &core.ValidationError{Fields: []core.FieldError{{
				Field: "date_to",
				Message: fmt.Sprintf("Buku Besar rentang ini butuh %d baris, melebihi batas Excel %d baris; persempit rentangnya",
					rows, excelize.TotalRows),
			}}}
		}
		sheet, err := newReportSheet("Buku Besar", header, generalLedgerColumns, landscape)
		if err != nil {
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
		if err := sheet.closingRow(ledger); err != nil {
			return err
		}
		file, err = sheet.finish(rangeFilename("Buku-Besar", ledger.Range))
		return err
	})
	if err != nil {
		return nil, err
	}
	return gen.ExportGeneralLedger200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse: file,
	}, nil
}

// balanceRow is the opening row of a ledger: its label and the balance.
func (s *reportSheet) balanceRow(label string, b finance.Balance) error {
	return s.ledgerRow(label, nil, nil, b)
}

// closingRow ends a ledger with the Debit and Kredit of the range beside its closing balance.
func (s *reportSheet) closingRow(ledger finance.GeneralLedger) error {
	debit, err := s.moneyCell(ledger.TotalDebit)
	if err != nil {
		return err
	}
	credit, err := s.moneyCell(ledger.TotalCredit)
	if err != nil {
		return err
	}
	return s.ledgerRow("Saldo Akhir", debit, credit, ledger.Closing)
}

func (s *reportSheet) ledgerRow(label string, debit, credit any, b finance.Balance) error {
	amount, err := s.moneyCell(b.Amount)
	if err != nil {
		return err
	}
	cells := []any{nil, nil, label, nil, nil, debit, credit, amount}
	if side := sideLabel(b.Side); side != "" {
		cells = append(cells, side)
	}
	return s.write(cells, excelize.RowOpts{StyleID: s.bold})
}

func (s *reportSheet) ledgerLine(l finance.GeneralLedgerLine) error {
	amount, err := s.moneyCell(l.Amount)
	if err != nil {
		return err
	}
	balance, err := s.moneyCell(l.Balance.Amount)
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
	return s.write([]any{s.dateCell(l.EntryDate), l.SourceNumber, l.Description, memo, costCenter, debit, credit, balance, sideLabel(l.Balance.Side)})
}
