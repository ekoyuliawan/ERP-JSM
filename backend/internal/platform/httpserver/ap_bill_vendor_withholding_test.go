package httpserver_test

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

// The PPh 23 AP Bills withhold and the Bukti Potong Vendor recorded for them (spec #436).
type vendorWithholdingPage struct {
	Items []struct {
		APBillID          string  `json:"ap_bill_id"`
		Kind              string  `json:"kind"`
		BillNumber        string  `json:"bill_number"`
		Vendor            ref     `json:"vendor"`
		NPWP              *string `json:"npwp"`
		PostingDate       string  `json:"posting_date"`
		Base              string  `json:"base"`
		PPh23             string  `json:"pph23"`
		CertificateNumber *string `json:"certificate_number"`
		CertificateDate   *string `json:"certificate_date"`
	} `json:"items"`
	Total      int    `json:"total"`
	TotalBase  string `json:"total_base"`
	TotalPPh23 string `json:"total_pph23"`
}

// lines are the rows as "vendor posting_date base/pph23 number", in the order answered.
func (p vendorWithholdingPage) lines() []string {
	out := make([]string, 0, len(p.Items))
	for _, i := range p.Items {
		number := "-"
		if i.CertificateNumber != nil {
			number = *i.CertificateNumber + " " + *i.CertificateDate
		}
		out = append(out, fmt.Sprintf("%s %s %s/%s %s", i.Vendor.Code, i.PostingDate, i.Base, i.PPh23, number))
	}
	return out
}

type withheldWorld struct {
	world
	pkp     vendor
	person  vendor
	service taxCode
}

// newWithheldWorld has Kode Pajak PPH23 (2%, no PPN), the PKP Vendor MT-01 and the person BUDI,
// whose PPh 23 is twice the rate.
func newWithheldWorld(t *testing.T) withheldWorld {
	t.Helper()
	w := newWorld(t)
	return withheldWorld{
		world: w, pkp: w.pkpVendor(t), person: w.personVendor(t),
		service: createTaxCode(t, w.srv.URL, w.admin, map[string]any{
			"code": "PPH23", "name": "PPh 23 tanpa PPN", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0", "pph23_rate": "0.02",
		}),
	}
}

// withheldBill posts a bill of one withheld line of price on date.
func (w withheldWorld) withheldBill(t *testing.T, v vendor, number, date, price string) apBill {
	t.Helper()
	return w.postedAPBill(t, apBillBody(v, number, date, date, apLine(w.salaries, "Jasa", "1", price, &w.service)))
}

func listVendorWithholdings(t *testing.T, baseURL string, cookie *http.Cookie, query string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+"/api/v1/vendor-withholding-certificates?"+query, nil, cookie)
}

func (w withheldWorld) withholdings(t *testing.T, query string) vendorWithholdingPage {
	t.Helper()
	res := listVendorWithholdings(t, w.srv.URL, w.admin, query)
	if res.status != http.StatusOK {
		t.Fatalf("list %q: status %d body %s, want 200", query, res.status, res.body)
	}
	return decodeInto[vendorWithholdingPage](t, res)
}

func recordVendorWithholding(t *testing.T, baseURL string, cookie *http.Cookie, number, date string, ids ...string) response {
	t.Helper()
	body := map[string]any{"ap_bill_ids": append([]string{}, ids...), "number": number, "date": date}
	return call(t, http.MethodPost, baseURL+"/api/v1/vendor-withholding-certificates/record", body, cookie)
}

func cancelVendorWithholding(t *testing.T, baseURL string, cookie *http.Cookie, ids ...string) response {
	t.Helper()
	body := map[string]any{"ap_bill_ids": append([]string{}, ids...)}
	return call(t, http.MethodPost, baseURL+"/api/v1/vendor-withholding-certificates/cancel", body, cookie)
}

func wantNoContent(t *testing.T, res response) {
	t.Helper()
	if res.status != http.StatusNoContent {
		t.Fatalf("status %d body %s, want 204", res.status, res.body)
	}
}

