package httpserver_test

import (
	"net/http"
	"slices"
	"testing"
)

const vendorDeposits documentClient = "/api/v1/vendor-deposits"

type vendorDeposit struct {
	ID               string  `json:"id"`
	DraftCode        string  `json:"draft_code"`
	Number           *string `json:"number"`
	Status           string  `json:"status"`
	VendorBillNumber string  `json:"vendor_bill_number"`
	Description      string  `json:"description"`
	Amount           string  `json:"amount"`
	DPPAmount        string  `json:"dpp_amount"`
	PPNAmount        string  `json:"ppn_amount"`
	PPh23Amount      string  `json:"pph23_amount"`
	PPNOverridden    bool    `json:"ppn_overridden"`
	PPNCreditable    bool    `json:"ppn_creditable"`
	Total            string  `json:"total"`
	NetPayable       string  `json:"net_payable"`
	Duplicates       []struct {
		Kind      string `json:"kind"`
		DraftCode string `json:"draft_code"`
	} `json:"duplicates"`
	Settlement *apBillSettlement `json:"settlement"`
	Version    int               `json:"version"`
	Trail      documentTrail     `json:"trail"`
}

// depositBody is a Uang Muka Vendor of amount, dated and booked on date.
func depositBody(v vendor, number, date, amount string, tax *taxCode) map[string]any {
	body := map[string]any{
		"vendor_id": v.ID, "vendor_bill_number": number, "bill_date": date, "posting_date": date,
		"due_date": "2026-12-31", "description": "Uang muka jasa", "amount": amount,
	}
	if tax != nil {
		body["tax_code_id"] = tax.ID
	}
	return body
}

