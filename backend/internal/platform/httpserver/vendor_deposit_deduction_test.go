// Pemotongan Uang Muka Vendor di Tagihan Vendor (spec #436, #450): a paid Vendor Deposit is deducted
// from an AP Bill of the same Vendor, with its PPN and PPh 23 in proportion.
package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"testing"
)

type apBillDeposit struct {
	VendorDepositID  string `json:"vendor_deposit_id"`
	Number           string `json:"number"`
	VendorBillNumber string `json:"vendor_bill_number"`
	Amount           string `json:"amount"`
	PPNAmount        string `json:"ppn_amount"`
	PPh23Amount      string `json:"pph23_amount"`
}

type depositBalance struct {
	Remaining string `json:"remaining"`
	Uses      []struct {
		APBillID    string `json:"ap_bill_id"`
		Number      string `json:"number"`
		PostingDate string `json:"posting_date"`
		Amount      string `json:"amount"`
	} `json:"uses"`
}

func deduct(d vendorDeposit, amount string) map[string]any {
	return map[string]any{"vendor_deposit_id": d.ID, "amount": amount}
}

func withDeposits(body map[string]any, deposits ...map[string]any) map[string]any {
	body["deposits"] = deposits
	return body
}

// paidDeposit posts a Uang Muka Vendor of amount booked on date and pays all of it, cash being its
// Utang ke Vendor, on paidOn.
func (p paying) paidDeposit(t *testing.T, number, date, amount string, tax *taxCode, paidOn string) (vendorDeposit, vendorPayment) {
	t.Helper()
	deposit := p.postedVendorDeposit(t, depositBody(p.v, number, date, amount, tax))
	payment := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, paidOn, depositAllocation(deposit.ID, deposit.NetPayable)))
	return deposit, payment
}

// taxedBillOf is an AP Bill of one service of price with PPN and PPh 23, booked on date.
func (p paying) taxedBillOf(number, date, price string) map[string]any {
	return apBillBody(p.v, number, date, date, apLine(p.salaries, "Jasa", "1", price, &p.ppn))
}

func (w world) vendorDepositBalance(t *testing.T, id string) depositBalance {
	t.Helper()
	got := decodeInto[struct {
		Balance *depositBalance `json:"balance"`
	}](t, vendorDeposits.mustGet(t, w.srv.URL, w.admin, id))
	if got.Balance == nil {
		t.Fatalf("vendor deposit %s: no balance", id)
	}
	return *got.Balance
}

func (w world) refusedAPBillSubmit(t *testing.T, body map[string]any) response {
	t.Helper()
	draft := w.createAPBill(t, body)
	return apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
}

func depositTotals(b apBill) []string {
	return []string{b.TotalDeposit, b.TotalDepositPPN, b.TotalDepositPPh23, b.NetPayable}
}

