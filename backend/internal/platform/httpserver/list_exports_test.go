package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"
	"github.com/xuri/excelize/v2"
)

// wantExport fails unless the Excel of a list says what the list does: the same documents in the
// same order and, where the list has a foot, its Total. A paged query is left alone, since an
// export reads every page.
func wantExport(t *testing.T, baseURL string, cookie *http.Cookie, path, query, codes string, posted listSummary) {
	t.Helper()
	if strings.Contains(query, "page") {
		return
	}
	book := mustExportList(t, baseURL, cookie, path, query)
	rows := book.tableRows(t)
	var got []string
	var total []string
	for _, row := range rows[1:] {
		if row[0] == "Total" {
			total = row
			continue
		}
		got = append(got, row[0])
	}
	if joined := strings.Join(got, " "); joined != codes {
		t.Errorf("export %s%s = %q, want %q as the list", path, query, joined, codes)
	}
	// Jurnal Umum adds nothing up at its foot.
	if strings.HasSuffix(path, "/manual-journals") {
		if total != nil {
			t.Errorf("export %s%s has a Total row %v, want none as the list", path, query, total)
		}
		return
	}
	if total == nil {
		t.Fatalf("export %s%s has no Total row", path, query)
	}
	amounts := []string{}
	for _, cell := range total[2:] {
		if d, err := decimal.NewFromString(cell); err == nil {
			amounts = append(amounts, d.String())
		}
	}
	want := []string{decimal.RequireFromString(zeroed(posted.Posted.Total)).String()}
	if len(amounts) > 1 {
		want = append(want, decimal.RequireFromString(zeroed(posted.Posted.Outstanding)).String())
	}
	if !slices.Equal(amounts, want) {
		t.Errorf("export %s%s Total = %v, want %v as the foot of the list", path, query, amounts, want)
	}
}

func zeroed(amount string) string {
	if amount == "" {
		return "0"
	}
	return amount
}

func mustExportList(t *testing.T, baseURL string, cookie *http.Cookie, path, query string) workbook {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+path+"/export"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("export %s%s: status %d body %s, want 200", path, query, res.status, res.body)
	}
	return openWorkbook(t, path, res)
}

// tableRows is the table of an export as stored: the heading, then a row per document and the Total,
// the numbers without their format.
func (w workbook) tableRows(t *testing.T) [][]string {
	t.Helper()
	rows, err := w.file.GetRows(w.sheet, excelize.Options{RawCellValue: true})
	if err != nil {
		t.Fatalf("read rows: %v", err)
	}
	start := slices.IndexFunc(rows, func(r []string) bool { return len(r) == 0 })
	return rows[start+1:]
}

var documentLists = []string{
	"manual-journals", "sales-invoices", "customer-deposits", "opening-payables", "opening-receivables",
	"cash-disbursements", "cash-receipts", "cash-transfers", "customer-payments", "credit-notes",
	"customer-refunds", "ap-bills", "vendor-deposits", "vendor-payments",
}

func TestEveryDocumentListExportsWithItsReadPermissionOnly(t *testing.T) {
	w := listWorld(t)
	grantUser(t, w.Pool, "tamu@jsm.co.id", map[string][]string{"Tamu": {"company_settings.read"}})
	guest := loginAs(t, w.srv.URL, "tamu@jsm.co.id")

	for _, list := range documentLists {
		path := w.srv.URL + "/api/v1/" + list + "/export"
		if res := call(t, http.MethodGet, path, nil, guest); res.status != http.StatusForbidden {
			t.Errorf("export %s without its permission: status %d, want 403", list, res.status)
		}
		if res := call(t, http.MethodGet, path, nil); res.status != http.StatusUnauthorized {
			t.Errorf("export %s signed out: status %d, want 401", list, res.status)
		}
		book := mustExportList(t, w.srv.URL, w.admin, "/api/v1/"+list, "")
		if rows := book.tableRows(t); len(rows) < 1 || rows[0][0] == "" {
			t.Errorf("export %s: table %v, want at least its heading", list, rows)
		}
	}
}

