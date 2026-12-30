// Laporan PPN (spec #488, #493): the PPN of one Masa Pajak, as material for the SPT Masa PPN.
package httpserver_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type vatRow struct {
	Kind             string  `json:"kind"`
	DocumentID       string  `json:"document_id"`
	DocumentNumber   string  `json:"document_number"`
	DocumentDate     string  `json:"document_date"`
	TaxInvoiceNumber *string `json:"tax_invoice_number"`
	TaxInvoiceDate   *string `json:"tax_invoice_date"`
	PartyName        string  `json:"party_name"`
	PartyNPWP        *string `json:"party_npwp"`
	DPP              string  `json:"dpp"`
	PPN              string  `json:"ppn"`
	LateCredit       bool    `json:"late_credit"`
	VoidDate         *string `json:"void_date"`
	ReceiptVoided    bool    `json:"receipt_voided"`
}

type vatSection struct {
	Rows     []vatRow `json:"rows"`
	TotalDPP string   `json:"total_dpp"`
	TotalPPN string   `json:"total_ppn"`
}

type vatLedger struct {
	Account    *ref    `json:"account"`
	Movement   *string `json:"movement"`
	Difference *string `json:"difference"`
}

type vatReport struct {
	Period                 string     `json:"period"`
	DateFrom               string     `json:"date_from"`
	DateTo                 string     `json:"date_to"`
	Output                 vatSection `json:"output"`
	CreditNotes            vatSection `json:"credit_notes"`
	OutputCollected        vatSection `json:"output_collected"`
	Input                  vatSection `json:"input"`
	OutputNotReceived      vatSection `json:"output_not_received"`
	InputWithoutTaxInvoice vatSection `json:"input_without_tax_invoice"`
	InputNotCreditable     vatSection `json:"input_not_creditable"`
	VoidedLater            []vatRow   `json:"voided_later"`
	Balance                string     `json:"balance"`
	OutputLedger           vatLedger  `json:"output_ledger"`
	InputLedger            vatLedger  `json:"input_ledger"`
}

func (w world) vatReportOf(t *testing.T, period string) vatReport {
	t.Helper()
	res := getReport(t, w.srv.URL, w.admin, "vat?period="+period)
	if res.status != http.StatusOK {
		t.Fatalf("vat report %s: status %d body %s, want 200", period, res.status, res.body)
	}
	return decodeInto[vatReport](t, res)
}

// lines renders rows as "number dpp ppn", the number being the document's, so they compare at once.
func (s vatSection) lines() []string {
	out := []string{}
	for _, r := range s.Rows {
		out = append(out, r.DocumentNumber+" "+r.DPP+" "+r.PPN)
	}
	return out
}

func voidedLines(rows []vatRow) []string {
	out := []string{}
	for _, r := range rows {
		out = append(out, r.DocumentNumber+" "+r.PPN+" "+*r.VoidDate)
	}
	return out
}

func wantSection(t *testing.T, name string, got vatSection, dpp, ppn string, rows ...string) {
	t.Helper()
	if rows == nil {
		rows = []string{}
	}
	if !slices.Equal(got.lines(), rows) || got.TotalDPP != dpp || got.TotalPPN != ppn {
		t.Errorf("%s = %q total %s/%s, want %q total %s/%s", name, got.lines(), got.TotalDPP, got.TotalPPN, rows, dpp, ppn)
	}
}

func wantLedger(t *testing.T, name string, got vatLedger, movement, difference string) {
	t.Helper()
	if got.Account == nil || got.Movement == nil || got.Difference == nil {
		t.Errorf("%s ledger = %+v, want mapped", name, got)
		return
	}
	if *got.Movement != movement || *got.Difference != difference {
		t.Errorf("%s ledger movement %s difference %s, want %s and %s", name, *got.Movement, *got.Difference, movement, difference)
	}
}

func fakturNumber(n int) string {
	return fmt.Sprintf("0400260000%07d", n)
}

// taxedInvoice posts an invoice of price of services with PPN on date, its Faktur Pajak dated
// fakturDate unless that is empty.
func (w world) taxedInvoice(t *testing.T, date, price string, faktur int, fakturDate string) submittedInvoice {
	t.Helper()
	invoice := w.postedInvoice(t, date, invoiceLine(w.jasa, "1", price, &w.ppn))
	if fakturDate != "" {
		mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, fakturNumber(faktur), fakturDate)
	}
	return invoice
}