func TestVendorWithholdingsListThePostedAPBillsThatWithholdPPh23(t *testing.T) {
	w := newWithheldWorld(t)
	// Only the withheld line counts in the base; the line without a Kode Pajak does not.
	mixed := w.postedAPBill(t, apBillBody(w.pkp, "INV-1", "2026-03-10", "2026-03-10",
		apLine(w.salaries, "Jasa", "1", "1000000", &w.service), apLine(w.salaries, "Materai", "1", "10000", nil)))
	w.withheldBill(t, w.person, "KW-1", "2026-03-05", "500000")
	w.withheldBill(t, w.pkp, "INV-2", "2026-04-01", "300000")
	w.postedAPBill(t, apBillBody(w.pkp, "INV-3", "2026-03-11", "2026-03-11", apLine(w.salaries, "Tanpa PPh", "1", "100000", nil)))
	w.createAPBill(t, apBillBody(w.pkp, "INV-4", "2026-03-12", "2026-03-12", apLine(w.salaries, "Draf", "1", "100000", &w.service)))
	voided := w.withheldBill(t, w.pkp, "INV-5", "2026-03-13", "900000")
	apBills.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-14", "salah catat")

	march := w.withholdings(t, "posting_date_from=2026-03-01&posting_date_to=2026-03-31")

	want := []string{"BUDI 2026-03-05 500000/20000 -", "MT-01 2026-03-10 1000000/20000 -"}
	if got := march.lines(); !slices.Equal(got, want) {
		t.Errorf("March = %q, want %q", got, want)
	}
	if march.Total != 2 || march.TotalBase != "1500000" || march.TotalPPh23 != "40000" {
		t.Errorf("totals = %d rows, base %s, pph23 %s, want 2, 1500000 and 40000", march.Total, march.TotalBase, march.TotalPPh23)
	}
	if got := march.Items[1]; got.BillNumber != *mixed.Number || got.NPWP == nil || got.Vendor.Name != mixed.Vendor.Name {
		t.Errorf("row = %+v, want bill %s with the NPWP frozen on it", got, *mixed.Number)
	}
	if march.Items[0].NPWP != nil {
		t.Errorf("NPWP of the person = %s, want none", *march.Items[0].NPWP)
	}
	// The totals are of every match, not of the page.
	page := w.withholdings(t, "posting_date_from=2026-03-01&posting_date_to=2026-03-31&page=2&page_size=1")
	if len(page.Items) != 1 || page.Total != 2 || page.TotalPPh23 != "40000" {
		t.Errorf("page 2 = %d rows of %d, pph23 %s, want 1 of 2 and 40000", len(page.Items), page.Total, page.TotalPPh23)
	}
	of := w.withholdings(t, "vendor_id="+w.person.ID)
	if got := of.lines(); len(got) != 1 || !strings.HasPrefix(got[0], "BUDI ") || of.Total != 1 || of.TotalBase != "500000" || of.TotalPPh23 != "20000" {
		t.Errorf("of BUDI = %q with totals %d, %s, %s, want their row alone and 1, 500000, 20000", got, of.Total, of.TotalBase, of.TotalPPh23)
	}

	// The month's PPh 23 is what its bills credited to Utang PPh 23, less what was voided in it.
	ledger := mustGeneralLedger(t, w.srv.URL, w.admin, "account_id="+w.pph23Payable.ID+"&date_from=2026-03-01&date_to=2026-03-31")
	credited := decimal.Zero
	for _, line := range ledger.Items {
		amount := decimal.RequireFromString(line.Amount)
		if line.Side == "DEBIT" {
			amount = amount.Neg()
		}
		credited = credited.Add(amount)
	}
	if credited.String() != march.TotalPPh23 {
		t.Errorf("Utang PPh 23 credited in March = %s, want the total of the list %s", credited, march.TotalPPh23)
	}

	wantRefusal(t, listVendorWithholdings(t, w.srv.URL, w.admin, "posting_date_from=2026-03-31&posting_date_to=2026-03-01"),
		"posting_date_to: tidak boleh sebelum posting_date_from")
}