func (w world) createVendorDeposit(t *testing.T, body map[string]any) vendorDeposit {
	t.Helper()
	return decodeInto[vendorDeposit](t, vendorDeposits.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) postedVendorDeposit(t *testing.T, body map[string]any) vendorDeposit {
	t.Helper()
	draft := w.createVendorDeposit(t, body)
	return decodeInto[vendorDeposit](t, vendorDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func (w world) getVendorDeposit(t *testing.T, id string) vendorDeposit {
	t.Helper()
	return decodeInto[vendorDeposit](t, vendorDeposits.mustGet(t, w.srv.URL, w.admin, id))
}

func depositAllocation(id, cash string) map[string]any {
	return map[string]any{"bill_kind": "VENDOR_DEPOSIT", "bill_id": id, "cash": cash}
}

func TestPostingAVendorDepositWritesItsJournalAndOwesTheVendor(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)

	draft := w.createVendorDeposit(t, depositBody(v, "DP/031", "2026-03-10", "10000000", &w.ppn))

	got := []string{draft.Amount, draft.DPPAmount, draft.PPNAmount, draft.PPh23Amount, draft.Total, draft.NetPayable}
	want := []string{"10000000", "9166667", "1100000", "200000", "11100000", "10900000"}
	if !slices.Equal(got, want) || draft.Description != "Uang muka jasa" {
		t.Errorf("draft amount, DPP, PPN, PPh 23, total, payable = %v (%q), want %v", got, draft.Description, want)
	}

	posted := decodeInto[vendorDeposit](t, vendorDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if posted.Number == nil || *posted.Number != "UMV/2026/03/0001" {
		t.Fatalf("number = %v, want UMV/2026/03/0001", posted.Number)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil || entry.SourceType != "VENDOR_DEPOSIT" || entry.SourceNumber != *posted.Number ||
		entry.Description != "Uang Muka Vendor UMV/2026/03/0001 - PT Mitra Teknik" {
		t.Fatalf("journal = %+v, want a VENDOR_DEPOSIT entry naming the deposit and Vendor", entry)
	}
	wantLines := "1402 DEBIT IDR@1 10000000=10000000 - Uang muka jasa; " +
		"1401 DEBIT IDR@1 1100000=1100000 - -; " +
		"2110 CREDIT IDR@1 200000=200000 - -; " +
		"2001 CREDIT IDR@1 10900000=10900000 - DP/031; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	if posted.Settlement == nil || posted.Settlement.summary() != "10900000 UNPAID " {
		t.Errorf("settlement = %q, want 10900000 UNPAID", posted.Settlement.summary())
	}

	voided := decodeInto[vendorDeposit](t, vendorDeposits.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Batal"))
	if voided.Status != "VOIDED" || w.accountBalance(t, w.payables) != "0" || w.accountBalance(t, w.purchaseDeposit) != "0" {
		t.Errorf("after the void: %s, Utang Usaha %s, Uang Muka %s, want VOIDED with both 0",
			voided.Status, w.accountBalance(t, w.payables), w.accountBalance(t, w.purchaseDeposit))
	}
}

func TestAVendorDepositAddsPPNThatCannotBeCreditedToUangMuka(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.pkpVendor(t), "DP-1", "2026-03-10", "1000000", &w.ppn)
	body["ppn_creditable"], body["ppn_amount"] = false, "100000"

	posted := w.postedVendorDeposit(t, body)

	if posted.PPNAmount != "100000" || !posted.PPNOverridden || posted.PPNCreditable {
		t.Errorf("PPN %s overridden %v creditable %v, want the typed 100000, not creditable", posted.PPNAmount, posted.PPNOverridden, posted.PPNCreditable)
	}
	want := "1402 DEBIT IDR@1 1100000=1100000 - Uang muka jasa; 2110 CREDIT IDR@1 20000=20000 - -; 2001 CREDIT IDR@1 1080000=1080000 - DP-1; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
}

func TestAVendorDepositNamesEveryProblemOnItsOwnFields(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.personVendor(t), " ", "2026-03-10", "-1", &w.ppn)
	body["description"] = " "

	res := vendorDeposits.create(t, w.srv.URL, w.admin, body)

	got := res.invalidFields(t)
	want := []string{"vendor_bill_number", "description", "amount", "tax_code_id"}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v", got, want)
	}

	empty := w.createVendorDeposit(t, depositBody(w.pkpVendor(t), "DP-0", "2026-03-10", "0", nil))
	wantRefusal(t, vendorDeposits.transition(t, w.srv.URL, w.admin, "submit", empty.ID, empty.Version), "amount: harus lebih dari 0")
}

func TestAVendorDepositOfNoAmountIsRefusedThoughItsPPNIsTyped(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.pkpVendor(t), "DP/000", "2026-03-10", "0", &w.ppn)
	body["ppn_amount"] = "1000"
	draft := w.createVendorDeposit(t, body)

	res := vendorDeposits.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	wantRefusal(t, res, "amount: harus lebih dari 0")
}

func TestAVendorDepositIsNotServedAsAnAPBillNorTheOtherWay(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	deposit := w.postedVendorDeposit(t, depositBody(v, "DP-1", "2026-03-10", "1000", nil))
	bill := w.postedAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000", nil)))

	for _, tc := range []struct {
		client documentClient
		id     string
	}{{apBills, deposit.ID}, {vendorDeposits, bill.ID}} {
		if res := tc.client.get(t, w.srv.URL, w.admin, tc.id); res.status != http.StatusNotFound {
			t.Errorf("get %s/%s: status %d, want 404", tc.client, tc.id, res.status)
		}
		if res := tc.client.void(t, w.srv.URL, w.admin, tc.id, 3, "2026-03-20", "x"); res.status != http.StatusNotFound {
			t.Errorf("void %s/%s: status %d, want 404", tc.client, tc.id, res.status)
		}
	}
	for path, want := range map[documentClient]string{apBills: bill.ID, vendorDeposits: deposit.ID} {
		page := decodeInto[struct {
			Items []struct {
				ID string `json:"id"`
			} `json:"items"`
			Total int `json:"total"`
		}](t, call(t, http.MethodGet, w.srv.URL+string(path), nil, w.admin))
		if page.Total != 1 || len(page.Items) != 1 || page.Items[0].ID != want {
			t.Errorf("list of %s = %+v, want only its own document", path, page)
		}
	}
	res := recordAPBillTaxInvoice(t, w.srv.URL, w.admin, deposit.ID, taxInvoiceNumber, "2026-03-12")
	if res.status != http.StatusNotFound {
		t.Errorf("tax invoice of a deposit through ap-bills: status %d, want 404", res.status)
	}
}