func TestTheInvoiceListExportHeadsItsFiltersAndKeepsTextFromBecomingAFormula(t *testing.T) {
	w := listWorld(t)
	odd := customerBody("BUDI")
	odd["name"] = "=1+2"
	budi := createCustomer(t, w.srv.URL, w.admin, odd).ID
	draft := w.draftInvoice(t, budi, "2026-03-20", "2026-04-19", "500000")
	posted := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "120000000", &w.ppn))

	book := mustExportList(t, w.srv.URL, w.admin, "/api/v1/sales-invoices",
		"?invoice_date_from=2026-03-01&invoice_date_to=2026-03-31&due_date_to=2026-05-31&customer_id="+budi)

	if want := "Faktur-Penjualan_" + time.Now().Format(time.DateOnly) + ".xlsx"; book.filename != want {
		t.Errorf("filename = %q, want %q", book.filename, want)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Faktur Penjualan",
		"Tanggal faktur 1 Maret 2026 s.d. 31 Maret 2026",
		"(Dinyatakan dalam Rupiah)",
		"Jatuh tempo: sampai 31 Mei 2026",
		"Pelanggan: =1+2",
	}, "Administrator JSM")
	rows := book.tableRows(t)
	if want := []string{"Kode", "Pelanggan", "Tanggal", "Jatuh tempo", "Status", "Faktur Pajak", "Total", "Sisa"}; !slices.Equal(rows[0], want) {
		t.Errorf("heading = %v, want %v", rows[0], want)
	}
	row := rows[1]
	if row[0] != draft.DraftCode || row[1] != "=1+2" || row[4] != "Draf" {
		t.Errorf("row = %v, want the draft of the Customer", row)
	}
	// Every cell the User typed stays text: no formula anywhere in the sheet.
	sheet, err := book.file.GetRows(book.sheet)
	if err != nil {
		t.Fatal(err)
	}
	for r, cells := range sheet {
		for c := range cells {
			cell, _ := excelize.CoordinatesToCellName(c+1, r+1)
			if formula, _ := book.file.GetCellFormula(book.sheet, cell); formula != "" {
				t.Errorf("cell %s holds the formula %q", cell, formula)
			}
		}
	}

	// Dates are dates, not text.
	all := mustExportList(t, w.srv.URL, w.admin, "/api/v1/sales-invoices", "")
	posting := all.tableRows(t)
	index := slices.IndexFunc(posting, func(r []string) bool { return r[0] == valueOf(posted.Number) })
	if index < 0 {
		t.Fatalf("export has no %s: %v", valueOf(posted.Number), posting)
	}
	if serial := posting[index][2]; serial != "46091" {
		t.Errorf("Tanggal = %q, want the Excel serial 46091 of 10 March 2026", serial)
	}
	if posting[index][4] != "Belum lunas" || posting[index][5] != "Belum dicatat" {
		t.Errorf("status and Faktur Pajak = %q %q, want Belum lunas, Belum dicatat", posting[index][4], posting[index][5])
	}
	if last := posting[len(posting)-1]; last[0] != "Total" || last[1] != "1 faktur diposting" {
		t.Errorf("last row = %v, want the Total of 1 faktur diposting", last)
	}
}

func TestAnExportOfOnesOwnReturnedDocumentsSaysSoInItsKop(t *testing.T) {
	w := listWorld(t)

	book := mustExportList(t, w.srv.URL, w.admin, "/api/v1/sales-invoices", "?mine=true&returned=true")

	kop := book.kop(t)
	for _, line := range []string{"Dibuat oleh: saya", "Hanya Draf yang dikembalikan"} {
		if !slices.Contains(kop, line) {
			t.Errorf("kop = %q, want the line %q", kop, line)
		}
	}
}

func TestExportingTheChosenDocumentsKeepsOnlyThoseAndAddsThemUp(t *testing.T) {
	w := listWorld(t)
	first := w.draftInvoice(t, w.sinar.ID, "2026-03-20", "2026-04-19", "500000")
	w.draftInvoice(t, w.sinar.ID, "2026-03-21", "2026-04-19", "900000")
	third := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "120000000", &w.ppn))
	chosen := "?ids=" + first.ID + "&ids=" + third.ID

	book := mustExportList(t, w.srv.URL, w.admin, "/api/v1/sales-invoices", chosen)

	if !slices.Contains(book.kop(t), "2 faktur dipilih") {
		t.Errorf("kop = %v, want it to say 2 faktur dipilih", book.kop(t))
	}
	rows := book.tableRows(t)
	if len(rows) != 4 {
		t.Fatalf("table = %v, want the heading, 2 faktur and the Total", rows)
	}
	codes := []string{rows[1][0], rows[2][0]}
	if want := []string{first.DraftCode, valueOf(third.Number)}; !slices.Equal(codes, want) {
		t.Errorf("chosen = %v, want %v in the order of the list", codes, want)
	}
	if total := rows[3]; total[0] != "Total" || total[1] != "2 faktur dipilih" || total[6] != "133700000" {
		t.Errorf("Total row = %v, want 133700000 of 2 faktur", total)
	}

	// One the filters no longer keep is not left out silently.
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/export"+chosen+"&queue=SUBMITTED", nil, w.admin)
	if res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), "muat ulang") {
		t.Errorf("export of a document the filters drop: %d %s, want 422 that asks to reload", res.status, res.body)
	}
}

func TestAnExportOfMoreThanTenThousandRowsAsksForNarrowerDates(t *testing.T) {
	w := listWorld(t)
	_, err := w.Pool.Exec(context.Background(), `
		INSERT INTO fin_manual_journals (draft_code, journal_date, description, currency_code, exchange_rate,
			created_at, created_by_user_id, updated_at, updated_by_user_id)
		SELECT 'DRAFT-' || n, DATE '2026-03-01' + (n % 2), 'Banyak', 'IDR', 1, now(), u.id, now(), u.id
		FROM generate_series(1, 10001) n CROSS JOIN (SELECT id FROM core_users WHERE email = $1) u`, adminEmail)
	if err != nil {
		t.Fatalf("seed journals: %v", err)
	}

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/manual-journals/export", nil, w.admin)
	if res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), "10.001") ||
		!strings.Contains(string(res.body), "Persempit") {
		t.Errorf("export of 10001 journals: %d %s, want 422 naming the count and asking to narrow the dates", res.status, res.body)
	}
	// Narrowed, they fit.
	book := mustExportList(t, w.srv.URL, w.admin, "/api/v1/manual-journals", "?date_from=2026-03-02&date_to=2026-03-02")
	if rows := book.tableRows(t); len(rows) != 1+5001 {
		t.Errorf("narrowed export has %d rows, want the heading and 5001", len(rows))
	}
}
