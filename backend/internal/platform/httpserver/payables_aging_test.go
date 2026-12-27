// Umur Utang (GLOSSARY: Payables Aging, spec #436): what each Vendor is still owed on a date, by how
// far past due, with a total that is the balance of Utang Usaha.
package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

type agingBill struct {
	Kind             string `json:"kind"`
	ID               string `json:"id"`
	Number           string `json:"number"`
	VendorBillNumber string `json:"vendor_bill_number"`
	BillDate         string `json:"bill_date"`
	DueDate          string `json:"due_date"`
	DaysOverdue      int    `json:"days_overdue"`
	Outstanding      string `json:"outstanding"`
	Bucket           string `json:"bucket"`
}

type payablesAging struct {
	Currency currency `json:"currency"`
	AsOf     string   `json:"as_of"`
	Vendors  []struct {
		Vendor  ref          `json:"vendor"`
		Bills   []agingBill  `json:"bills"`
		Buckets agingBuckets `json:"buckets"`
	} `json:"vendors"`
	Totals agingBuckets `json:"totals"`
}

// summary renders the report as "CODE: vendor bill number bucket days outstanding, ... | buckets" per
// Vendor, then the totals, so it compares at once.
func (r payablesAging) summary() string {
	var out strings.Builder
	for _, v := range r.Vendors {
		out.WriteString(v.Vendor.Code + ":")
		for _, b := range v.Bills {
			out.WriteString(" " + b.VendorBillNumber + " " + b.Bucket + " " + strconv.Itoa(b.DaysOverdue) + "d " + b.Outstanding + ",")
		}
		out.WriteString(" | " + v.Buckets.String() + "\n")
	}
	out.WriteString("TOTAL " + r.Totals.String())
	return out.String()
}

func (w world) payablesAgingOn(t *testing.T, asOf string) payablesAging {
	t.Helper()
	res := getReport(t, w.srv.URL, w.admin, "payables-aging?"+url.Values{"as_of": {asOf}}.Encode())
	if res.status != http.StatusOK {
		t.Fatalf("payables aging on %s: status %d body %s, want 200", asOf, res.status, res.body)
	}
	return decodeInto[payablesAging](t, res)
}

// requirePayablesAging fails when the report on asOf is not want, or its total is not the balance of AP_TRADE.
func (w world) requirePayablesAging(t *testing.T, asOf, want string) {
	t.Helper()
	report := w.payablesAgingOn(t, asOf)
	if got := report.summary(); got != want {
		t.Errorf("payables aging on %s =\n%s\nwant\n%s", asOf, got, want)
	}
	if ledger := w.payablesOn(t, asOf); !decimal.RequireFromString(report.Totals.Total).Equal(ledger) {
		t.Errorf("total on %s = %s, want the balance of AP_TRADE %s", asOf, report.Totals.Total, ledger)
	}
}

func TestPayablesAgingGroupsAPBillsByDaysPastTheDueDateVendorByVendor(t *testing.T) {
	p := newPaying(t)
	other := p.personVendor(t)

	// As of 2026-06-30 the days past due are 0 (due that day), -30 (not yet due), 1, 30, 31, 60, 61, 90 and 91.
	for due, amount := range map[string]string{
		"2026-06-30": "1000", "2026-07-30": "2000", "2026-06-29": "10000", "2026-05-31": "20000", "2026-05-30": "100000",
		"2026-05-01": "200000", "2026-04-30": "1000000", "2026-04-01": "2000000", "2026-03-31": "10000000",
	} {
		p.bill(t, p.v, "D"+due, "2026-03-01", due, amount)
	}
	p.bill(t, other, "B-1", "2026-03-01", "2026-06-15", "500")
	p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-1", "2025-12-01", "2026-07-15", "100"))

	p.requirePayablesAging(t, "2026-06-30",
		"BUDI: B-1 DAYS_1_30 15d 500, | 0/500/0/0/0/500\n"+
			"MT-01: D2026-03-31 OVER_90 91d 10000000, D2026-04-01 DAYS_61_90 90d 2000000, D2026-04-30 DAYS_61_90 61d 1000000,"+
			" D2026-05-01 DAYS_31_60 60d 200000, D2026-05-30 DAYS_31_60 31d 100000, D2026-05-31 DAYS_1_30 30d 20000,"+
			" D2026-06-29 DAYS_1_30 1d 10000, D2026-06-30 CURRENT 0d 1000, LAMA-1 CURRENT 0d 100, D2026-07-30 CURRENT 0d 2000,"+
			" | 3100/30000/300000/3000000/10000000/13333100\n"+
			"TOTAL 3100/30500/300000/3000000/10000000/13333600")
	report := p.payablesAgingOn(t, "2026-06-30")
	if report.Currency.Code != "IDR" || report.AsOf != "2026-06-30" {
		t.Errorf("currency %s as of %s, want IDR as of 2026-06-30", report.Currency.Code, report.AsOf)
	}
	old := report.Vendors[1].Bills[8]
	if old.Kind != "OPENING_PAYABLE" || old.BillDate != "2025-12-01" || !strings.HasPrefix(old.Number, "SAU/") {
		t.Errorf("old bill row = %+v, want the row of the Saldo Awal Utang, numbered by its document", old)
	}
}