// vatBill posts a Tagihan Vendor of one service of 12.000.000, PPN 1.320.000 on a DPP of
// 11.000.000, with the Faktur Pajak numbered faktur on fakturDate unless that is empty.
func (w world) vatBill(t *testing.T, v vendor, number, billDate, postingDate string, faktur int, fakturDate string, changes map[string]any) apBill {
	t.Helper()
	line := apLine(w.salaries, "Jasa", "1", "12000000", &w.ppn)
	body := apBillBody(v, number, billDate, postingDate, with(line, changes))
	if fakturDate != "" {
		body = withTaxInvoice(body, fakturNumber(faktur), fakturDate)
	}
	return w.postedAPBill(t, body)
}

func TestVATReportCountsPPNKeluaranByFakturPajakAndNotaKreditByBuyersNote(t *testing.T) {
	w := newWorld(t)
	// Faktur dated in April: the invoice of March is April's.
	late := w.taxedInvoice(t, "2026-03-10", "12000000", 1, "2026-04-02")
	// No Faktur Pajak recorded: March, by the invoice date, marked.
	bare := w.taxedInvoice(t, "2026-03-20", "6000000", 0, "")
	// No PPN: never listed.
	w.postedInvoice(t, "2026-03-05", invoiceLine(w.jasa, "1", "2000000", nil))
	note := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(late, "2026-05-15", "Batal sebagian", cancelLine(1, "2400000")), "NP-1")))
	note = decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, note.ID, note.Version))

	march := w.vatReportOf(t, "2026-03")
	if march.Period != "2026-03" || march.DateFrom != "2026-03-01" || march.DateTo != "2026-03-31" {
		t.Errorf("march covers %s %s..%s", march.Period, march.DateFrom, march.DateTo)
	}
	wantSection(t, "march output", march.Output, "5500000", "660000", *bare.Number+" 5500000 660000")
	row := march.Output.Rows[0]
	if row.TaxInvoiceNumber != nil || row.TaxInvoiceDate != nil || row.Kind != "SALES_INVOICE" ||
		row.DocumentDate != "2026-03-20" || row.DocumentID != bare.ID || row.PartyName != w.sinar.Name {
		t.Errorf("march row = %+v", row)
	}
	wantSection(t, "march credit notes", march.CreditNotes, "0", "0")
	if march.Balance != "660000" {
		t.Errorf("march balance = %s, want 660000 kurang bayar", march.Balance)
	}
	// Both invoices are in the ledger in March, only the unfaktured one in March's report.
	wantLedger(t, "march output", march.OutputLedger, "1980000", "1320000")

	april := w.vatReportOf(t, "2026-04")
	wantSection(t, "april output", april.Output, "11000000", "1320000", *late.Number+" 11000000 1320000")
	if got := april.Output.Rows[0]; got.TaxInvoiceNumber == nil || *got.TaxInvoiceNumber != fakturNumber(1) ||
		got.TaxInvoiceDate == nil || *got.TaxInvoiceDate != "2026-04-02" {
		t.Errorf("april faktur = %+v", got)
	}
	wantLedger(t, "april output", april.OutputLedger, "0", "-1320000")

	may := w.vatReportOf(t, "2026-05")
	wantSection(t, "may output", may.Output, "0", "0")
	wantSection(t, "may credit notes", may.CreditNotes, "2200000", "264000", *note.Number+" 2200000 264000")
	if got := may.CreditNotes.Rows[0]; got.Kind != "CREDIT_NOTE" || got.TaxInvoiceNumber == nil ||
		*got.TaxInvoiceNumber != fakturNumber(1) {
		t.Errorf("may note row = %+v", got)
	}
	if may.Balance != "-264000" {
		t.Errorf("may balance = %s, want -264000 lebih bayar", may.Balance)
	}
	wantLedger(t, "may output", may.OutputLedger, "-264000", "0")
}