func TestAnAPBillDeductsAPaidVendorDepositWithItsPPNAndPPh23(t *testing.T) {
	p := newPaying(t)
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "30000000", &p.ppn, "2026-03-12")

	draft := p.createAPBill(t, withDeposits(p.taxedBillOf("INV-1", "2026-03-20", "100000000"), deduct(deposit, "30000000")))

	want := []string{"30000000", "3300000", "600000", "76300000"}
	if got := depositTotals(draft); !slices.Equal(got, want) {
		t.Fatalf("draft deposit, its PPN and PPh 23, payable = %v, want %v", got, want)
	}
	if draft.TotalPPN != "11000000" || draft.TotalPPh23 != "2000000" || draft.Total != "111000000" {
		t.Errorf("draft PPN %s, PPh 23 %s, total %s, want the bill's own figures", draft.TotalPPN, draft.TotalPPh23, draft.Total)
	}
	wantDeposits := []apBillDeposit{{
		VendorDepositID: deposit.ID, Number: valueOf(deposit.Number), VendorBillNumber: "DP-1",
		Amount: "30000000", PPNAmount: "3300000", PPh23Amount: "600000",
	}}
	if !slices.Equal(draft.Deposits, wantDeposits) {
		t.Errorf("deposits = %+v, want %+v", draft.Deposits, wantDeposits)
	}

	posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))

	wantLines := "6101 DEBIT IDR@1 100000000=100000000 - Jasa; " +
		"1401 DEBIT IDR@1 11000000=11000000 - -; " +
		"2110 CREDIT IDR@1 2000000=2000000 - -; " +
		"1402 CREDIT IDR@1 30000000=30000000 - " + valueOf(deposit.Number) + "; " +
		"1401 CREDIT IDR@1 3300000=3300000 - -; " +
		"2110 DEBIT IDR@1 600000=600000 - -; " +
		"2001 CREDIT IDR@1 76300000=76300000 - INV-1; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	for account, want := range map[account]string{
		p.purchaseDeposit: "0", p.inputVAT: "11000000 DEBIT", p.pph23Payable: "2000000 CREDIT", p.payables: "76300000 CREDIT",
	} {
		if got := p.accountBalance(t, account); got != want {
			t.Errorf("balance of %s = %s, want %s", account.Code, got, want)
		}
	}
	if got := p.settlementOf(t, posted); got != "76300000 UNPAID " {
		t.Errorf("settlement = %q, want 76300000 UNPAID", got)
	}
	balance := p.vendorDepositBalance(t, deposit.ID)
	if balance.Remaining != "0" || len(balance.Uses) != 1 || balance.Uses[0].APBillID != posted.ID ||
		balance.Uses[0].Number != valueOf(posted.Number) || balance.Uses[0].Amount != "30000000" {
		t.Errorf("balance = %+v, want nothing left and the bill named", balance)
	}
}

func TestThreePartialVendorDepositDeductionsLeaveNoRounding(t *testing.T) {
	p := newPaying(t)
	// PPN 110 and PPh 23 20 of 1.000: thirds of them round to 37 and 7, so the last takes 36 and 6.
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "1000", &p.ppn, "2026-03-12")
	var drafts []apBill
	for i, amount := range []string{"333", "333", "334"} {
		number := []string{"INV-1", "INV-2", "INV-3"}[i]
		drafts = append(drafts, p.createAPBill(t, withDeposits(p.taxedBillOf(number, "2026-03-20", "10000"), deduct(deposit, amount))))
	}

	var shares []string
	for i, draft := range drafts {
		posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))
		shares = append(shares, posted.TotalDepositPPN+"/"+posted.TotalDepositPPh23)
		if i == 1 {
			if got := p.vendorDepositBalance(t, deposit.ID).Remaining; got != "334" {
				t.Errorf("left after two = %s, want 334", got)
			}
		}
	}

	if want := []string{"37/7", "37/7", "36/6"}; !slices.Equal(shares, want) {
		t.Errorf("PPN/PPh 23 of the three = %v, want %v", shares, want)
	}
	if got := p.accountBalance(t, p.purchaseDeposit); got != "0" {
		t.Errorf("Uang Muka Pembelian = %s, want 0", got)
	}
	// 110 of the deposit and 1.100 of each bill less what it took of the deposit's.
	if got := p.accountBalance(t, p.inputVAT); got != "3300 DEBIT" {
		t.Errorf("PPN Masukan = %s, want 3300 DEBIT", got)
	}
	if got := p.vendorDepositBalance(t, deposit.ID); got.Remaining != "0" || len(got.Uses) != 3 {
		t.Errorf("balance = %+v, want nothing left of three uses", got)
	}
	wantRefusal(t, p.refusedAPBillSubmit(t, withDeposits(p.taxedBillOf("INV-4", "2026-03-20", "10000"), deduct(deposit, "1"))),
		"deposits.0.amount: melebihi sisa uang muka "+valueOf(deposit.Number)+", yaitu 0,00")
}