func TestAVendorDepositAndAnAPBillShareTheVendorsBillNumbersAndFakturPajak(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	line := apLine(w.salaries, "Jasa", "1", "1000", nil)
	draftBill := w.createAPBill(t, apBillBody(v, "INV-7", "2026-03-10", "2026-03-10", line))
	draftDeposit := w.createVendorDeposit(t, depositBody(v, "inv-7", "2026-03-10", "1000", nil))

	if got := w.getVendorDeposit(t, draftDeposit.ID).Duplicates; len(got) != 1 || got[0].Kind != "AP_BILL" || got[0].DraftCode != draftBill.DraftCode {
		t.Errorf("duplicates of the deposit = %+v, want the draft bill", got)
	}
	posted := decodeInto[vendorDeposit](t, vendorDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draftDeposit.ID, draftDeposit.Version))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", draftBill.ID, draftBill.Version),
		"vendor_bill_number: No. tagihan Vendor INV-7 sudah dipakai Uang Muka Vendor "+*posted.Number)

	old := openingPayables.create(t, w.srv.URL, w.admin, openingBody("2026-03-15", oldBillLine(v, "Inv-7", "2026-02-15", "2026-04-14", "1000")))
	draftOld := decodeInto[struct {
		ID      string `json:"id"`
		Version int    `json:"version"`
	}](t, openingPayables.must(t, http.StatusCreated, "create", old))
	wantRefusalContaining(t, openingPayables.transition(t, w.srv.URL, w.admin, "submit", draftOld.ID, draftOld.Version), "Uang Muka Vendor "+*posted.Number)

	body := depositBody(v, "DP-FP", "2026-03-10", "1000000", &w.ppn)
	body["tax_invoice_number"], body["tax_invoice_date"] = taxInvoiceNumber, "2026-03-11"
	w.createVendorDeposit(t, body)
	res := apBills.create(t, w.srv.URL, w.admin, withTaxInvoice(w.taxedBill(v, "INV-FP"), taxInvoiceNumber, "2026-03-11"))
	if got := res.invalidFields(t); !slices.Equal(got, []string{"tax_invoice_number"}) {
		t.Errorf("invalid fields = %v, want tax_invoice_number taken by the deposit", got)
	}
}