func TestVATReportCountsPPNMasukanInTheLaterOfFakturPajakAndPosting(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	early := w.vatBill(t, v, "A", "2026-02-20", "2026-03-10", 1, "2026-02-28", nil)
	later := w.vatBill(t, v, "B", "2026-03-15", "2026-03-15", 2, "2026-04-01", nil)
	bare := w.vatBill(t, v, "C", "2026-03-20", "2026-03-20", 0, "", nil)
	kept := w.vatBill(t, v, "D", "2026-03-25", "2026-03-25", 4, "2026-03-25", map[string]any{"ppn_creditable": false})
	// Three months after its Faktur Pajak is still in time; four is late.
	inTime := w.vatBill(t, v, "E", "2026-05-31", "2026-05-31", 5, "2026-02-27", nil)
	tooLate := w.vatBill(t, v, "F", "2026-06-30", "2026-06-30", 6, "2026-02-26", nil)

	march := w.vatReportOf(t, "2026-03")
	wantSection(t, "march input", march.Input, "11000000", "1320000", *early.Number+" 11000000 1320000")
	if got := march.Input.Rows[0]; got.Kind != "AP_BILL" || got.DocumentDate != "2026-03-10" || got.PartyName != v.Name ||
		got.TaxInvoiceDate == nil || *got.TaxInvoiceDate != "2026-02-28" || got.LateCredit || got.DocumentID != early.ID {
		t.Errorf("march input row = %+v", got)
	}
	wantSection(t, "march without faktur", march.InputWithoutTaxInvoice, "11000000", "1320000", *bare.Number+" 11000000 1320000")
	wantSection(t, "march not creditable", march.InputNotCreditable, "11000000", "1320000", *kept.Number+" 11000000 1320000")
	if march.Balance != "-1320000" {
		t.Errorf("march balance = %s, want -1320000 (only the early bill)", march.Balance)
	}
	// PPN Masukan holds the early, later and unfaktured bills; the uncreditable one is a cost.
	wantLedger(t, "march input", march.InputLedger, "3960000", "2640000")

	april := w.vatReportOf(t, "2026-04")
	wantSection(t, "april input", april.Input, "11000000", "1320000", *later.Number+" 11000000 1320000")
	wantSection(t, "april without faktur", april.InputWithoutTaxInvoice, "0", "0")

	may := w.vatReportOf(t, "2026-05")
	wantSection(t, "may input", may.Input, "11000000", "1320000", *inTime.Number+" 11000000 1320000")
	if may.Input.Rows[0].LateCredit {
		t.Errorf("three months after the Faktur Pajak is marked late")
	}
	june := w.vatReportOf(t, "2026-06")
	wantSection(t, "june input", june.Input, "11000000", "1320000", *tooLate.Number+" 11000000 1320000")
	if !june.Input.Rows[0].LateCredit {
		t.Errorf("four months after the Faktur Pajak is not marked late")
	}
}

func TestVATReportTakesThePPNOfADeductedUangMukaOffTheBillsAndAgreesWithTheLedger(t *testing.T) {
	p := newPaying(t)
	body := depositBody(p.v, "DP-1", "2026-03-10", "30000000", &p.ppn)
	body = withTaxInvoice(body, fakturNumber(1), "2026-03-10")
	deposit := p.postedVendorDeposit(t, body)
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(deposit.ID, deposit.NetPayable)))
	bill := p.postedAPBill(t, withDeposits(
		withTaxInvoice(p.taxedBillOf("INV-1", "2026-03-20", "100000000"), fakturNumber(2), "2026-03-20"),
		deduct(deposit, "30000000")))
	invoice := p.taxedInvoice(t, "2026-03-25", "12000000", 3, "2026-03-25")

	march := p.vatReportOf(t, "2026-03")
	// Deposit 3.300.000 PPN on 27.500.000; bill 11.000.000 less the deposit's 3.300.000.
	wantSection(t, "input", march.Input, "91666667", "11000000",
		*deposit.Number+" 27500000 3300000", *bill.Number+" 64166667 7700000")
	if got := march.Input.Rows[0].Kind; got != "VENDOR_DEPOSIT" {
		t.Errorf("first input kind = %s", got)
	}
	wantSection(t, "output", march.Output, "11000000", "1320000", *invoice.Number+" 11000000 1320000")
	if march.Balance != "-9680000" {
		t.Errorf("balance = %s, want -9680000", march.Balance)
	}
	// Every Faktur Pajak dated as its document and no Jurnal Umum: the books agree.
	wantLedger(t, "input", march.InputLedger, "11000000", "0")
	wantLedger(t, "output", march.OutputLedger, "1320000", "0")
}