func TestAVendorDepositWithPPNNotCreditedIsDeductedWithItsPPN(t *testing.T) {
	p := newPaying(t)
	body := depositBody(p.v, "DP-1", "2026-03-10", "1000000", &p.ppn)
	body["ppn_creditable"] = false
	deposit := p.postedVendorDeposit(t, body)
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(deposit.ID, deposit.NetPayable)))

	posted := p.postedAPBill(t, withDeposits(p.splitBill("INV-1", "2026-03-20", "500000", "1500000"), deduct(deposit, "500000")))

	wantLines := "6101 DEBIT IDR@1 555000=555000 - Jasa; " +
		"6101 DEBIT IDR@1 1500000=1500000 - Jasa; " +
		"1401 DEBIT IDR@1 165000=165000 - -; " +
		"2110 CREDIT IDR@1 40000=40000 - -; " +
		"1402 CREDIT IDR@1 555000=555000 - " + valueOf(deposit.Number) + "; " +
		"2110 DEBIT IDR@1 10000=10000 - -; " +
		"2001 CREDIT IDR@1 1635000=1635000 - INV-1; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	// Half of the Nominal is left, and with it half of the PPN that was added to the Uang Muka.
	if got := p.accountBalance(t, p.purchaseDeposit); got != "555000 DEBIT" {
		t.Errorf("Uang Muka Pembelian = %s, want 555000 DEBIT", got)
	}
	if got := p.vendorDepositBalance(t, deposit.ID).Remaining; got != "500000" {
		t.Errorf("left = %s, want 500000", got)
	}
}

// uncreditedDeposit posts and pays a Uang Muka Vendor of amount whose PPN cannot be credited.
func (p paying) uncreditedDeposit(t *testing.T, number, amount string) vendorDeposit {
	t.Helper()
	body := depositBody(p.v, number, "2026-03-10", amount, &p.ppn)
	body["ppn_creditable"] = false
	deposit := p.postedVendorDeposit(t, body)
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(deposit.ID, deposit.NetPayable)))
	return deposit
}

// splitBill is taxedBillOf in two lines: uncredited, whose PPN cannot be credited, and credited.
func (p paying) splitBill(number, date, uncredited, credited string) map[string]any {
	line := apLine(p.salaries, "Jasa", "1", uncredited, &p.ppn)
	line["ppn_creditable"] = false
	return apBillBody(p.v, number, date, date, line, apLine(p.salaries, "Jasa", "1", credited, &p.ppn))
}

func uncreditedRefusal(deposits, lines string) string {
	return "total_ppn: PPN uang muka yang tidak dikreditkan (" + deposits + ") melebihi PPN baris tagihan yang tidak dikreditkan (" +
		lines + "); pisahkan baris senilai uang muka, lalu tandai PPN-nya tidak dapat dikreditkan " +
		"(bila masih selisih karena pembulatan, samakan PPN baris itu dengan PPN uang muka)"
}

func TestAnAPBillCreditsNoPPNAlreadyPaidOnAnUncreditedVendorDeposit(t *testing.T) {
	p := newPaying(t)
	deposit := p.uncreditedDeposit(t, "DP-1", "30000000")

	res := p.refusedAPBillSubmit(t, withDeposits(p.taxedBillOf("INV-1", "2026-03-20", "100000000"), deduct(deposit, "30000000")))
	wantRefusal(t, res, uncreditedRefusal("3.300.000,00", "0,00"))

	posted := p.postedAPBill(t, withDeposits(p.splitBill("INV-2", "2026-03-20", "30000000", "70000000"), deduct(deposit, "30000000")))

	wantLines := "6101 DEBIT IDR@1 33300000=33300000 - Jasa; " +
		"6101 DEBIT IDR@1 70000000=70000000 - Jasa; " +
		"1401 DEBIT IDR@1 7700000=7700000 - -; " +
		"2110 CREDIT IDR@1 2000000=2000000 - -; " +
		"1402 CREDIT IDR@1 33300000=33300000 - " + valueOf(deposit.Number) + "; " +
		"2110 DEBIT IDR@1 600000=600000 - -; " +
		"2001 CREDIT IDR@1 76300000=76300000 - INV-2; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
}

