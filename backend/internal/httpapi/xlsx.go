package httpapi

import (
	"bytes"
	"fmt"
	"mime"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

const (
	// moneyFormat shows thousands, two decimals, and a negative in parentheses.
	moneyFormat = "#,##0.00;(#,##0.00)"
	dateFormat  = "dd-mm-yyyy"
)

// reportSheet streams one report into a workbook of a single sheet: its kop, an empty row,
// then the table.
type reportSheet struct {
	file   *excelize.File
	stream *excelize.StreamWriter
	row    int
	// Style ids.
	money, date, bold int
}

// reportKop is what heads every exported report (spec Ekspor Excel).
type reportKop struct {
	company core.CompanySettings
	title   string
	// period is the range or the date, as words.
	period     string
	costCenter *core.CostCenterRef
	printedAt  time.Time
	printedBy  string
}

func (k reportKop) lines() []string {
	lines := []string{k.company.LegalName, "NPWP " + k.company.NPWP, k.title, k.period}
	if k.costCenter != nil {
		lines = append(lines, "Pusat Biaya "+k.costCenter.Code+" "+k.costCenter.Name)
	}
	return append(lines, "Dicetak "+longDate(k.printedAt)+k.printedAt.Format(" 15:04")+" oleh "+k.printedBy)
}

// kopRows is how many rows the kop and the empty row after it take.
func (k reportKop) rows() int {
	return len(k.lines()) + 1
}

// newReportSheet starts a workbook whose sheet is named sheetName, with columns as wide as
// widths, and writes kop.
func newReportSheet(sheetName string, widths []float64, kop reportKop) (*reportSheet, error) { //nolint:forbidigo // column widths are in characters, not money.
	f := excelize.NewFile()
	if err := f.SetSheetName(f.GetSheetName(0), sheetName); err != nil {
		return nil, fmt.Errorf("name sheet: %w", err)
	}
	stream, err := f.NewStreamWriter(sheetName)
	if err != nil {
		return nil, fmt.Errorf("start sheet: %w", err)
	}
	s := &reportSheet{file: f, stream: stream}
	moneyFmt, dateFmt := moneyFormat, dateFormat
	styles := []struct {
		id    *int
		style excelize.Style
	}{
		{&s.money, excelize.Style{CustomNumFmt: &moneyFmt}},
		{&s.date, excelize.Style{CustomNumFmt: &dateFmt}},
		{&s.bold, excelize.Style{Font: &excelize.Font{Bold: true}}},
	}
	for _, st := range styles {
		if *st.id, err = f.NewStyle(&st.style); err != nil {
			return nil, fmt.Errorf("add style: %w", err)
		}
	}
	for i, width := range widths {
		if err := stream.SetColWidth(i+1, i+1, width); err != nil {
			return nil, fmt.Errorf("size column %d: %w", i+1, err)
		}
	}
	for i, line := range kop.lines() {
		style := 0
		if i == 0 || i == 2 {
			style = s.bold
		}
		if err := s.write([]any{excelize.Cell{StyleID: style, Value: line}}); err != nil {
			return nil, err
		}
	}
	s.row++
	return s, nil
}

// write puts cells on the next row; nil leaves a cell empty.
func (s *reportSheet) write(cells []any, opts ...excelize.RowOpts) error {
	s.row++
	ref, err := excelize.CoordinatesToCellName(1, s.row)
	if err != nil {
		return err
	}
	if err := s.stream.SetRow(ref, cells, opts...); err != nil {
		return fmt.Errorf("write row %d: %w", s.row, err)
	}
	return nil
}

// heading writes a row of bold labels.
func (s *reportSheet) heading(labels ...string) error {
	return s.write(texts(labels...), excelize.RowOpts{StyleID: s.bold})
}

func texts(labels ...string) []any {
	cells := make([]any, 0, len(labels))
	for _, l := range labels {
		cells = append(cells, l)
	}
	return cells
}

// amount is a money cell holding d. Excel keeps every number as an IEEE 754 double, which
// the cell's text is read into, so d is written as the double whose shortest decimal is d,
// and refused when there is none: then Excel could not hold d exactly either.
func (s *reportSheet) amount(d decimal.Decimal) (excelize.Cell, error) {
	f, _ := d.Float64()
	if !decimal.NewFromFloat(f).Equal(d) {
		return excelize.Cell{}, fmt.Errorf("amount %s does not fit an Excel number exactly", d)
	}
	return excelize.Cell{StyleID: s.money, Value: f}, nil
}

func (s *reportSheet) day(t time.Time) excelize.Cell {
	return excelize.Cell{StyleID: s.date, Value: t}
}

// bytes ends the sheet and returns the workbook.
func (s *reportSheet) bytes() (*bytes.Buffer, error) {
	defer func() { _ = s.file.Close() }()
	if err := s.stream.Flush(); err != nil {
		return nil, fmt.Errorf("finish sheet: %w", err)
	}
	buf, err := s.file.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write workbook: %w", err)
	}
	return buf, nil
}

// exportFilename is `<Nama-Laporan>_<from>_<to>.xlsx`, as an attachment.
func exportDisposition(report string, r finance.ReportRange) string {
	name := fmt.Sprintf("%s_%s_%s.xlsx", report, r.From.Format(time.DateOnly), r.To.Format(time.DateOnly))
	return mime.FormatMediaType("attachment", map[string]string{"filename": name})
}

var monthNames = [...]string{
	"Januari", "Februari", "Maret", "April", "Mei", "Juni",
	"Juli", "Agustus", "September", "Oktober", "November", "Desember",
}

// longDate is "1 Maret 2026".
func longDate(t time.Time) string {
	return fmt.Sprintf("%d %s %d", t.Day(), monthNames[t.Month()-1], t.Year())
}

func rangeWords(r finance.ReportRange) string {
	return longDate(r.From) + " s.d. " + longDate(r.To)
}

func sideWord(side finance.JournalSide) string {
	switch side {
	case finance.JournalSideDebit:
		return "Debit"
	case finance.JournalSideCredit:
		return "Kredit"
	}
	return ""
}