func TestVATReportGivesTheDeductionThatUsesUpAUangMukaTheRestOfItsDPP(t *testing.T) {
	p := newPaying(t)
	body := depositBody(p.v, "DP-1", "2026-03-10", "30000000", &p.ppn)
	deposit := p.postedVendorDeposit(t, withTaxInvoice(body, fakturNumber(1), "2026-03-10"))
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(deposit.ID, deposit.NetPayable)))
	var bills []apBill
	for i := 1; i <= 3; i++ {
		bills = append(bills, p.postedAPBill(t, withDeposits(
			withTaxInvoice(p.taxedBillOf(fmt.Sprintf("INV-%d", i), "2026-04-10", "12000000"), fakturNumber(i+1), "2026-04-10"),
			deduct(deposit, "10000000"))))
	}

	// 27.500.000 in three: 9.166.667 twice, and 9.166.666 to the deduction that uses it up.
	april := p.vatReportOf(t, "2026-04")
	wantSection(t, "input", april.Input, "5500000", "660000",
		*bills[0].Number+" 1833333 220000", *bills[1].Number+" 1833333 220000", *bills[2].Number+" 1833334 220000")
}

func TestVATReportTakesBackTheClaimedPPNOfAUangMukaDeductedByAnUncreditableBill(t *testing.T) {
	p := newPaying(t)
	body := depositBody(p.v, "DP-1", "2026-03-10", "30000000", &p.ppn)
	deposit := p.postedVendorDeposit(t, withTaxInvoice(body, fakturNumber(1), "2026-03-10"))
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(deposit.ID, deposit.NetPayable)))
	// No line of it is credited, so no Faktur Pajak is recorded.
	bill := p.taxedBillOf("INV-1", "2026-04-20", "100000000")
	for _, line := range bill["lines"].([]map[string]any) {
		line["ppn_creditable"] = false
	}
	posted := p.postedAPBill(t, withDeposits(bill, deduct(deposit, "30000000")))

	april := p.vatReportOf(t, "2026-04")
	wantSection(t, "input", april.Input, "-27500000", "-3300000", *posted.Number+" -27500000 -3300000")
	wantSection(t, "without faktur", april.InputWithoutTaxInvoice, "0", "0")
	wantSection(t, "not creditable", april.InputNotCreditable, "91666667", "11000000", *posted.Number+" 91666667 11000000")
	wantLedger(t, "input", april.InputLedger, "-3300000", "0")
}

func TestVATReportLeavesOutVoidedDocumentsAndListsThoseVoidedAfterTheMasa(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	within := w.taxedInvoice(t, "2026-03-10", "12000000", 1, "2026-03-10")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, within.ID, within.Version, "2026-03-31", "Salah harga")
	after := w.taxedInvoice(t, "2026-03-11", "6000000", 2, "2026-03-11")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, after.ID, after.Version, "2026-04-05", "Salah harga")
	billed := w.vatBill(t, v, "A", "2026-03-12", "2026-03-12", 3, "2026-03-12", nil)
	apBills.mustVoid(t, w.srv.URL, w.admin, billed.ID, billed.Version, "2026-04-06", "Salah tagihan")

	march := w.vatReportOf(t, "2026-03")
	wantSection(t, "output", march.Output, "0", "0")
	wantSection(t, "input", march.Input, "0", "0")
	if march.Balance != "0" {
		t.Errorf("balance = %s, want 0", march.Balance)
	}
	want := []string{*after.Number + " 660000 2026-04-05", *billed.Number + " 1320000 2026-04-06"}
	if got := voidedLines(march.VoidedLater); !slices.Equal(got, want) {
		t.Errorf("voided later = %q, want %q", got, want)
	}

	april := w.vatReportOf(t, "2026-04")
	wantSection(t, "april output", april.Output, "0", "0")
	if len(april.VoidedLater) != 0 {
		t.Errorf("april voided later = %+v, want none", april.VoidedLater)
	}
}

