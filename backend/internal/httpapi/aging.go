package httpapi

import (
	"context"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// Umur Piutang and Umur Utang are one report over two sides, so they share their Excel file.

func toAgingAmounts(a finance.AgingAmounts) gen.AgingAmounts {
	return gen.AgingAmounts{
		Current: a.Current, Days130: a.Days1To30, Days3160: a.Days31To60, Days6190: a.Days61To90, Over90: a.Over90, Total: a.Total,
	}
}

// agingRow is one open invoice or bill: its number, dates and age, and what it still owed.
type agingRow struct {
	label       string
	date, due   time.Time
	daysOverdue int
	bucket      finance.AgingBucket
	outstanding decimal.Decimal
}

// agingParty is a Customer or Vendor with what is owed. Credit is a Customer's Kredit Pelanggan, a
// deduction from its balance; a Vendor holds none.
type agingParty struct {
	heading, totalLabel string
	rows                []agingRow
	credit              decimal.Decimal
	buckets             finance.AgingAmounts
	balance             decimal.Decimal
}

// agingExport is the content of one aging file. partyColumn and dateColumn head the first two columns,
// and totals is every party together.
type agingExport struct {
	title, filename         string
	partyColumn, dateColumn string
	asOf                    time.Time
	parties                 []agingParty
	totals                  agingParty
}

func (s *Server) exportAging(ctx context.Context, report agingExport) (gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse, error) {
	var file gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse
	header, err := s.newReportHeader(ctx, report.title, "Per "+dateLabel(report.asOf), nil)
	if err != nil {
		return file, err
	}
	sheet, err := newReportSheet(report.title, header, []column{
		{report.partyColumn, 36},
		{report.dateColumn, 14},
		{"Jatuh Tempo", 14},
		{"Hari Lewat", 10},
		{"Belum Jatuh Tempo", 20},
		{"1-30 Hari", 18},
		{"31-60 Hari", 18},
		{"61-90 Hari", 18},
		{"> 90 Hari", 18},
		{"Jumlah", 18},
	}, landscape)
	if err != nil {
		return file, err
	}
	for _, p := range report.parties {
		if err := sheet.agingParty(p); err != nil {
			return file, err
		}
	}
	if err := sheet.agingCredit(report.totals.credit, 0); err != nil {
		return file, err
	}
	if err := sheet.agingTotal(report.totals.totalLabel, report.totals.buckets, report.totals.balance); err != nil {
		return file, err
	}
	return sheet.finish(asOfFilename(report.filename, report.asOf))
}

// agingParty writes a party: its heading, its open rows and credit folded under it, then its total.
func (s *reportSheet) agingParty(p agingParty) error {
	if err := s.write([]any{p.heading}, excelize.RowOpts{StyleID: s.bold}); err != nil {
		return err
	}
	for _, r := range p.rows {
		if err := s.agingRow(r); err != nil {
			return err
		}
	}
	if err := s.agingCredit(p.credit, 1); err != nil {
		return err
	}
	return s.agingTotal(p.totalLabel, p.buckets, p.balance)
}

// agingRow writes an open invoice or bill: its amount stands in the column of its age group and again in Jumlah.
func (s *reportSheet) agingRow(r agingRow) error {
	amount, err := s.moneyCell(r.outstanding)
	if err != nil {
		return err
	}
	cells := []any{r.label, s.dateCell(r.date), s.dateCell(r.due), r.daysOverdue, nil, nil, nil, nil, nil, amount}
	cells[agingBucketColumn(r.bucket)] = amount
	return s.write(cells, excelize.RowOpts{OutlineLevel: 1})
}

// agingBucketColumn is the index of the cell an age group's amount stands in.
func agingBucketColumn(b finance.AgingBucket) int {
	switch b {
	case finance.AgingDays1To30:
		return 5
	case finance.AgingDays31To60:
		return 6
	case finance.AgingDays61To90:
		return 7
	case finance.AgingOver90:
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
func (s *reportSheet) agingTotal(label string, buckets finance.AgingAmounts, balance decimal.Decimal) error {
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