// The ledger counts a document from its posting date to the day before its void date, and so does the
// aging: partial payments, Potongan, an unpaid and a paid Uang Muka Vendor, a Saldo Awal Utang and Voids.
func TestPayablesAgingEqualsApTradeOnEachDayThroughPaymentsDepositsOpeningPayableAndVoids(t *testing.T) {
	p := newPaying(t)
	old := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-1", "2025-12-01", "2025-12-31", "100000"))
	a := p.bill(t, p.v, "A", "2026-03-01", "2026-03-31", "1000000")
	deposit := p.postedVendorDeposit(t, depositBody(p.v, "DP-1", "2026-03-10", "400000", nil))
	paidDeposit := p.postedVendorDeposit(t, depositBody(p.v, "DP-2", "2026-03-10", "50000", nil))
	b := p.bill(t, p.v, "B", "2026-04-20", "2026-05-20", "300000")

	// 2026-04-15: 600.000 of A and 40.000 of the old bill paid, 60.000 of the old bill taken off as Potongan.
	first := vendorAllocation(a.ID, "600000")
	second := oldBillAllocation(old.Lines[0].ID, "40000")
	second["discount"] = "60000"
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-15", first, second, depositAllocation(paidDeposit.ID, "50000")))
	// 2026-05-10 pays B in full; voided on 2026-05-25 it counted until the day before.
	p.voidedPayment(t, b, "2026-05-10", "300000", "2026-05-25")
	// B itself voided on 2026-06-01 counted until the day before.
	apBills.mustVoid(t, p.srv.URL, p.admin, b.ID, b.Version, "2026-06-01", "Salah input")

	for _, tc := range []struct{ asOf, want string }{
		// Only the old bill: A is booked on 2026-03-01.
		{"2026-02-28", "MT-01: LAMA-1 DAYS_31_60 59d 100000, | 0/0/100000/0/0/100000\nTOTAL 0/0/100000/0/0/100000"},
		{"2026-03-10", "MT-01: LAMA-1 DAYS_61_90 69d 100000, A CURRENT 0d 1000000, DP-1 CURRENT 0d 400000, DP-2 CURRENT 0d 50000, | 1450000/0/0/100000/0/1550000\nTOTAL 1450000/0/0/100000/0/1550000"},
		// Before the payment of 2026-04-15, then after it: LAMA-1 and DP-2 are settled and A owes 400.000.
		{"2026-04-14", "MT-01: LAMA-1 OVER_90 104d 100000, A DAYS_1_30 14d 1000000, DP-1 CURRENT 0d 400000, DP-2 CURRENT 0d 50000, | 450000/1000000/0/0/100000/1550000\nTOTAL 450000/1000000/0/0/100000/1550000"},
		{"2026-04-15", "MT-01: A DAYS_1_30 15d 400000, DP-1 CURRENT 0d 400000, | 400000/400000/0/0/0/800000\nTOTAL 400000/400000/0/0/0/800000"},
		{"2026-05-09", "MT-01: A DAYS_31_60 39d 400000, B CURRENT 0d 300000, DP-1 CURRENT 0d 400000, | 700000/0/400000/0/0/1100000\nTOTAL 700000/0/400000/0/0/1100000"},
		{"2026-05-10", "MT-01: A DAYS_31_60 40d 400000, DP-1 CURRENT 0d 400000, | 400000/0/400000/0/0/800000\nTOTAL 400000/0/400000/0/0/800000"},
		{"2026-05-25", "MT-01: A DAYS_31_60 55d 400000, B DAYS_1_30 5d 300000, DP-1 CURRENT 0d 400000, | 400000/300000/400000/0/0/1100000\nTOTAL 400000/300000/400000/0/0/1100000"},
		{"2026-05-31", "MT-01: A DAYS_61_90 61d 400000, B DAYS_1_30 11d 300000, DP-1 CURRENT 0d 400000, | 400000/300000/0/400000/0/1100000\nTOTAL 400000/300000/0/400000/0/1100000"},
		{"2026-06-01", "MT-01: A DAYS_61_90 62d 400000, DP-1 CURRENT 0d 400000, | 400000/0/0/400000/0/800000\nTOTAL 400000/0/0/400000/0/800000"},
	} {
		p.requirePayablesAging(t, tc.asOf, tc.want)
	}
	if kind := p.payablesAgingOn(t, "2026-04-15").Vendors[0].Bills[1]; kind.Kind != "VENDOR_DEPOSIT" || kind.ID != deposit.ID {
		t.Errorf("unpaid deposit row = %+v, want the Uang Muka Vendor", kind)
	}
}