// The Penerimaan that put an unfaktured Uang Muka Pelanggan in a Masa, voided after it ended (#507).
func TestVATReportListsTheUncountedUangMukaWhoseFirstReceiptWasVoidedAfterTheMasa(t *testing.T) {
	// scenario posts a Uang Muka of 10 Maret and a receipt for it on 12 Maret, voided on voidDate.
	scenario := func(t *testing.T, voidDate string) (world, cashAccount, customerDeposit) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "12000000", &w.ppn))
		receipt := w.postedReceipt(t, bank, "2026-03-12", "1000000", depositReceipt(deposit, "1000000"))
		customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, voidDate, "Salah rekening")
		return w, bank, deposit
	}
	listed := func(t *testing.T, w world, period string, want ...string) {
		t.Helper()
		got := w.vatReportOf(t, period).VoidedLater
		if want == nil {
			want = []string{}
		}
		if lines := voidedLines(got); !slices.Equal(lines, want) {
			t.Errorf("%s voided later = %q, want %q", period, lines, want)
		}
		for _, r := range got {
			if !r.ReceiptVoided {
				t.Errorf("%s voided later %s: receipt_voided = false", period, r.DocumentNumber)
			}
		}
	}
	row := func(d customerDeposit) string { return *d.Number + " 11000000 1320000" }
	gone := func(d customerDeposit) string { return *d.Number + " 1320000 2026-04-05" }

	t.Run("recorded again in April", func(t *testing.T) {
		w, bank, deposit := scenario(t, "2026-04-05")
		w.postedReceipt(t, bank, "2026-04-05", "1000000", depositReceipt(deposit, "1000000"))

		march, april := w.vatReportOf(t, "2026-03"), w.vatReportOf(t, "2026-04")
		wantSection(t, "march output", march.Output, "0", "0")
		wantSection(t, "march not received", march.OutputNotReceived, "0", "0")
		wantSection(t, "april output", april.Output, "11000000", "1320000", row(deposit))
		listed(t, w, "2026-03", gone(deposit))
		listed(t, w, "2026-04")

		book := mustExport(t, w.srv.URL, w.admin, "vat/export?period=2026-03")
		var text []string
		for _, r := range book.rows(t) {
			text = append(text, strings.TrimRight(strings.Join(r, "|"), "|"))
		}
		want := "|Faktur Pajak belum dicatat|" + *deposit.Number + "|10-03-2026|" + w.sinar.Name + "|" + apptest.CustomerNPWP +
			"|11,000,000.00|1,320,000.00|Penerimaan dibatalkan 5 April 2026"
		if !slices.Contains(text, want) {
			t.Errorf("export lacks row %q in\n%s", want, strings.Join(text, "\n"))
		}
	})
	t.Run("never received again: listed once, not also as not received", func(t *testing.T) {
		w, _, deposit := scenario(t, "2026-04-05")

		wantSection(t, "march not received", w.vatReportOf(t, "2026-03").OutputNotReceived, "0", "0")
		listed(t, w, "2026-03", gone(deposit))
	})
	t.Run("voided within its month", func(t *testing.T) {
		w, _, _ := scenario(t, "2026-03-31")

		listed(t, w, "2026-03")
	})
	t.Run("another receipt still counts it in March", func(t *testing.T) {
		w, bank, deposit := scenario(t, "2026-04-05")
		w.postedReceipt(t, bank, "2026-03-25", "1000000", depositReceipt(deposit, "1000000"))

		wantSection(t, "march output", w.vatReportOf(t, "2026-03").Output, "11000000", "1320000", row(deposit))
		listed(t, w, "2026-03")
	})
	t.Run("an earlier receipt counts it in February", func(t *testing.T) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-02-10", "12000000", &w.ppn))
		w.postedReceipt(t, bank, "2026-02-12", "1000000", depositReceipt(deposit, "1000000"))
		mistake := w.postedReceipt(t, bank, "2026-03-12", "1000000", depositReceipt(deposit, "1000000"))
		customerPayments.mustVoid(t, w.srv.URL, w.admin, mistake.ID, mistake.Version, "2026-04-05", "Salah rekening")

		listed(t, w, "2026-02")
		listed(t, w, "2026-03")
	})
	t.Run("voided twice in a row: each month that had counted it lists it", func(t *testing.T) {
		w, bank, deposit := scenario(t, "2026-04-05")
		second := w.postedReceipt(t, bank, "2026-04-05", "1000000", depositReceipt(deposit, "1000000"))
		customerPayments.mustVoid(t, w.srv.URL, w.admin, second.ID, second.Version, "2026-05-05", "Salah rekening")
		w.postedReceipt(t, bank, "2026-05-05", "1000000", depositReceipt(deposit, "1000000"))

		listed(t, w, "2026-03", gone(deposit))
		listed(t, w, "2026-04", *deposit.Number+" 1320000 2026-05-05")
		listed(t, w, "2026-05")
	})
	t.Run("a receipt of April taken while the March one stood never counted it", func(t *testing.T) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "12000000", &w.ppn))
		w.postedReceipt(t, bank, "2026-03-12", "1000000", depositReceipt(deposit, "1000000"))
		second := w.postedReceipt(t, bank, "2026-04-05", "1000000", depositReceipt(deposit, "1000000"))
		customerPayments.mustVoid(t, w.srv.URL, w.admin, second.ID, second.Version, "2026-05-05", "Salah rekening")

		listed(t, w, "2026-04")
	})
	t.Run("recorded again dated February: March still lists it", func(t *testing.T) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-02-10", "12000000", &w.ppn))
		receipt := w.postedReceipt(t, bank, "2026-03-12", "1000000", depositReceipt(deposit, "1000000"))
		customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, "2026-04-05", "Salah tanggal")
		w.postedReceipt(t, bank, "2026-02-12", "1000000", depositReceipt(deposit, "1000000"))

		wantSection(t, "february output", w.vatReportOf(t, "2026-02").Output, "11000000", "1320000", row(deposit))
		listed(t, w, "2026-03", gone(deposit))
	})
	t.Run("a Faktur Pajak of April beside another receipt of March", func(t *testing.T) {
		w, bank, deposit := scenario(t, "2026-04-05")
		w.postedReceipt(t, bank, "2026-03-25", "1000000", depositReceipt(deposit, "1000000"))
		if res := recordDepositTaxInvoice(t, w, w.admin, deposit.ID, taxInvoiceNumber, "2026-04-05"); res.status != http.StatusOK {
			t.Fatalf("record: status %d body %s", res.status, res.body)
		}

		listed(t, w, "2026-03")
	})
	for name, c := range map[string]struct {
		date           string
		listedInMarch  bool
		februaryOutput bool
	}{
		"a Faktur Pajak of March":    {date: "2026-03-12"},
		"a Faktur Pajak of February": {date: "2026-02-27", februaryOutput: true},
		"a Faktur Pajak of April":    {date: "2026-04-05", listedInMarch: true},
	} {
		t.Run(name, func(t *testing.T) {
			w, _, deposit := scenario(t, "2026-04-05")
			if res := recordDepositTaxInvoice(t, w, w.admin, deposit.ID, taxInvoiceNumber, c.date); res.status != http.StatusOK {
				t.Fatalf("record: status %d body %s", res.status, res.body)
			}

			if c.listedInMarch {
				listed(t, w, "2026-03", gone(deposit))
			} else {
				listed(t, w, "2026-03")
			}
			if c.februaryOutput {
				listed(t, w, "2026-02")
			}
		})
	}
}