func TestAVendorWithholdingCertificateCoversSeveralAPBillsOfOneVendorAndCanBeCancelled(t *testing.T) {
	w := newWithheldWorld(t)
	first := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	second := w.withheldBill(t, w.pkp, "INV-2", "2026-03-11", "500000")
	third := w.withheldBill(t, w.pkp, "INV-3", "2026-03-12", "100000")

	// Given twice, a bill is still recorded once.
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, " BP-001 ", "2026-03-31", second.ID, first.ID, first.ID))

	want := []string{"MT-01 2026-03-10 1000000/20000 BP-001 2026-03-31", "MT-01 2026-03-11 500000/10000 BP-001 2026-03-31", "MT-01 2026-03-12 100000/2000 -"}
	if got := w.withholdings(t, "").lines(); !slices.Equal(got, want) {
		t.Errorf("rows = %q, want %q", got, want)
	}
	if got := w.withholdings(t, "recorded=true"); got.Total != 2 || got.TotalPPh23 != "30000" {
		t.Errorf("recorded = %d rows of %s, want 2 of 30000", got.Total, got.TotalPPh23)
	}
	if got := w.withholdings(t, "recorded=false"); got.Total != 1 || got.Items[0].APBillID != third.ID {
		t.Errorf("not recorded = %+v, want only the third bill", got.Items)
	}
	// A tax note: the bill keeps its version and journal.
	if after := w.getAPBill(t, first.ID); after.Version != first.Version || after.Status != "POSTED" {
		t.Errorf("bill = %s version %d, want POSTED at %d", after.Status, after.Version, first.Version)
	}

	wantNoContent(t, cancelVendorWithholding(t, w.srv.URL, w.admin, first.ID))

	if got := w.withholdings(t, "recorded=true"); got.Total != 1 || got.Items[0].APBillID != second.ID {
		t.Errorf("recorded after cancel = %+v, want only the second bill", got.Items)
	}
}

func TestAVendorWithholdingCertificateRefusesAPBillsThatCannotTakeIt(t *testing.T) {
	w := newWithheldWorld(t)
	posted := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	recorded := w.withheldBill(t, w.pkp, "INV-2", "2026-03-10", "1000000")
	ofAnother := w.withheldBill(t, w.person, "KW-1", "2026-03-10", "1000000")
	untaxed := w.postedAPBill(t, apBillBody(w.pkp, "INV-3", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000", nil)))
	draft := w.createAPBill(t, apBillBody(w.pkp, "INV-4", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000", &w.service)))
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BP-001", "2026-03-31", recorded.ID))

	const notWithheld = "ap_bill_ids: semua harus Tagihan Vendor atau Uang Muka Vendor Diposting yang memotong PPh 23"
	for _, tc := range []struct {
		name string
		ids  []string
		want string
	}{
		{"two Vendors", []string{posted.ID, ofAnother.ID}, "ap_bill_ids: semua harus tagihan satu Vendor"},
		{"already recorded", []string{posted.ID, recorded.ID}, "ap_bill_ids: semua harus tagihan yang Bukti Potongnya belum dibuat"},
		{"a Draf", []string{posted.ID, draft.ID}, notWithheld},
		{"no PPh 23", []string{untaxed.ID}, notWithheld},
		{"no bill", []string{}, "ap_bill_ids: pilih minimal satu tagihan"},
		{"unknown bill", []string{posted.ID, w.pkp.ID}, "ap_bill_ids: ada Tagihan Vendor yang tidak ditemukan"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wantRefusal(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BP-002", "2026-03-31", tc.ids...), tc.want)
		})
	}
	wantRefusal(t, recordVendorWithholding(t, w.srv.URL, w.admin, "  ", "2026-03-31", posted.ID), "number: wajib diisi")
	wantRefusal(t, cancelVendorWithholding(t, w.srv.URL, w.admin, recorded.ID, posted.ID),
		"ap_bill_ids: semua harus tagihan yang Bukti Potongnya sudah dibuat")
	// A refused call changes none of its bills.
	if got := w.withholdings(t, "recorded=true"); got.Total != 1 || got.Items[0].APBillID != recorded.ID {
		t.Errorf("recorded = %+v, want only the bill recorded at the start", got.Items)
	}
}

func TestVoidingAnAPBillIsRefusedWhileItsVendorWithholdingCertificateIsRecorded(t *testing.T) {
	w := newWithheldWorld(t)
	bill := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BP-001", "2026-03-31", bill.ID))

	res := apBills.void(t, w.srv.URL, w.admin, bill.ID, bill.Version, "2026-03-31", "salah")

	if res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), `"WITHHOLDING_CERTIFICATE_ISSUED"`) ||
		!strings.Contains(string(res.body), "BP-001") {
		t.Fatalf("void: status %d body %s, want 422 WITHHOLDING_CERTIFICATE_ISSUED naming BP-001", res.status, res.body)
	}
	if got := w.getAPBill(t, bill.ID).Status; got != "POSTED" {
		t.Errorf("status = %s, want POSTED", got)
	}

	wantNoContent(t, cancelVendorWithholding(t, w.srv.URL, w.admin, bill.ID))
	apBills.mustVoid(t, w.srv.URL, w.admin, bill.ID, bill.Version, "2026-03-31", "salah")
}

// A draft that names a bill takes a key share of it, which a tax note must not wait for.
func TestRecordingAVendorWithholdingCertificateDoesNotWaitForADraftNamingTheBill(t *testing.T) {
	w := newWithheldWorld(t)
	bill := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	tx, err := w.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), "SELECT 1 FROM prc_ap_bills WHERE id = $1 FOR KEY SHARE", bill.ID); err != nil {
		t.Fatal(err)
	}

	recorded := make(chan response, 1)
	go func() { recorded <- recordVendorWithholding(t, w.srv.URL, w.admin, "BP-001", "2026-03-31", bill.ID) }()

	select {
	case res := <-recorded:
		wantNoContent(t, res)
	case <-time.After(5 * time.Second):
		_ = tx.Rollback(context.Background())
		<-recorded
		t.Fatal("record waited for the key share of the bill")
	}
}