func TestAnAPBillSumsThePPNOfEveryUncreditedVendorDepositItDeducts(t *testing.T) {
	p := newPaying(t)
	first := p.uncreditedDeposit(t, "DP-1", "1000000")
	second := p.uncreditedDeposit(t, "DP-2", "2000000")
	deductions := []map[string]any{deduct(first, "500000"), deduct(second, "2000000")}

	// 55.000 of half the first and 220.000 of the second; the line of 2.000.000 covers only the second.
	res := p.refusedAPBillSubmit(t, withDeposits(p.splitBill("INV-1", "2026-03-20", "2000000", "1000000"), deductions...))
	wantRefusal(t, res, uncreditedRefusal("275.000,00", "220.000,00"))

	p.postedAPBill(t, withDeposits(p.splitBill("INV-2", "2026-03-20", "2500000", "500000"), deductions...))
}

func TestPostingAnAPBillRechecksThePPNOfItsUncreditedVendorDeposit(t *testing.T) {
	p := newPaying(t)
	// PPN 110 of 1.000: 338 of it takes 37, but 38 once two of 331 took 36 each.
	deposit := p.uncreditedDeposit(t, "DP-1", "1000")
	bill := func(number, amount string) apBill {
		return p.createAPBill(t, withDeposits(p.splitBill(number, "2026-03-20", amount, "10000"), deduct(deposit, amount)))
	}
	first := bill("INV-1", "338")
	last := decodeInto[apBill](t, apBills.mustTransition(t, p.srv.URL, p.admin, "submit", first.ID, first.Version))
	for _, number := range []string{"INV-2", "INV-3"} {
		draft := bill(number, "331")
		apBills.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version)
	}

	wantRefusal(t, apBills.transition(t, p.srv.URL, p.admin, "post", last.ID, last.Version), uncreditedRefusal("38,00", "37,00"))

	// The rupiah the rounding leaves is typed on the line, as the refusal says.
	body := p.splitBill("INV-4", "2026-03-20", "338", "10000")
	body["lines"].([]map[string]any)[0]["ppn_amount"] = "38"
	p.postedAPBill(t, withDeposits(body, deduct(deposit, "338")))
}

func TestSavingAnAPBillRefusesAVendorDepositItCannotName(t *testing.T) {
	p := newPaying(t)
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "1000", nil, "2026-03-12")
	draftDeposit := p.createVendorDeposit(t, depositBody(p.v, "DP-2", "2026-03-10", "1000", nil))
	other := createVendor(t, p.srv.URL, p.admin, vendorBody("LAIN-1"))
	others := p.postedVendorDeposit(t, depositBody(other, "DP-3", "2026-03-10", "1000", nil))
	bill := p.taxedBillOf("INV-1", "2026-03-20", "10000")

	res := apBills.create(t, p.srv.URL, p.admin, withDeposits(bill,
		deduct(others, "100"), deduct(draftDeposit, "100"), deduct(deposit, "0"), deduct(deposit, "1.555")))

	want := []string{
		"deposits.0.vendor_deposit_id", "deposits.1.vendor_deposit_id", "deposits.2.amount",
		"deposits.3.amount", "deposits.3.vendor_deposit_id",
	}
	got := res.invalidFields(t)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v", got, want)
	}
}