func TestVATReportOfAMasaWithNothingAndItsRefusals(t *testing.T) {
	w := newWorld(t)
	empty := w.vatReportOf(t, "2026-07")
	for name, s := range map[string]vatSection{
		"output": empty.Output, "credit notes": empty.CreditNotes, "input": empty.Input,
		"without faktur": empty.InputWithoutTaxInvoice, "not creditable": empty.InputNotCreditable,
	} {
		wantSection(t, name, s, "0", "0")
	}
	if empty.Balance != "0" || len(empty.VoidedLater) != 0 {
		t.Errorf("empty month = %+v", empty)
	}
	wantLedger(t, "output", empty.OutputLedger, "0", "0")
	wantLedger(t, "input", empty.InputLedger, "0", "0")

	grantUser(t, w.Pool, "staf@jsm.co.id", map[string][]string{"Tanpa Laporan": {"journal_entry.read"}})
	staff := loginAs(t, w.srv.URL, "staf@jsm.co.id")
	for _, path := range []string{"vat", "vat/export"} {
		if res := getReport(t, w.srv.URL, staff, path+"?period=2026-03"); res.status != http.StatusForbidden {
			t.Errorf("%s without financial_report.read: status %d, want 403", path, res.status)
		}
		for _, period := range []string{"2026-13", "Maret", "2026-3", "2026-03-01"} {
			res := getReport(t, w.srv.URL, w.admin, path+"?period="+period)
			if res.status != http.StatusUnprocessableEntity || res.fieldMessage(t, "period") == "" {
				t.Errorf("%s?period=%s: status %d body %s, want 422 on period", path, period, res.status, res.body)
			}
		}
	}
}