func TestTheVendorWithholdingExportHoldsWhatTheScreenShows(t *testing.T) {
	w := newWithheldWorld(t)
	first := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	second := w.withheldBill(t, w.person, "KW-1", "2026-03-05", "500000")
	w.withheldBill(t, w.pkp, "INV-2", "2026-04-01", "300000")
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BP-001", "2026-03-31", first.ID))
	const query = "posting_date_from=2026-03-01&posting_date_to=2026-03-31"

	sheet := mustExport(t, w.srv.URL, w.admin, "vendor-withholding-certificates/export?"+query)

	screen := w.withholdings(t, query)
	npwp := *screen.Items[1].NPWP
	want := []string{
		"Vendor | NPWP | Tanggal pembukuan | Tagihan | Dasar PPh 23 | PPh 23 | Nomor Bukti Potong | Tanggal Bukti Potong",
		fmt.Sprintf("BUDI %s |  | 05-03-2026 | %s | 500,000.00 | 20,000.00", second.Vendor.Name, *second.Number),
		fmt.Sprintf("MT-01 %s | %s | 10-03-2026 | %s | 1,000,000.00 | 20,000.00 | BP-001 | 31-03-2026", first.Vendor.Name, npwp, *first.Number),
		"Total |  |  |  | 1,500,000.00 | 40,000.00",
	}
	if got := sheet.table(t); !slices.Equal(got, want) {
		t.Errorf("table = %q, want %q", got, want)
	}
	if kop := sheet.kop(t); !slices.Contains(kop, "Bukti Potong Vendor") || !slices.Contains(kop, "1 Maret 2026 s.d. 31 Maret 2026") {
		t.Errorf("kop = %q, want the title and the range", kop)
	}
	if sheet.filename != "Bukti-Potong-Vendor_2026-03-01_2026-03-31.xlsx" {
		t.Errorf("filename = %s", sheet.filename)
	}
	// Narrowed to one Vendor, the file holds theirs alone and its heading names them.
	ofOne := mustExport(t, w.srv.URL, w.admin, "vendor-withholding-certificates/export?"+query+"&vendor_id="+w.person.ID)
	if got, want := ofOne.table(t), []string{want[0], want[1], "Total |  |  |  | 500,000.00 | 20,000.00"}; !slices.Equal(got, want) {
		t.Errorf("table of one Vendor = %q, want %q", got, want)
	}
	if kop, period := ofOne.kop(t), "1 Maret 2026 s.d. 31 Maret 2026, Vendor BUDI "+second.Vendor.Name; !slices.Contains(kop, period) {
		t.Errorf("kop = %q, want %q", kop, period)
	}
	// Narrowed to those not made yet, the file and its heading say so.
	pending := mustExport(t, w.srv.URL, w.admin, "vendor-withholding-certificates/export?recorded=false")
	if kop := pending.kop(t); !slices.Contains(kop, "Semua tanggal pembukuan, Bukti Potong belum dibuat") {
		t.Errorf("kop = %q, want the state", kop)
	}
	if got := pending.table(t); len(got) != 4 {
		t.Errorf("table = %q, want the heading, two bills without one, and the total", got)
	}
}

