package httpserver_test

import (
	"bytes"
	"fmt"
	"mime"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// workbook is an exported report as a reader of it sees it.
type workbook struct {
	file     *excelize.File
	sheet    string
	filename string
}

// mustExport downloads an export and opens it, failing unless it is an xlsx attachment.
func mustExport(t *testing.T, baseURL string, cookie *http.Cookie, path string) workbook {
	t.Helper()
	res := getReport(t, baseURL, cookie, path)
	if res.status != http.StatusOK {
		t.Fatalf("export %s: status %d body %s, want 200", path, res.status, res.body)
	}
	return openWorkbook(t, path, res)
}

// openWorkbook reads the file of an export answer, failing unless it is an xlsx attachment.
func openWorkbook(t *testing.T, path string, res response) workbook {
	t.Helper()
	if got := res.header.Get("Content-Type"); got != xlsxType {
		t.Errorf("export %s: Content-Type %q, want %q", path, got, xlsxType)
	}
	disposition, params, err := mime.ParseMediaType(res.header.Get("Content-Disposition"))
	if err != nil || disposition != "attachment" {
		t.Errorf("export %s: Content-Disposition %q (%v), want an attachment", path, res.header.Get("Content-Disposition"), err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(res.body))
	if err != nil {
		t.Fatalf("open export %s: %v", path, err)
	}
	t.Cleanup(func() { _ = f.Close() })
	return workbook{file: f, sheet: f.GetSheetName(0), filename: params["filename"]}
}

// rows are the cells as Excel shows them, number formats applied.
func (w workbook) rows(t *testing.T) [][]string {
	t.Helper()
	rows, err := w.file.GetRows(w.sheet)
	if err != nil {
		t.Fatalf("read rows: %v", err)
	}
	return rows
}

// kop is the heading above the table: every row before the first empty one.
func (w workbook) kop(t *testing.T) []string {
	t.Helper()
	var lines []string
	for _, row := range w.rows(t) {
		if len(row) == 0 {
			break
		}
		lines = append(lines, strings.Join(row, " | "))
	}
	return lines
}

// table is every row after the kop, its cells joined.
func (w workbook) table(t *testing.T) []string {
	t.Helper()
	rows := w.rows(t)
	start := slices.IndexFunc(rows, func(r []string) bool { return len(r) == 0 })
	var lines []string
	for _, row := range rows[start+1:] {
		lines = append(lines, strings.Join(row, " | "))
	}
	return lines
}

// number says what cell holds, as stored, and fails unless it is a number with the
// accounting format.
func (w workbook) number(t *testing.T, cell string) string {
	t.Helper()
	kind, err := w.file.GetCellType(w.sheet, cell)
	if err != nil || (kind != excelize.CellTypeUnset && kind != excelize.CellTypeNumber) {
		t.Errorf("cell %s has type %v (%v), want a number", cell, kind, err)
	}
	styleID, err := w.file.GetCellStyle(w.sheet, cell)
	if err != nil {
		t.Fatalf("style of %s: %v", cell, err)
	}
	style, err := w.file.GetStyle(styleID)
	if err != nil {
		t.Fatalf("read style %d: %v", styleID, err)
	}
	if style.CustomNumFmt == nil || *style.CustomNumFmt != "#,##0.00;(#,##0.00)" {
		t.Errorf("cell %s number format = %v, want thousands, two decimals and negatives in parentheses", cell, style.CustomNumFmt)
	}
	raw, err := w.file.GetCellValue(w.sheet, cell, excelize.Options{RawCellValue: true})
	if err != nil {
		t.Fatalf("read %s: %v", cell, err)
	}
	return raw
}

// checkKop compares the kop, whose printing time it cannot know: only that line's start and
// its User are checked.
func checkKop(t *testing.T, got []string, want []string, printedBy string) {
	t.Helper()
	if len(got) != len(want)+1 {
		t.Fatalf("kop =\n%s\nwant\n%s\nplus the printing line", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if !slices.Equal(got[:len(want)], want) {
		t.Errorf("kop =\n%s\nwant\n%s", strings.Join(got[:len(want)], "\n"), strings.Join(want, "\n"))
	}
	printed := got[len(want)]
	if !strings.HasPrefix(printed, "Dicetak ") || !strings.HasSuffix(printed, " oleh "+printedBy) {
		t.Errorf("printing line = %q, want Dicetak <time> oleh %s", printed, printedBy)
	}
}

func TestTheTrialBalanceExportsToExcelWithAKopAndNumericCells(t *testing.T) {
	b := newPostedBooks(t)
	grantUser(t, b.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"journal_entry.read"}})
	srv := b.srv
	reader := loginAs(t, srv.URL, "akuntan@jsm.co.id")

	book := mustExport(t, srv.URL, reader, "trial-balance/export?date_from=2026-03-01&date_to=2026-03-31")

	book.checkPrintLayout(t, "landscape")
	if book.filename != "Neraca-Saldo_2026-03-01_2026-03-31.xlsx" {
		t.Errorf("filename = %q, want Neraca-Saldo_2026-03-01_2026-03-31.xlsx", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Neraca Saldo",
		"1 Maret 2026 s.d. 31 Maret 2026",
		"(Dinyatakan dalam Rupiah)",
	}, "akuntan@jsm.co.id")
	want := []string{
		"Kode Akun | Nama Akun | Saldo Awal Debit | Saldo Awal Kredit | Mutasi Debit | Mutasi Kredit | Saldo Akhir Debit | Saldo Akhir Kredit",
		"1101 | Kas | 12,500,000.50 | 0.00 | 0.00 | 4,000,000.00 | 8,500,000.50 | 0.00",
		"3101 | Ekuitas Saldo Awal | 0.00 | 10,000,000.00 | 0.00 | 0.00 | 0.00 | 10,000,000.00",
		"4101 | Pendapatan Jasa | 0.00 | 2,500,000.50 | 0.00 | 0.00 | 0.00 | 2,500,000.50",
		"6101 | Beban Gaji | 0.00 | 0.00 | 3,000,000.00 | 0.00 | 3,000,000.00 | 0.00",
		"6201 | Beban Sewa | 0.00 | 0.00 | 1,000,000.00 | 0.00 | 1,000,000.00 | 0.00",
		" | Total | 12,500,000.50 | 12,500,000.50 | 4,000,000.00 | 4,000,000.00 | 12,500,000.50 | 12,500,000.50",
	}
	if got := book.table(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	// 1101's opening Debit, written as the exact decimal.
	if got := book.number(t, "C9"); got != "12500000.5" {
		t.Errorf("C9 = %q, want 12500000.5", got)
	}
}

func TestTheGeneralLedgerExportsEveryLineOfTheRange(t *testing.T) {
	b := newPostedBooks(t)
	grantUser(t, b.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"journal_entry.read"}})
	srv := b.srv
	admin := b.admin
	// More lines than the largest page the screen asks for.
	const transfers = 205
	lines := []map[string]any{line(b.cash, "CREDIT", fmt.Sprint(transfers))}
	for range transfers {
		lines = append(lines, line(b.bank, "DEBIT", "1"))
	}
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-25", "Setor ke bank", lines...)))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, draft.ID, draft.Version)
	reader := loginAs(t, srv.URL, "akuntan@jsm.co.id")

	rent := mustExport(t, srv.URL, reader, "general-ledger/export?account_id="+b.rent.ID+"&date_from=2026-01-01&date_to=2026-12-31&cost_center_id="+b.bpo.ID)

	rent.checkPrintLayout(t, "landscape")
	if rent.filename != "Buku-Besar_2026-01-01_2026-12-31.xlsx" {
		t.Errorf("filename = %q, want Buku-Besar_2026-01-01_2026-12-31.xlsx", rent.filename)
	}
	checkKop(t, rent.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Buku Besar 6201 Beban Sewa",
		"1 Januari 2026 s.d. 31 Desember 2026",
		"(Dinyatakan dalam Rupiah)",
		"Pusat Biaya BPO Business Process Outsourcing",
	}, "akuntan@jsm.co.id")
	want := []string{
		"Tanggal | Nomor | Keterangan | Memo | Pusat Biaya | Debit | Kredit | Saldo | Posisi",
		" |  | Saldo Awal |  |  |  |  | 0.00",
		"05-03-2026 | JV/2026/03/0001 | Sewa Maret | Sewa kantor | BPO | 1,000,000.00 |  | 1,000,000.00 | Debit",
		" |  | Saldo Akhir |  |  | 1,000,000.00 | 0.00 | 1,000,000.00 | Debit",
	}
	if got := rent.table(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if got := rent.number(t, "F11"); got != "1000000" {
		t.Errorf("F11 = %q, want 1000000", got)
	}

	cash := mustExport(t, srv.URL, reader, "general-ledger/export?account_id="+b.cash.ID+"&date_from=2026-03-01&date_to=2026-03-31")
	table := cash.table(t)
	if got := table[len(table)-1]; got != " |  | Saldo Akhir |  |  | 0.00 | 4,000,205.00 | 8,499,795.50 | Debit" {
		t.Errorf("cash closing row = %q", got)
	}
	bank := mustExport(t, srv.URL, reader, "general-ledger/export?account_id="+b.bank.ID+"&date_from=2026-03-01&date_to=2026-03-31")
	table = bank.table(t)
	// The header, the opening row, every line, and the closing row.
	if len(table) != transfers+3 || table[len(table)-1] != " |  | Saldo Akhir |  |  | 205.00 | 0.00 | 205.00 | Debit" {
		t.Errorf("bank ledger has %d rows ending %q, want %d ending at 205.00 Debit", len(table), table[len(table)-1], transfers+3)
	}
}

func TestExportsRejectWhatTheirReportRejects(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	assets := w.createAssetsHeader(t)

	for _, path := range []string{
		"trial-balance/export?date_from=2026-03-31&date_to=2026-03-01",
		"general-ledger/export?account_id=" + assets.ID + "&date_from=2026-03-01&date_to=2026-03-31",
	} {
		if res := getReport(t, srv.URL, admin, path); res.status != http.StatusUnprocessableEntity || res.problemCode(t) != "VALIDATION_FAILED" {
			t.Errorf("%s: status %d body %s, want 422", path, res.status, res.body)
		}
	}
}

// checkPrintLayout checks that the sheet prints on A4 in orientation, one page wide, with the
// table's heading row repeated on every page.
func (w workbook) checkPrintLayout(t *testing.T, orientation string) {
	t.Helper()
	layout, err := w.file.GetPageLayout(w.sheet)
	if err != nil {
		t.Fatalf("read page layout: %v", err)
	}
	const a4 = 9
	if layout.Size == nil || *layout.Size != a4 || layout.Orientation == nil || *layout.Orientation != orientation {
		t.Errorf("paper %v orientation %v, want A4 (%d) %s", deref(layout.Size), deref(layout.Orientation), a4, orientation)
	}
	if layout.FitToWidth == nil || *layout.FitToWidth != 1 || layout.FitToHeight == nil || *layout.FitToHeight != 0 {
		t.Errorf("fit to %v wide by %v tall, want 1 wide and as tall as needed", deref(layout.FitToWidth), deref(layout.FitToHeight))
	}
	if props, err := w.file.GetSheetProps(w.sheet); err != nil || props.FitToPage == nil || !*props.FitToPage {
		t.Errorf("fit to page = %v (%v), want true", props.FitToPage, err)
	}
	heading := len(w.kop(t)) + 2
	want := fmt.Sprintf("'%s'!$%d:$%d", w.sheet, heading, heading)
	names := w.file.GetDefinedName()
	if !slices.ContainsFunc(names, func(n excelize.DefinedName) bool {
		return n.Name == "_xlnm.Print_Titles" && n.Scope == w.sheet && n.RefersTo == want
	}) {
		t.Errorf("defined names %+v, want _xlnm.Print_Titles of %s refers to %s", names, w.sheet, want)
	}
}

func deref[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}