func TestAVendorPaymentSettlesAVendorDepositAndAnAPBillTogether(t *testing.T) {
	p := newPaying(t)
	term := createPaymentTerm(t, p.served, map[string]any{"name": "2/10 n/30", "net_days": 30, "discount_percent": "2", "discount_days": 10})
	p.v = createVendor(t, p.srv.URL, p.admin, with(vendorBody("DP-01"), map[string]any{"payment_term_id": term.ID}))
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "4000000")
	deposit := p.postedVendorDeposit(t, depositBody(p.v, "DP-1", "2026-03-12", "1000000", nil))

	open := p.listOpenBills(t, p.v, "2026-03-13")
	if len(open) != 2 || open[1].ID != deposit.ID || open[1].Outstanding != "1000000" || open[1].Discount != "0" || open[0].Discount != "80000" {
		t.Fatalf("open bills = %+v, want the deposit without an early payment discount", open)
	}
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", depositAllocation(deposit.ID, "1000001"))),
		"allocations.0.cash: Dilunasi 1000001 melebihi sisa tagihan "+valueOf(deposit.Number)+", yaitu 1000000")
	for _, wrong := range []map[string]any{vendorAllocation(deposit.ID, "1"), depositAllocation(bill.ID, "1")} {
		res := vendorPayments.create(t, p.srv.URL, p.admin, vendorPaymentBody(p.v, p.bank, "2026-03-31", wrong))
		if got := res.invalidFields(t); !slices.Equal(got, []string{"allocations.0.bill_id"}) {
			t.Errorf("allocation %v: invalid fields = %v, want bill_id of the other kind refused", wrong, got)
		}
	}

	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "4000000"), depositAllocation(deposit.ID, "1000000")))

	if len(paid.Allocations) != 2 || paid.Allocations[1].Bill.Kind != "VENDOR_DEPOSIT" || paid.Allocations[1].Bill.VendorBillNumber != "DP-1" {
		t.Errorf("allocations = %+v, want the second to name the Uang Muka Vendor", paid.Allocations)
	}
	read := p.getVendorDeposit(t, deposit.ID)
	if read.Settlement == nil || read.Settlement.summary() != "0 PAID "+valueOf(paid.Number)+":1000000" {
		t.Errorf("deposit settlement = %q, want paid by the payment", read.Settlement.summary())
	}
	if got := p.accountBalance(t, p.payables); got != "0" {
		t.Errorf("Utang Usaha = %s, want 0", got)
	}
	vendorDeposits.mustRefuseVoid(t, p.srv.URL, p.admin, deposit.ID, read.Version,
		voidRefusal{date: "2026-04-01", reason: "x", code: "DOCUMENT_SETTLED", fields: []string{"vendor_payment DOCUMENT_SETTLED"}})

	vendorPayments.mustVoid(t, p.srv.URL, p.admin, paid.ID, paid.Version, "2026-04-05", "Salah rekening")
	// Rule of #460 holds for a Uang Muka: its Void may not be dated before the Void of what paid it.
	vendorDeposits.mustRefuseVoid(t, p.srv.URL, p.admin, deposit.ID, read.Version,
		voidRefusal{date: "2026-04-01", reason: "x", code: "DOCUMENT_SETTLED", fields: []string{"void_date DOCUMENT_SETTLED"}})
	wantRefusalContaining(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", depositAllocation(deposit.ID, "1000000"))),
		"sisa tagihan")
}

func TestAnAPBillLineRefusesTheUangMukaAccountOfAVendorDeposit(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	bill := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(w.purchaseDeposit, "Baris", "1", "1000", nil)))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", bill.ID, bill.Version),
		"lines.0.account_id: Akun 1402 dipetakan ke Uang Muka Pembelian, yang diisi otomatis oleh dokumennya")
}

func TestAVendorDepositAsksForItsMapping(t *testing.T) {
	unmapped := newWorld(t, unmappedDeposit)
	draft := unmapped.createVendorDeposit(t, depositBody(unmapped.pkpVendor(t), "DP-1", "2026-03-10", "1000", nil))
	problem := vendorDeposits.transition(t, unmapped.srv.URL, unmapped.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	if problem.code != "ACCOUNT_MAPPING_MISSING" || len(problem.fields) != 1 {
		t.Errorf("without PURCHASE_DEPOSIT: %+v, want it asked for", problem)
	}
}

func TestAVendorDepositTakesAFakturPajakAndIsListedAwaitingOne(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"ap_bill.read", "vendor_tax_invoice.update"}})
	grantUser(t, w.Pool, "pajak2@jsm.co.id", map[string][]string{"Staf Pajak Muka": {"ap_bill.read", "vendor_deposit.read", "vendor_tax_invoice.update"}})
	posted := w.postedVendorDeposit(t, depositBody(w.pkpVendor(t), "DP-1", "2026-03-10", "1000000", &w.ppn))
	url := w.srv.URL + string(vendorDeposits)
	awaiting := func() int {
		return decodeInto[struct {
			Total int `json:"total"`
		}](t, call(t, http.MethodGet, url+"?tax_invoice_recorded=false", nil, w.admin)).Total
	}
	if got := awaiting(); got != 1 {
		t.Errorf("deposits awaiting a Faktur Pajak = %d, want 1", got)
	}
	body := map[string]any{"number": taxInvoiceNumber, "date": "2026-03-12"}
	record := url + "/" + posted.ID + "/tax-invoice"

	if res := call(t, http.MethodPut, record, body, loginAs(t, w.srv.URL, "pajak@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("without vendor_deposit.read: status %d body %s, want 403", res.status, res.body)
	}
	if res := call(t, http.MethodPut, record, body, loginAs(t, w.srv.URL, "pajak2@jsm.co.id")); res.status != http.StatusOK {
		t.Errorf("tax staff: status %d body %s, want 200", res.status, res.body)
	}
	if got := awaiting(); got != 0 {
		t.Errorf("deposits awaiting a Faktur Pajak after recording = %d, want 0", got)
	}
}