// Utang ke Vendor of a taxed Tagihan is not its total: PPh 23, a Baris pengurang and a deducted Uang
// Muka Vendor all come off it. A Uang Muka Vendor and a Saldo Awal Utang voided count until the day before.
func TestPayablesAgingOwesWhatApTradeOwesOfATaxedAPBillWithDeductionsAndOfVoidedDocuments(t *testing.T) {
	p := newPaying(t)
	old := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-1", "2025-12-01", "2026-12-31", "100000"))
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "30000000", &p.ppn, "2026-03-12")
	// 100.000.000 + PPN 11.000.000 - PPh 23 2.000.000 - 1.000.000 - the deposit's 32.700.000.
	p.postedAPBill(t, withDeductions(
		withDeposits(p.taxedBillOf("INV-1", "2026-03-20", "100000000"), deduct(deposit, "30000000")),
		apDeduction(p.pph4Payable(t), "PPh 4 ayat (2)", "1000000")))
	unpaid := p.postedVendorDeposit(t, depositBody(p.v, "DP-2", "2026-04-01", "500000", nil))
	vendorDeposits.mustVoid(t, p.srv.URL, p.admin, unpaid.ID, unpaid.Version, "2026-04-10", "Salah input")
	openingPayables.mustVoid(t, p.srv.URL, p.admin, old.ID, old.Version, "2026-04-20", "Salah input")

	for _, tc := range []struct{ asOf, want string }{
		{"2026-03-11", "MT-01: LAMA-1 CURRENT 0d 100000, DP-1 CURRENT 0d 32700000, | 32800000/0/0/0/0/32800000\nTOTAL 32800000/0/0/0/0/32800000"},
		{"2026-03-20", "MT-01: LAMA-1 CURRENT 0d 100000, INV-1 CURRENT 0d 75300000, | 75400000/0/0/0/0/75400000\nTOTAL 75400000/0/0/0/0/75400000"},
		{"2026-04-09", "MT-01: LAMA-1 CURRENT 0d 100000, INV-1 CURRENT 0d 75300000, DP-2 CURRENT 0d 500000, | 75900000/0/0/0/0/75900000\nTOTAL 75900000/0/0/0/0/75900000"},
		{"2026-04-10", "MT-01: LAMA-1 CURRENT 0d 100000, INV-1 CURRENT 0d 75300000, | 75400000/0/0/0/0/75400000\nTOTAL 75400000/0/0/0/0/75400000"},
		{"2026-04-19", "MT-01: LAMA-1 CURRENT 0d 100000, INV-1 CURRENT 0d 75300000, | 75400000/0/0/0/0/75400000\nTOTAL 75400000/0/0/0/0/75400000"},
		{"2026-04-20", "MT-01: INV-1 CURRENT 0d 75300000, | 75300000/0/0/0/0/75300000\nTOTAL 75300000/0/0/0/0/75300000"},
	} {
		p.requirePayablesAging(t, tc.asOf, tc.want)
	}
}