func TestVendorWithholdingsNeedTheAPBillReadAndTheirOwnPermission(t *testing.T) {
	w := newWithheldWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"ap_bill.read", "ap_bill.create", "ap_bill.post"}})
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"ap_bill.read", "vendor_withholding_certificate.update"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Gudang Uji": {"vendor.read"}})
	bill := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	reader := loginAs(t, w.srv.URL, "akuntan@jsm.co.id")
	staff := loginAs(t, w.srv.URL, "pajak@jsm.co.id")

	if res := listVendorWithholdings(t, w.srv.URL, loginAs(t, w.srv.URL, "gudang@jsm.co.id"), ""); res.status != http.StatusForbidden {
		t.Errorf("list without ap_bill.read: status %d, want 403", res.status)
	}
	if res := listVendorWithholdings(t, w.srv.URL, reader, ""); res.status != http.StatusOK {
		t.Errorf("list with ap_bill.read: status %d body %s, want 200", res.status, res.body)
	}
	if res := recordVendorWithholding(t, w.srv.URL, reader, "BP-001", "2026-03-31", bill.ID); res.status != http.StatusForbidden {
		t.Errorf("record without vendor_withholding_certificate.update: status %d, want 403", res.status)
	}
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, staff, "BP-001", "2026-03-31", bill.ID))
	if res := cancelVendorWithholding(t, w.srv.URL, reader, bill.ID); res.status != http.StatusForbidden {
		t.Errorf("cancel without the permission: status %d, want 403", res.status)
	}
	wantNoContent(t, cancelVendorWithholding(t, w.srv.URL, staff, bill.ID))
}

func TestTheVendorWithholdingListAndItsExportAreSearched(t *testing.T) {
	w := newWithheldWorld(t)
	first := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	second := w.withheldBill(t, w.person, "KW-1", "2026-03-05", "500000")
	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BPX/9", "2026-03-31", first.ID))

	for name, c := range map[string]struct{ search, want string }{
		"the bill number":         {*second.Number, "BUDI"},
		"the Vendor code":         {"mt-01", "MT-01"},
		"the Vendor name":         {"budi", "BUDI"},
		"the NPWP":                {*w.withholdings(t, "").Items[1].NPWP, "MT-01"},
		"the Bukti Potong number": {"bpx", "MT-01"},
		"the base":                {"1.000.000", "MT-01"},
		// A person without NPWP is withheld at twice the rate.
		"the PPh 23 of both":        {"20.000", "BUDI MT-01"},
		"what nothing holds":        {"tidak ada", ""},
		"a sign that is not a mask": {"%", ""},
	} {
		page := w.withholdings(t, url.Values{"search": {c.search}}.Encode())
		var found []string
		for _, item := range page.Items {
			found = append(found, item.Vendor.Code)
		}
		if got := strings.Join(found, " "); got != c.want || page.Total != len(found) {
			t.Errorf("search for %s (%q) = %q of %d, want %q", name, c.search, got, page.Total, c.want)
		}
	}
	// The totals are of what the search found, and the other filters still narrow it.
	if page := w.withholdings(t, "search=budi"); page.TotalBase != "500000" || page.TotalPPh23 != "20000" {
		t.Errorf("totals of BUDI = %s and %s, want 500000 and 20000", page.TotalBase, page.TotalPPh23)
	}
	if page := w.withholdings(t, "search=budi&recorded=true"); page.Total != 0 {
		t.Errorf("made ones of BUDI = %d, want none", page.Total)
	}
	sheet := mustExport(t, w.srv.URL, w.admin, "vendor-withholding-certificates/export?search=budi")
	if got := sheet.table(t); len(got) != 3 {
		t.Errorf("table = %q, want the head, one row and the total", got)
	}
	if kop := sheet.kop(t); !slices.Contains(kop, "Semua tanggal pembukuan, Cari: budi") {
		t.Errorf("kop = %q, want the word searched", kop)
	}
}