func TestAnAPBillRefusesAVendorDepositNotPaidByItsPostingDate(t *testing.T) {
	p := newPaying(t)
	unpaid := p.postedVendorDeposit(t, depositBody(p.v, "DP-1", "2026-03-10", "1000", nil))
	partly := p.postedVendorDeposit(t, depositBody(p.v, "DP-2", "2026-03-10", "1000", nil))
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", depositAllocation(partly.ID, "999")))
	late, _ := p.paidDeposit(t, "DP-3", "2026-03-10", "1000", nil, "2026-03-25")
	later, _ := p.paidDeposit(t, "DP-4", "2026-03-21", "1000", nil, "2026-03-22")

	res := p.refusedAPBillSubmit(t, withDeposits(p.bareBill("INV-1", "2026-03-20", "10000"),
		deduct(unpaid, "100"), deduct(partly, "100"), deduct(late, "100"), deduct(later, "100")))

	wantRefusal(t, res, "deposits.0.vendor_deposit_id: uang muka "+valueOf(unpaid.Number)+" belum lunas")
	wantRefusal(t, res, "deposits.1.vendor_deposit_id: uang muka "+valueOf(partly.Number)+" belum lunas")
	wantRefusal(t, res, "deposits.2.vendor_deposit_id: uang muka "+valueOf(late.Number)+
		" baru lunas 25 Mar 2026, sesudah tanggal pembukuan 20 Mar 2026")
	wantRefusal(t, res, "deposits.3.vendor_deposit_id: uang muka "+valueOf(later.Number)+
		" dibukukan 21 Mar 2026, sesudah tanggal pembukuan 20 Mar 2026")
	// Paid on the posting date itself is paid.
	p.postedAPBill(t, withDeposits(p.bareBill("INV-2", "2026-03-25", "10000"), deduct(late, "100")))
}

// bareBill is an AP Bill of one service of price without tax, booked on date.
func (p paying) bareBill(number, date, price string) map[string]any {
	return apBillBody(p.v, number, date, date, apLine(p.salaries, "Jasa", "1", price, nil))
}

func TestAnAPBillKeepsItsTaxesAndDebtNotBelowZeroAfterAVendorDeposit(t *testing.T) {
	p := newPaying(t)
	taxed, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "1000000", &p.ppn, "2026-03-12")
	bare, _ := p.paidDeposit(t, "DP-2", "2026-03-10", "1000000", nil, "2026-03-12")

	res := p.refusedAPBillSubmit(t, withDeposits(p.bareBill("INV-1", "2026-03-20", "5000000"), deduct(taxed, "1000000")))
	wantRefusal(t, res, "total_ppn: PPN tagihan sesudah dipotong uang muka tidak boleh negatif")
	wantRefusal(t, res, "total_pph23: PPh 23 tagihan sesudah dipotong uang muka tidak boleh negatif")

	res = p.refusedAPBillSubmit(t, withDeposits(p.bareBill("INV-2", "2026-03-20", "500000"), deduct(bare, "1000000")))
	wantRefusal(t, res, "total: Utang ke Vendor tidak boleh kurang dari 0")

	// A bill wholly paid in advance owes nothing and posts no Utang Usaha line.
	posted := p.postedAPBill(t, withDeposits(p.bareBill("INV-3", "2026-03-20", "1000000"), deduct(bare, "1000000")))
	want := "6101 DEBIT IDR@1 1000000=1000000 - Jasa; 1402 CREDIT IDR@1 1000000=1000000 - " + valueOf(bare.Number) + "; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want || posted.NetPayable != "0" {
		t.Errorf("payable %s, journal =\n%s\nwant 0 and\n%s", posted.NetPayable, got, want)
	}
}