func TestVATReportExportCarriesTheFiguresOfTheScreen(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	invoice := w.taxedInvoice(t, "2026-03-10", "12000000", 1, "2026-03-10")
	bare := w.taxedInvoice(t, "2026-03-20", "6000000", 0, "")
	bill := w.vatBill(t, v, "A", "2026-03-12", "2026-03-12", 2, "2026-03-12", nil)
	// Claimed five months after its Faktur Pajak, and voided in April.
	gone := w.vatBill(t, v, "B", "2026-03-13", "2026-03-13", 3, "2025-10-15", nil)
	apBills.mustVoid(t, w.srv.URL, w.admin, gone.ID, gone.Version, "2026-04-06", "Salah tagihan")
	ledger := w.vatReportOf(t, "2026-03")
	out, in := ledger.OutputLedger.Account, ledger.InputLedger.Account

	book := mustExport(t, w.srv.URL, w.admin, "vat/export?period=2026-03")
	if book.filename != "Laporan-PPN_2026-03.xlsx" {
		t.Errorf("filename = %q", book.filename)
	}
	if kop := book.kop(t); !slices.Contains(kop, "Laporan PPN") || !slices.Contains(kop, "Masa Pajak Maret 2026") {
		t.Errorf("kop = %q", kop)
	}
	var text []string
	for _, row := range book.rows(t) {
		text = append(text, strings.TrimRight(strings.Join(row, "|"), "|"))
	}
	for _, want := range []string{
		"PPN Keluaran",
		"10-03-2026|" + fakturNumber(1) + "|" + *invoice.Number + "|10-03-2026|" + w.sinar.Name + "|" + apptest.CustomerNPWP + "|11,000,000.00|1,320,000.00",
		"|Faktur Pajak belum dicatat|" + *bare.Number + "|20-03-2026|" + w.sinar.Name + "|" + apptest.CustomerNPWP + "|5,500,000.00|660,000.00",
		"Jumlah PPN Keluaran||||||16,500,000.00|1,980,000.00",
		"12-03-2026|" + fakturNumber(2) + "|" + *bill.Number + "|12-03-2026|" + v.Name + "|" + *v.NPWP + "|11,000,000.00|1,320,000.00",
		"Jumlah PPN Masukan||||||11,000,000.00|1,320,000.00",
		"Kurang bayar|||||||660,000.00",
		"Dibatalkan sesudah masa ini",
		"Dokumen berikut, atau penerimaan uang mukanya, di-void sesudah masa ini berakhir. SPT masa ini mungkin perlu dibetulkan.",
		"15-10-2025|" + fakturNumber(3) + "|" + *gone.Number + "|13-03-2026|" + v.Name + "|" + *v.NPWP + "|11,000,000.00|1,320,000.00|Dibatalkan 6 April 2026, dikreditkan lewat 3 masa",
		"Pembanding buku besar",
		"PPN Keluaran — " + out.Code + " " + out.Name,
		"Mutasi buku besar PPN Keluaran|||||||1,980,000.00",
		"Di laporan PPN Keluaran|||||||1,980,000.00",
		"Selisih PPN Keluaran|||||||0.00",
		"PPN Masukan — " + in.Code + " " + in.Name,
		"Mutasi buku besar PPN Masukan|||||||2,640,000.00",
		"Di laporan PPN Masukan|||||||1,320,000.00",
		"Selisih PPN Masukan|||||||1,320,000.00",
		"Selisih wajar bila tanggal Faktur Pajak berbeda bulan dengan dokumennya, ada Jurnal Umum, Kas Keluar, atau Kas Masuk ke Akun PPN (misalnya setoran PPN), PPN Masukan belum punya Faktur Pajak, uang muka belum diterima atau diterima di bulan lain, atau dokumen di-void di bulan lain.",
		"Bahan mengisi SPT Masa PPN. Kompensasi lebih bayar masa lalu tidak dihitung. PPN Masukan tanpa Faktur Pajak, PPN yang tidak dapat dikreditkan, dan PPN uang muka yang belum diterima tidak dijumlahkan.",
	} {
		if !slices.Contains(text, want) {
			t.Errorf("export lacks row %q in\n%s", want, strings.Join(text, "\n"))
		}
	}
}