func TestVendorWithholdingsHoldTheVendorDepositsOfWhoeverMayReadThem(t *testing.T) {
	w := newWithheldWorld(t)
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"ap_bill.read", "vendor_withholding_certificate.update"}})
	bill := w.withheldBill(t, w.pkp, "INV-1", "2026-03-10", "1000000")
	deposit := w.postedVendorDeposit(t, depositBody(w.pkp, "DP-1", "2026-03-11", "500000", &w.service))
	staff := loginAs(t, w.srv.URL, "pajak@jsm.co.id")

	rows := func(cookie *http.Cookie) []string {
		res := listVendorWithholdings(t, w.srv.URL, cookie, "")
		page := decodeInto[vendorWithholdingPage](t, res)
		out := []string{page.TotalBase + "/" + page.TotalPPh23}
		for _, i := range page.Items {
			out = append(out, i.Kind+" "+i.APBillID+" "+i.Base+"/"+i.PPh23)
		}
		return out
	}
	want := []string{"1500000/30000", "AP_BILL " + bill.ID + " 1000000/20000", "VENDOR_DEPOSIT " + deposit.ID + " 500000/10000"}
	if got := rows(w.admin); !slices.Equal(got, want) {
		t.Errorf("rows = %v, want %v", got, want)
	}
	if got := rows(staff); !slices.Equal(got, []string{"1000000/20000", "AP_BILL " + bill.ID + " 1000000/20000"}) {
		t.Errorf("rows without vendor_deposit.read = %v, want the Tagihan Vendor only", got)
	}
	if res := recordVendorWithholding(t, w.srv.URL, staff, "BP-1", "2026-03-31", deposit.ID); res.status != http.StatusUnprocessableEntity {
		t.Errorf("record on a deposit without vendor_deposit.read: status %d, want 422", res.status)
	}

	wantNoContent(t, recordVendorWithholding(t, w.srv.URL, w.admin, "BP-1", "2026-03-31", bill.ID, deposit.ID))
	vendorDeposits.mustRefuseVoid(t, w.srv.URL, w.admin, deposit.ID, deposit.Version,
		voidRefusal{date: "2026-03-20", reason: "x", code: "WITHHOLDING_CERTIFICATE_ISSUED", fields: []string{"withholding_certificate WITHHOLDING_CERTIFICATE_ISSUED"}})
	if res := cancelVendorWithholding(t, w.srv.URL, staff, deposit.ID); res.status != http.StatusUnprocessableEntity {
		t.Errorf("cancel on a deposit without vendor_deposit.read: status %d, want 422", res.status)
	}
	wantNoContent(t, cancelVendorWithholding(t, w.srv.URL, w.admin, deposit.ID))
}

func TestVendorDepositsNeedTheirPermissions(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"ap_bill.read", "ap_bill.create", "ap_bill.post"}})
	v := w.pkpVendor(t)
	posted := w.postedVendorDeposit(t, depositBody(v, "DP-1", "2026-03-10", "1000", nil))
	other := loginAs(t, w.srv.URL, "akuntan@jsm.co.id")

	if res := vendorDeposits.get(t, w.srv.URL, other, posted.ID); res.status != http.StatusForbidden {
		t.Errorf("read with only Tagihan Vendor permissions: status %d, want 403", res.status)
	}
	if res := vendorDeposits.create(t, w.srv.URL, other, depositBody(v, "DP-2", "2026-03-10", "1000", nil)); res.status != http.StatusForbidden {
		t.Errorf("create with only Tagihan Vendor permissions: status %d, want 403", res.status)
	}
}