func TestVoidingAnAPBillReturnsTheRestOfItsVendorDeposit(t *testing.T) {
	p := newPaying(t)
	deposit, payment := p.paidDeposit(t, "DP-1", "2026-03-10", "1000", nil, "2026-03-12")
	bill := p.postedAPBill(t, withDeposits(p.bareBill("INV-1", "2026-03-20", "10000"), deduct(deposit, "600")))

	vendorPayments.mustRefuseVoid(t, p.srv.URL, p.admin, payment.ID, payment.Version,
		voidRefusal{date: "2026-03-31", reason: "x", code: "VENDOR_DEPOSIT_USED", fields: []string{"vendor_deposit VENDOR_DEPOSIT_USED"}})
	vendorDeposits.mustRefuseVoid(t, p.srv.URL, p.admin, deposit.ID, deposit.Version, voidRefusal{
		date: "2026-03-31", reason: "x", code: "DOCUMENT_SETTLED",
		fields: []string{"vendor_payment DOCUMENT_SETTLED", "vendor_deposit VENDOR_DEPOSIT_USED"},
	})

	apBills.mustVoid(t, p.srv.URL, p.admin, bill.ID, bill.Version, "2026-03-28", "Salah input")

	if got := p.vendorDepositBalance(t, deposit.ID); got.Remaining != "1000" || len(got.Uses) != 0 {
		t.Errorf("balance after the void = %+v, want all 1000 back", got)
	}
	if got := p.accountBalance(t, p.purchaseDeposit); got != "1000 DEBIT" {
		t.Errorf("Uang Muka Pembelian = %s, want 1000 DEBIT", got)
	}
	// The voided bill still stands in the ledger until 28 March, so neither may its payment be taken
	// back before that, nor another bill deduct what is left by then (#460).
	vendorPayments.mustRefuseVoid(t, p.srv.URL, p.admin, payment.ID, payment.Version,
		voidRefusal{date: "2026-03-27", reason: "x", code: "VENDOR_DEPOSIT_USED", fields: []string{"void_date VENDOR_DEPOSIT_USED"}})
	wantRefusal(t, p.refusedAPBillSubmit(t, withDeposits(p.bareBill("INV-2", "2026-03-22", "10000"), deduct(deposit, "500"))),
		"posting_date: tanggal pembukuan 22 Mar 2026 membuat sisa uang muka "+valueOf(deposit.Number)+
			" minus, karena Tagihan Vendor "+valueOf(bill.Number)+" baru dibatalkan 28 Mar 2026; pakai tanggal 28 Mar 2026 atau sesudahnya")
	// What the voided bill did not take is free on any date.
	p.postedAPBill(t, withDeposits(p.bareBill("INV-3", "2026-03-22", "10000"), deduct(deposit, "400")))
	p.postedAPBill(t, withDeposits(p.bareBill("INV-4", "2026-03-28", "10000"), deduct(deposit, "600")))
}

func TestPostingAnAPBillRechecksWhatItsVendorDepositStillHolds(t *testing.T) {
	p := newPaying(t)
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "1000", nil, "2026-03-12")
	var submitted []apBill
	for _, number := range []string{"INV-1", "INV-2"} {
		draft := p.createAPBill(t, withDeposits(p.bareBill(number, "2026-03-20", "10000"), deduct(deposit, "1000")))
		submitted = append(submitted, decodeInto[apBill](t, apBills.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version)))
	}
	apBills.mustTransition(t, p.srv.URL, p.admin, "post", submitted[0].ID, submitted[0].Version)

	res := apBills.transition(t, p.srv.URL, p.admin, "post", submitted[1].ID, submitted[1].Version)

	wantRefusal(t, res, "deposits.0.amount: melebihi sisa uang muka "+valueOf(deposit.Number)+", yaitu 0,00")
}

func TestVendorWithholdingsTakeTheNetPPh23OfAnAPBillAfterItsVendorDeposit(t *testing.T) {
	p := newPaying(t)
	service := createTaxCode(t, p.srv.URL, p.admin, map[string]any{
		"code": "PPH23", "name": "PPh 23 tanpa PPN", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0", "pph23_rate": "0.02",
	})
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "500000", &service, "2026-03-12")
	withheld := func(number, price, amount string) apBill {
		return p.postedAPBill(t, withDeposits(
			apBillBody(p.v, number, "2026-03-20", "2026-03-20", apLine(p.salaries, "Jasa", "1", price, &service)), deduct(deposit, amount)))
	}
	part := withheld("INV-1", "1000000", "200000")
	// Wholly paid in advance, so its PPh 23 is all on the deposit: there is no Bukti Potong to make.
	withheld("INV-2", "300000", "300000")

	page := decodeInto[vendorWithholdingPage](t, listVendorWithholdings(t, p.srv.URL, p.admin, ""))

	var rows []string
	for _, i := range page.Items {
		rows = append(rows, i.APBillID+" "+i.Base+"/"+i.PPh23)
	}
	want := []string{deposit.ID + " 500000/10000", part.ID + " 800000/16000"}
	slices.Sort(rows)
	slices.Sort(want)
	if !slices.Equal(rows, want) || page.TotalBase != "1300000" || page.TotalPPh23 != "26000" {
		t.Errorf("rows = %v, totals %s/%s, want %v and 1300000/26000", rows, page.TotalBase, page.TotalPPh23, want)
	}
}

