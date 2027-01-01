package httpapi

import (
	"bytes"
	"fmt"
	"mime"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

const (
	// moneyFormat shows thousands, two decimals, and a negative in parentheses.
	moneyFormat = "#,##0.00;(#,##0.00)"
	dateFormat  = "dd-mm-yyyy"
	// excelDigits is how many significant digits Excel keeps of a number; excelize writes no more.
	excelDigits = 15
	// a4 is Excel's paper size code for A4.
	a4 = 9
)

// orientation is how a sheet sits on its printed page.
type orientation string

const (
	portrait  orientation = "portrait"
	landscape orientation = "landscape"
)

// column is one column of a report's table: its heading and its width in characters.
type column struct {
	label string
	width float64 //nolint:forbidigo // a width in characters, not money.
}

// reportSheet streams one report into a workbook of a single sheet: its header, an empty
// row, then the table.
type reportSheet struct {
	file   *excelize.File
	stream *excelize.StreamWriter
	row    int
	// Style ids.
	money, date, bold int
	// currency is the Base Currency the amounts are in.
	currency finance.Currency
}

// reportHeader is what heads every exported report, the kop in spec Ekspor Excel.
type reportHeader struct {
	company core.CompanySettings
	title   string
	// period is the range or the date, in words.
	period     string
	costCenter *core.CostCenterRef
	// filters say what a list was narrowed to, a line each.
	filters   []string
	printedAt time.Time
	printedBy string
}

func (h reportHeader) lines() []string {
	lines := []string{h.company.LegalName, "NPWP " + h.company.NPWP, h.title, h.period, currencyNote(h.company.BaseCurrencyCode)}
	lines = append(lines, h.filters...)
	if h.costCenter != nil {
		lines = append(lines, "Pusat Biaya "+h.costCenter.Code+" "+h.costCenter.Name)
	}
	return append(lines, "Dicetak "+dateLabel(h.printedAt)+h.printedAt.Format(" 15:04")+" oleh "+h.printedBy)
}

// currencyNote names the currency of the report's amounts, as an Indonesian financial
// statement does under its title: "(Dinyatakan dalam Rupiah)".
func currencyNote(code string) string {
	name := code
	if code == "IDR" {
		name = "Rupiah"
	}
	return "(Dinyatakan dalam " + name + ")"
}

// rowsTaken counts the rows of the header and of the empty row after it.
func (h reportHeader) rowsTaken() int {
	return len(h.lines()) + 1
}

// newReportSheet starts a workbook whose one sheet is named sheetName, writes header, and
// heads the table with columns. The sheet prints on A4 in layout, one page wide, with the
// table's heading row repeated on every page.
func newReportSheet(sheetName string, header reportHeader, columns []column, layout orientation) (*reportSheet, error) {
	f := excelize.NewFile()
	if err := f.SetSheetName(f.GetSheetName(0), sheetName); err != nil {
		return nil, fmt.Errorf("name sheet: %w", err)
	}
	// A Pos sits above the Accounts folded under it.
	if err := f.SetSheetProps(sheetName, &excelize.SheetPropsOptions{OutlineSummaryBelow: new(false), FitToPage: new(true)}); err != nil {
		return nil, fmt.Errorf("set sheet properties: %w", err)
	}
	if err := f.SetPageLayout(sheetName, &excelize.PageLayoutOptions{
		Size: new(a4), Orientation: new(string(layout)), FitToWidth: new(1), FitToHeight: new(0),
	}); err != nil {
		return nil, fmt.Errorf("lay out the printed page: %w", err)
	}
	heading := header.rowsTaken() + 1
	if err := f.SetDefinedName(&excelize.DefinedName{
		Name:     "_xlnm.Print_Titles",
		RefersTo: fmt.Sprintf("'%s'!$%d:$%d", sheetName, heading, heading),
		Scope:    sheetName,
	}); err != nil {
		return nil, fmt.Errorf("repeat the heading row: %w", err)
	}
	stream, err := f.NewStreamWriter(sheetName)
	if err != nil {
		return nil, fmt.Errorf("start sheet: %w", err)
	}
	currency, err := finance.CurrencyOf(header.company.BaseCurrencyCode)
	if err != nil {
		return nil, err
	}
	s := &reportSheet{file: f, stream: stream, currency: currency}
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
	labels := make([]string, 0, len(columns))
	for i, c := range columns {
		if err := stream.SetColWidth(i+1, i+1, c.width); err != nil {
			return nil, fmt.Errorf("size column %d: %w", i+1, err)
		}
		labels = append(labels, c.label)
	}
	for i, line := range header.lines() {
		style := 0
		// The company and the title stand out.
		if i == 0 || i == 2 {
			style = s.bold
		}
		if err := s.write([]any{excelize.Cell{StyleID: style, Value: line}}); err != nil {
			return nil, err
		}
	}
	s.row++
	if err := s.write(labelCells(labels...), excelize.RowOpts{StyleID: s.bold}); err != nil {
		return nil, err
	}
	return s, nil
}

// write puts cells on the next row; a nil cell stays empty.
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

func labelCells(labels ...string) []any {
	cells := make([]any, 0, len(labels))
	for _, l := range labels {
		cells = append(cells, l)
	}
	return cells
}

// moneyCell holds d as Excel holds every number: a double, which excelize writes with at most
// 15 significant digits. The streaming writer takes no other numeric form, so this is the one
// place money becomes a float, and only when that double writes back as exactly d; otherwise
// the export is refused rather than rounded.
func (s *reportSheet) moneyCell(d decimal.Decimal) (excelize.Cell, error) {
	f, _ := d.Float64()
	if significantDigits(d) > excelDigits || !decimal.NewFromFloat(f).Equal(d) {
		return excelize.Cell{}, &core.ValidationError{Fields: []core.FieldError{{
			Message: fmt.Sprintf("nilai %s melebihi %d digit yang dapat ditampung Excel", s.currency.Format(d), excelDigits),
		}}}
	}
	return excelize.Cell{StyleID: s.money, Value: f}, nil
}

// significantDigits counts d's digits, leading and trailing zeros aside.
func significantDigits(d decimal.Decimal) int {
	digits := strings.TrimRight(strings.TrimLeft(d.Abs().Coefficient().String(), "0"), "0")
	return max(len(digits), 1)
}

func (s *reportSheet) dateCell(t time.Time) excelize.Cell {
	return excelize.Cell{StyleID: s.date, Value: t}
}

// rangeFilename names the file of report over r: `<report>_<from>_<to>.xlsx`.
func rangeFilename(report string, r finance.ReportRange) string {
	return fmt.Sprintf("%s_%s_%s.xlsx", report, r.From.Format(time.DateOnly), r.To.Format(time.DateOnly))
}

// asOfFilename names the file of report on day: `<report>_<day>.xlsx`.
func asOfFilename(report string, day time.Time) string {
	return report + "_" + day.Format(time.DateOnly) + ".xlsx"
}

// finish ends the sheet and answers with the workbook as an attachment named filename.
func (s *reportSheet) finish(filename string) (gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse, error) {
	var none gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse
	defer func() { _ = s.file.Close() }()
	if err := s.stream.Flush(); err != nil {
		return none, fmt.Errorf("finish sheet: %w", err)
	}
	book, err := s.file.WriteToBuffer()
	if err != nil {
		return none, fmt.Errorf("write workbook: %w", err)
	}
	return gen.ReportExportApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		Body:          bytes.NewReader(book.Bytes()),
		Headers:       gen.ReportExportResponseHeaders{ContentDisposition: mime.FormatMediaType("attachment", map[string]string{"filename": filename})},
		ContentLength: int64(book.Len()),
	}, nil
}

var monthNames = [...]string{
	"Januari", "Februari", "Maret", "April", "Mei", "Juni",
	"Juli", "Agustus", "September", "Oktober", "November", "Desember",
}

// monthLabel is "Maret 2026".
func monthLabel(t time.Time) string {
	return fmt.Sprintf("%s %d", monthNames[t.Month()-1], t.Year())
}

// dateLabel is "1 Maret 2026".
func dateLabel(t time.Time) string {
	return fmt.Sprintf("%d %s %d", t.Day(), monthNames[t.Month()-1], t.Year())
}

// rangeLabel is "1 Maret 2026 s.d. 31 Maret 2026".
func rangeLabel(r finance.ReportRange) string {
	return dateLabel(r.From) + " s.d. " + dateLabel(r.To)
}

func sideLabel(side finance.JournalSide) string {
	switch side {
	case finance.JournalSideDebit:
		return "Debit"
	case finance.JournalSideCredit:
		return "Kredit"
	}
	return ""
}