func TestPayablesAgingExportsToExcelWithOneRowPerOpenAPBill(t *testing.T) {
	p := newPaying(t)
	p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-1", "2025-12-01", "2026-07-15", "100000"))
	late := p.bill(t, p.v, "INV-9", "2026-05-16", "2026-06-15", "500000")

	book := mustExport(t, p.srv.URL, p.admin, "payables-aging/export?as_of=2026-06-30")

	book.checkPrintLayout(t, "landscape")
	if book.filename != "Umur-Utang_2026-06-30.xlsx" {
		t.Errorf("filename = %q, want Umur-Utang_2026-06-30.xlsx", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Umur Utang",
		"Per 30 Juni 2026",
		"(Dinyatakan dalam Rupiah)",
	}, adminName)
	old := p.payablesAgingOn(t, "2026-06-30").Vendors[0].Bills[1].Number
	want := []string{
		"Vendor / Tagihan | Tanggal Tagihan | Jatuh Tempo | Hari Lewat | Belum Jatuh Tempo | 1-30 Hari | 31-60 Hari | 61-90 Hari | > 90 Hari | Jumlah",
		"MT-01 PT Mitra Teknik",
		valueOf(late.Number) + " (INV-9) | 16-05-2026 | 15-06-2026 | 15 |  | 500,000.00 |  |  |  | 500,000.00",
		"LAMA-1 (" + old + ") | 01-12-2025 | 15-07-2026 | 0 | 100,000.00 |  |  |  |  | 100,000.00",
		"Total MT-01 |  |  |  | 100,000.00 | 500,000.00 | 0.00 | 0.00 | 0.00 | 600,000.00",
		"Total |  |  |  | 100,000.00 | 500,000.00 | 0.00 | 0.00 | 0.00 | 600,000.00",
	}
	if got := book.table(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	// A Vendor's bills fold under its heading.
	for row, want := range map[int]uint8{9: 0, 10: 1, 11: 1, 12: 0} {
		if got, err := book.file.GetRowOutlineLevel(book.sheet, row); err != nil || got != want {
			t.Errorf("outline level of row %d = %d (%v), want %d", row, got, err, want)
		}
	}
}

func TestPayablesAgingIsOpenToThoseWhoReadFinancialReportsOrVendorPaymentsAndNoOneElse(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Pembaca Laporan": {"financial_report.read"}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Pembaca Pembayaran": {"vendor_payment.read"}})
	grantUser(t, w.Pool, "auditor@jsm.co.id", map[string][]string{"Pembaca Tagihan": {"ap_bill.read"}})

	requireReportAccess(t, w.srv.URL, []string{"payables-aging?as_of=2026-06-30", "payables-aging/export?as_of=2026-06-30"}, []reportAccess{
		{"financial_report.read", loginAs(t, w.srv.URL, "akuntan@jsm.co.id"), http.StatusOK},
		{"vendor_payment.read", loginAs(t, w.srv.URL, "kasir@jsm.co.id"), http.StatusOK},
		{"ap_bill.read alone", loginAs(t, w.srv.URL, "auditor@jsm.co.id"), http.StatusForbidden},
		{"no session", nil, http.StatusUnauthorized},
	})
}

func TestPayablesAgingNeedsAnAsOfDate(t *testing.T) {
	w := newWorld(t)

	for _, path := range []string{"payables-aging", "payables-aging/export", "payables-aging?as_of=besok"} {
		if res := getReport(t, w.srv.URL, w.admin, path); res.status != http.StatusBadRequest {
			t.Errorf("%s: status %d body %s, want 400", path, res.status, res.body)
		}
	}
}
