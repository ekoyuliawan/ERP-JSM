package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

// outline is the table as a reader folds it: each row's cells joined, indented by its outline
// level, so an Akun under its Pos reads "  4101 …".
func (w workbook) outline(t *testing.T) []string {
	t.Helper()
	rows := w.rows(t)
	start := slices.IndexFunc(rows, func(r []string) bool { return len(r) == 0 })
	var lines []string
	for i, row := range rows[start+1:] {
		level, err := w.file.GetRowOutlineLevel(w.sheet, start+2+i)
		if err != nil {
			t.Fatalf("outline level of row %d: %v", start+2+i, err)
		}
		lines = append(lines, strings.Repeat("  ", int(level))+strings.Join(row, " | "))
	}
	return lines
}

func TestTheProfitAndLossExportsItsLinesFoldedUnderTheirReportLines(t *testing.T) {
	b := newWorld(t, apptest.FromYear(2025))
	srv, admin := b.srv, b.admin
	postProfitAndLossBooks(t, b)

	book := mustExport(t, srv.URL, admin, "profit-and-loss/export?date_from=2026-01-01&date_to=2026-03-31&compare=true")

	book.checkPrintLayout(t, "portrait")
	if book.filename != "Laporan-Laba-Rugi_2026-01-01_2026-03-31.xlsx" {
		t.Errorf("filename = %q", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur", "NPWP 0123456789012345", "Laporan Laba Rugi", "1 Januari 2026 s.d. 31 Maret 2026", "(Dinyatakan dalam Rupiah)",
	}, adminEmail)
	want := []string{
		"Pos / Akun | 1 Januari 2026 s.d. 31 Maret 2026 | 1 Januari 2025 s.d. 31 Maret 2025",
		"Pendapatan | 10,000,000.00 | 8,000,000.00",
		"  4101 Pendapatan Jasa | 10,000,000.00 | 8,000,000.00",
		"Beban pokok pendapatan | 4,000,000.00 | 0.00",
		"  5101 Beban Pokok Jasa | 4,000,000.00 | 0.00",
		"Laba (Rugi) Bruto | 6,000,000.00 | 8,000,000.00",
		"Beban penjualan | 500,000.25 | 0.00",
		"  6301 Beban Iklan | 500,000.25 | 0.00",
		"Beban umum dan administrasi | 2,000,000.00 | 3,000,000.00",
		"  6101 Beban Gaji | 2,000,000.00 | 3,000,000.00",
		"Laba (Rugi) Usaha | 3,499,999.75 | 5,000,000.00",
		"Pendapatan lain-lain | 100,000.00 | 0.00",
		"  4901 Pendapatan Bunga | 100,000.00 | 0.00",
		"Beban keuangan | 50,000.00 | 0.00",
		"  7101 Beban Bank | 50,000.00 | 0.00",
		"Pendapatan belum dipetakan | 300,000.00 | 0.00",
		"  4999 Pendapatan Lama | 300,000.00 | 0.00",
		"Laba (Rugi) Sebelum Pajak | 3,849,999.75 | 5,000,000.00",
		"Beban pajak penghasilan | 900,000.00 | 0.00",
		"  8101 Beban Pajak Penghasilan | 900,000.00 | 0.00",
		"Laba (Rugi) Bersih | 2,949,999.75 | 5,000,000.00",
	}
	if got := book.outline(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if props, err := book.file.GetSheetProps(book.sheet); err != nil || props.OutlineSummaryBelow == nil || *props.OutlineSummaryBelow {
		t.Errorf("outline summary below = %v (%v), want false: a Pos folds the Accounts under it", props.OutlineSummaryBelow, err)
	}
	// Laba (Rugi) Bersih, the 20th row under the heading on row 8, as the exact decimal.
	if got := book.number(t, "B28"); got != "2949999.75" {
		t.Errorf("B28 = %q, want 2949999.75", got)
	}

	bpo := mustExport(t, srv.URL, admin, "profit-and-loss/export?date_from=2026-01-01&date_to=2026-03-31&cost_center_id="+b.bpo.ID)
	checkKop(t, bpo.kop(t), []string{
		"PT Jaya Sentosa Makmur", "NPWP 0123456789012345", "Laporan Laba Rugi", "1 Januari 2026 s.d. 31 Maret 2026", "(Dinyatakan dalam Rupiah)",
		"Pusat Biaya BPO Business Process Outsourcing",
	}, adminEmail)
	table := bpo.outline(t)
	if table[0] != "Pos / Akun | 1 Januari 2026 s.d. 31 Maret 2026" || table[len(table)-1] != "Laba (Rugi) Bersih | 1,500,000.00" {
		t.Errorf("BPO table starts %q and ends %q, want one column ending at 1,500,000.00", table[0], table[len(table)-1])
	}
}

func TestTheBalanceSheetExportsItsGroupsSubtotalsAndTotals(t *testing.T) {
	books := newWorld(t, balanceSheetYears, balanceSheetMappings)
	srv, admin := books.srv, books.admin
	postBalanceSheetBooks(t, books)

	if res := getReport(t, srv.URL, admin, "balance-sheet/export?as_of=2027-03-31"); res.status != http.StatusConflict ||
		res.problemCode(t) != "ACCOUNT_MAPPING_MISSING" {
		t.Errorf("without Laba Ditahan: status %d body %s, want 409 ACCOUNT_MAPPING_MISSING", res.status, res.body)
	}
	mapAccount(t, srv.URL, admin, "RETAINED_EARNINGS", books.retained.ID, 0)

	book := mustExport(t, srv.URL, admin, "balance-sheet/export?as_of=2027-03-31&compare=true")

	book.checkPrintLayout(t, "portrait")
	if book.filename != "Neraca_2027-03-31.xlsx" {
		t.Errorf("filename = %q, want Neraca_2027-03-31.xlsx", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur", "NPWP 0123456789012345", "Neraca", "Per 31 Maret 2027", "(Dinyatakan dalam Rupiah)",
	}, adminEmail)
	want := []string{
		"Pos / Akun | 31 Maret 2027 | 31 Desember 2026",
		"Aset Lancar",
		"Kas dan setara kas | 78,499,999.50 | 76,000,000.00",
		"  1101 Kas | 78,499,999.50 | 76,000,000.00",
		"Piutang usaha | 20,000,000.00 | 20,000,000.00",
		"  1201 Piutang Usaha | 20,000,000.00 | 20,000,000.00",
		"Jumlah Aset Lancar | 98,499,999.50 | 96,000,000.00",
		"Aset Tidak Lancar",
		"Aset tetap | 12,000,000.00 | 12,000,000.00",
		"  1501 Peralatan | 12,000,000.00 | 12,000,000.00",
		"Jumlah Aset Tidak Lancar | 12,000,000.00 | 12,000,000.00",
		"Aset belum dipetakan | 1,000,000.00 | 1,000,000.00",
		"  1999 Aset Lama | 1,000,000.00 | 1,000,000.00",
		"Total Aset | 111,499,999.50 | 109,000,000.00",
		"Liabilitas Jangka Pendek",
		"Utang usaha | 12,000,000.00 | 12,000,000.00",
		"  2201 Utang Usaha | 12,000,000.00 | 12,000,000.00",
		"Jumlah Liabilitas Jangka Pendek | 12,000,000.00 | 12,000,000.00",
		"Liabilitas Jangka Panjang",
		"Pinjaman jangka panjang | 30,000,000.00 | 30,000,000.00",
		"  2501 Pinjaman Bank | 30,000,000.00 | 30,000,000.00",
		"Jumlah Liabilitas Jangka Panjang | 30,000,000.00 | 30,000,000.00",
		"Ekuitas",
		"Modal saham | 50,000,000.00 | 50,000,000.00",
		"  3101 Modal Disetor | 50,000,000.00 | 50,000,000.00",
		"Saldo laba | 17,000,000.00 | 12,000,000.00",
		"  3201 Laba Ditahan | 17,000,000.00 | 12,000,000.00",
		"Laba Tahun Berjalan | 2,499,999.50 | 5,000,000.00",
		"Jumlah Ekuitas | 69,499,999.50 | 67,000,000.00",
		"Total Liabilitas dan Ekuitas | 111,499,999.50 | 109,000,000.00",
	}
	if got := book.outline(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	// Total Liabilitas dan Ekuitas, the 29th row under the heading on row 8, as the exact decimal.
	if got := book.number(t, "B37"); got != "111499999.5" {
		t.Errorf("B37 = %q, want 111499999.5", got)
	}
}

func TestStatementExportsNeedFinancialReportRead(t *testing.T) {
	in := newInstance(t)
	pool := in.Pool
	grantUser(t, pool, "pembukuan@jsm.co.id", map[string][]string{"Pembukuan": {"journal_entry.read"}})
	srv := in.srv
	reader := loginAs(t, srv.URL, "pembukuan@jsm.co.id")

	for _, path := range []string{
		"profit-and-loss/export?date_from=2026-01-01&date_to=2026-03-31",
		"balance-sheet/export?as_of=2026-03-31",
	} {
		if res := getReport(t, srv.URL, reader, path); res.status != http.StatusForbidden {
			t.Errorf("%s with journal_entry.read only: status %d, want 403", path, res.status)
		}
	}
}