func TestOpenVendorDepositsOfAVendorSayWhatIsLeftAndSinceWhenTheyArePaid(t *testing.T) {
	p := newPaying(t)
	paid, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "1000000", &p.ppn, "2026-03-12")
	unpaid := p.postedVendorDeposit(t, depositBody(p.v, "DP-2", "2026-03-11", "500", nil))
	used, _ := p.paidDeposit(t, "DP-3", "2026-03-10", "700", nil, "2026-03-12")
	p.createVendorDeposit(t, depositBody(p.v, "DP-4", "2026-03-10", "1000", nil))
	p.postedAPBill(t, withDeposits(p.bareBill("INV-1", "2026-03-20", "10000"), deduct(used, "700")))
	p.postedAPBill(t, withDeposits(p.taxedBillOf("INV-2", "2026-03-20", "1000000"), deduct(paid, "400000")))

	query := url.Values{"vendor_id": {p.v.ID}}
	res := call(t, http.MethodGet, p.srv.URL+"/api/v1/ap-bills/open-deposits?"+query.Encode(), nil, p.admin)

	if res.status != http.StatusOK {
		t.Fatalf("open deposits: status %d body %s, want 200", res.status, res.body)
	}
	type openDeposit struct {
		ID           string  `json:"id"`
		Amount       string  `json:"amount"`
		PPNAmount    string  `json:"ppn_amount"`
		PPh23Amount  string  `json:"pph23_amount"`
		Remaining    string  `json:"remaining"`
		RemainingPPN string  `json:"remaining_ppn"`
		RemainingPPh string  `json:"remaining_pph23"`
		PaidOn       *string `json:"paid_on"`
	}
	var got []string
	for _, d := range decodeInto[struct {
		Items []openDeposit `json:"items"`
	}](t, res).Items {
		got = append(got, d.ID+" "+d.Amount+"/"+d.PPNAmount+"/"+d.PPh23Amount+" "+
			d.Remaining+"/"+d.RemainingPPN+"/"+d.RemainingPPh+" "+valueOf(d.PaidOn))
	}
	want := []string{
		paid.ID + " 1000000/110000/20000 600000/66000/12000 2026-03-12",
		unpaid.ID + " 500/0/0 500/0/0 -",
	}
	if !slices.Equal(got, want) {
		t.Errorf("open deposits =\n%q\nwant\n%q", got, want)
	}
}

func TestAVendorDepositDeductionCreditsTheAccountTheDepositDebited(t *testing.T) {
	p := newPaying(t)
	deposit, _ := p.paidDeposit(t, "DP-1", "2026-03-10", "30000000", nil, "2026-03-12")
	// PURCHASE_DEPOSIT stays open (ADR 0021): a later Uang Muka may go to another Account.
	other := createAccount(t, p.srv.URL, p.admin, map[string]any{
		"code": "1403", "name": "Uang Muka Pembelian Lain", "account_type": "ASSET", "is_postable": true,
		"report_line": "OTHER_CURRENT_ASSETS",
	})
	mapping := mappingOf(t, listAccountMappings(t, p.srv.URL, p.admin), "PURCHASE_DEPOSIT")
	if res := mapAccount(t, p.srv.URL, p.admin, "PURCHASE_DEPOSIT", other.ID, mapping.Version); res.status != http.StatusOK {
		t.Fatalf("remap PURCHASE_DEPOSIT: status %d; body %s", res.status, res.body)
	}

	draft := p.createAPBill(t, withDeposits(p.taxedBillOf("INV-1", "2026-03-20", "100000000"), deduct(deposit, "30000000")))
	apBills.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version)

	for account, want := range map[account]string{p.purchaseDeposit: "0", other: "0"} {
		if got := p.accountBalance(t, account); got != want {
			t.Errorf("balance of %s = %s, want %s", account.Code, got, want)
		}
	}
}
