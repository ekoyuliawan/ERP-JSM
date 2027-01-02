// Pembayaran Vendor (spec #436, ADR 0021): a Kasir pays one or more bills of one Vendor from one
// Cash Account. A VendorPayment debits Utang Usaha and credits the Cash Account, and what is left of
// an APBill is Utang ke Vendor minus what POSTED payments settled.
package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
)

const vendorPayments documentClient = "/api/v1/vendor-payments"

type vendorBank struct {
	BankName      string `json:"bank_name"`
	AccountNumber string `json:"account_number"`
	AccountHolder string `json:"account_holder"`
}

type vendorPayment struct {
	ID           string      `json:"id"`
	DraftCode    string      `json:"draft_code"`
	Number       *string     `json:"number"`
	Status       string      `json:"status"`
	Vendor       ref         `json:"vendor"`
	VendorBank   *vendorBank `json:"vendor_bank"`
	CashAccount  ref         `json:"cash_account"`
	DocumentDate string      `json:"document_date"`
	Allocations  []struct {
		LineNo int `json:"line_no"`
		Bill   struct {
			ID               string `json:"id"`
			Kind             string `json:"kind"`
			Number           string `json:"number"`
			VendorBillNumber string `json:"vendor_bill_number"`
		} `json:"bill"`
		Cash            string           `json:"cash"`
		Discount        string           `json:"discount"`
		Settled         string           `json:"settled"`
		Outstanding     *string          `json:"outstanding"`
		PendingPayments []pendingPayment `json:"pending_payments"`
	} `json:"allocations"`
	TotalCash     string        `json:"total_cash"`
	TotalDiscount string        `json:"total_discount"`
	FeeAccount    *ref          `json:"fee_account"`
	FeeAmount     *string       `json:"fee_amount"`
	FeeCostCenter *ref          `json:"fee_cost_center"`
	Version       int           `json:"version"`
	Trail         documentTrail `json:"trail"`
}

type apBillSettlement struct {
	Outstanding string `json:"outstanding"`
	Status      string `json:"status"`
	Payments    []struct {
		VendorPaymentID string `json:"vendor_payment_id"`
		Number          string `json:"number"`
		Settled         string `json:"settled"`
	} `json:"payments"`
	PendingPayments []pendingPayment `json:"pending_payments"`
}

// summary renders s as "outstanding status number:settled,..." so it compares at once.
func (s *apBillSettlement) summary() string {
	if s == nil {
		return "-"
	}
	parts := make([]string, 0, len(s.Payments))
	for _, p := range s.Payments {
		parts = append(parts, p.Number+":"+p.Settled)
	}
	return s.Outstanding + " " + s.Status + " " + strings.Join(parts, ",")
}

func vendorAllocation(billID, cash string) map[string]any {
	return map[string]any{"bill_kind": "AP_BILL", "bill_id": billID, "cash": cash}
}

// vendorPaymentBody is a Pembayaran Vendor to v from bank on date, settling allocations.
func vendorPaymentBody(v vendor, bank cashAccount, date string, allocations ...map[string]any) map[string]any {
	if allocations == nil {
		allocations = []map[string]any{}
	}
	return map[string]any{"vendor_id": v.ID, "cash_account_id": bank.ID, "document_date": date, "allocations": allocations}
}

// paying is a world with a Vendor to pay and a funded bank to pay from.
type paying struct {
	world
	v    vendor
	bank cashAccount
}

func newPaying(t *testing.T) paying {
	t.Helper()
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-01-01", enough)
	return paying{world: w, v: w.pkpVendor(t), bank: bank}
}

// bill posts an APBill of v of amount without tax, booked on date and due on due.
func (p paying) bill(t *testing.T, v vendor, number, date, due, amount string) apBill {
	t.Helper()
	body := apBillBody(v, number, date, date, apLine(p.salaries, "Jasa", "1", amount, nil))
	body["due_date"] = due
	return p.postedAPBill(t, body)
}

func (p paying) createPayment(t *testing.T, body map[string]any) vendorPayment {
	t.Helper()
	return decodeInto[vendorPayment](t, vendorPayments.mustCreate(t, p.srv.URL, p.admin, body))
}

func (p paying) postedPayment(t *testing.T, body map[string]any) vendorPayment {
	t.Helper()
	draft := p.createPayment(t, body)
	return decodeInto[vendorPayment](t, vendorPayments.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))
}

func (p paying) settlementOf(t *testing.T, bill apBill) string {
	t.Helper()
	return decodeInto[struct {
		Settlement *apBillSettlement `json:"settlement"`
	}](t, apBills.mustGet(t, p.srv.URL, p.admin, bill.ID)).Settlement.summary()
}

type openBillRow struct {
	ID               string           `json:"id"`
	VendorBillNumber string           `json:"vendor_bill_number"`
	Outstanding      string           `json:"outstanding"`
	Total            string           `json:"total"`
	Discount         string           `json:"discount"`
	PendingPayments  []pendingPayment `json:"pending_payments"`
}

// pendingPayment is another Diajukan Pembayaran Vendor that names a bill.
type pendingPayment struct {
	VendorPaymentID string `json:"vendor_payment_id"`
	DraftCode       string `json:"draft_code"`
	Approved        bool   `json:"approved"`
	Settled         string `json:"settled"`
}

// pending renders payments as "draft code:settled[ approved],..." so it compares at once.
func pending(payments []pendingPayment) string {
	parts := make([]string, 0, len(payments))
	for _, p := range payments {
		part := p.DraftCode + ":" + p.Settled
		if p.Approved {
			part += " approved"
		}
		parts = append(parts, part)
	}
	return strings.Join(parts, ",")
}

func (p paying) listOpenBills(t *testing.T, v vendor, date string) []openBillRow {
	t.Helper()
	query := url.Values{"vendor_id": {v.ID}, "date": {date}}
	res := call(t, http.MethodGet, p.srv.URL+string(vendorPayments)+"/open-bills?"+query.Encode(), nil, p.admin)
	if res.status != http.StatusOK {
		t.Fatalf("open bills of %s on %s: status %d, want 200; body %s", v.Code, date, res.status, res.body)
	}
	return decodeInto[struct {
		Items []openBillRow `json:"items"`
	}](t, res).Items
}

// openBills renders the open bills of v on date as "number outstanding/total; ...".
func (p paying) openBills(t *testing.T, v vendor, date string) string {
	t.Helper()
	out := ""
	for _, b := range p.listOpenBills(t, v, date) {
		out += b.VendorBillNumber + " " + b.Outstanding + "/" + b.Total + "; "
	}
	return out
}

func (p paying) refusedSubmit(t *testing.T, body map[string]any) response {
	t.Helper()
	draft := p.createPayment(t, body)
	return vendorPayments.transition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version)
}

func TestAVendorPaymentSettlesPartAndManyAPBillsAndIsNumberedPerCashAccount(t *testing.T) {
	p := newPaying(t)
	changed := updateVendor(t, p.srv.URL, p.admin, p.v.ID, vendorChange(p.v, map[string]any{
		"bank_name": "BCA", "bank_account_number": "555", "bank_account_holder": "PT Mitra Teknik",
	}))
	p.v = decodeInto[vendor](t, changed)
	later := p.bill(t, p.v, "INV-2", "2026-03-05", "2026-05-30", "4000000")
	sooner := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "10000000")

	if got, want := p.openBills(t, p.v, "2026-03-31"), "INV-1 10000000/10000000; INV-2 4000000/4000000; "; got != want {
		t.Errorf("open bills = %q, want %q (oldest due date first)", got, want)
	}
	if got, want := p.openBills(t, p.v, "2026-03-09"), "INV-2 4000000/4000000; "; got != want {
		t.Errorf("open bills on 9 Mar 2026 = %q, want %q (nothing booked later)", got, want)
	}

	body := vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(sooner.ID, "3000000"), vendorAllocation(later.ID, "4000000"))
	body["reference"], body["notes"] = "TRF-0042", "Cicilan Maret"
	draft := p.createPayment(t, body)
	if draft.Status != "DRAFT" || draft.Number != nil || draft.TotalCash != "7000000" || len(draft.Allocations) != 2 ||
		draft.Allocations[1].Settled != "4000000" || draft.Allocations[0].Bill.VendorBillNumber != "INV-1" {
		t.Fatalf("draft = %+v, want two allocations totalling 7000000", draft)
	}
	posted := decodeInto[vendorPayment](t, vendorPayments.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))

	if posted.Number == nil || *posted.Number != "PV/BCA/2026/03/0001" {
		t.Fatalf("number = %v, want PV/BCA/2026/03/0001", posted.Number)
	}
	if posted.VendorBank == nil || posted.VendorBank.AccountNumber != "555" {
		t.Errorf("vendor bank = %+v, want the account of the Vendor as submitted", posted.VendorBank)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil || entry.EntryDate != "2026-03-31" || entry.SourceType != "VENDOR_PAYMENT" || entry.SourceNumber != *posted.Number {
		t.Fatalf("journal = %+v, want a VENDOR_PAYMENT entry of 31 Mar 2026 naming the payment", entry)
	}
	wantLines := "2001 DEBIT IDR@1 7000000=7000000 - -; 1101 CREDIT IDR@1 7000000=7000000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	if got := p.accountBalance(t, p.payables); got != "7000000 CREDIT" {
		t.Errorf("Utang Usaha = %s, want 7000000 CREDIT, what is left of the bills", got)
	}
	if got, want := p.settlementOf(t, sooner), "7000000 PARTIAL PV/BCA/2026/03/0001:3000000"; got != want {
		t.Errorf("settlement of the sooner bill = %q, want %q", got, want)
	}
	if got, want := p.settlementOf(t, later), "0 PAID PV/BCA/2026/03/0001:4000000"; got != want {
		t.Errorf("settlement of the later bill = %q, want %q", got, want)
	}
	if got, want := p.openBills(t, p.v, "2026-03-31"), "INV-1 7000000/10000000; "; got != want {
		t.Errorf("open bills after = %q, want %q", got, want)
	}

	second := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-02", vendorAllocation(sooner.ID, "7000000")))
	if valueOf(second.Number) != "PV/BCA/2026/04/0001" {
		t.Errorf("number of the April payment = %s, want the count from 1 again", valueOf(second.Number))
	}
	if got := p.accountBalance(t, p.payables); got != "0" {
		t.Errorf("Utang Usaha = %s, want 0", got)
	}

	// Changing the Vendor's account later leaves the one a payment was submitted with.
	updateVendor(t, p.srv.URL, p.admin, p.v.ID, vendorChange(p.v, map[string]any{"bank_account_number": "999"}))
	if got := decodeInto[vendorPayment](t, vendorPayments.mustGet(t, p.srv.URL, p.admin, posted.ID)); got.VendorBank == nil || got.VendorBank.AccountNumber != "555" {
		t.Errorf("vendor bank after the Vendor changed = %+v, want 555 as frozen", got.VendorBank)
	}
}

func TestAVendorPaymentRefusesWhatAnAPBillDoesNotOwe(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	other := p.personVendor(t)
	theirs := p.bill(t, other, "B-1", "2026-03-10", "2026-04-09", "500000")
	draftBill := p.createAPBill(t, apBillBody(p.v, "INV-9", "2026-03-10", "2026-03-10", apLine(p.salaries, "Jasa", "1", "1000", nil)))
	number := valueOf(bill.Number)

	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "1000001"))),
		"allocations.0.cash: Dilunasi 1.000.001,00 melebihi sisa tagihan "+number+", yaitu 1.000.000,00")
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(theirs.ID, "1"))),
		"allocations.0.bill_id: tagihan "+valueOf(theirs.Number)+" milik Vendor lain")
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-09", vendorAllocation(bill.ID, "1"))),
		"allocations.0.bill_id: tagihan "+number+" dibukukan 10 Mar 2026, sesudah tanggal pembayaran 9 Mar 2026")
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(draftBill.ID, "1"))),
		"allocations.0.bill_id: tagihan "+draftBill.DraftCode+" belum diposting atau sudah dibatalkan")
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31")),
		"allocations: Pembayaran Vendor harus melunasi minimal satu tagihan")
}

func TestAVendorPaymentDraftNamesEveryProblemAtOnce(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")

	got := refusals(t, vendorPayments.create(t, p.srv.URL, p.admin, vendorPaymentBody(p.v, p.bank, "2026-03-31",
		vendorAllocation(bill.ID, "0"), vendorAllocation(bill.ID, "-1"), vendorAllocation(p.v.ID, "1.005"))))

	want := []string{
		"allocations.0.cash: harus lebih dari 0 bila tanpa Potongan",
		"allocations.1.bill_id: tagihan ini sudah ada di dokumen ini",
		"allocations.1.cash: tidak boleh negatif",
		"allocations.2.bill_id: harus tagihan yang terdaftar",
		"allocations.2.cash: paling banyak 2 desimal untuk IDR",
	}
	if !slices.Equal(got, want) {
		t.Errorf("refusals = %q, want %q", got, want)
	}
}

func TestPostingAVendorPaymentRechecksWhatTheAPBillStillOwes(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	draft := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "600000")))
	waiting := decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "500000")))

	res := vendorPayments.transition(t, p.srv.URL, p.admin, "post", waiting.ID, waiting.Version)

	wantRefusal(t, res, "allocations.0.cash: Dilunasi 600.000,00 melebihi sisa tagihan "+valueOf(bill.Number)+", yaitu 500.000,00")
}

func TestPostingAVendorPaymentThatTakesTheCashAccountBelowZeroIsRefused(t *testing.T) {
	w := newWorld(t)
	p := paying{world: w, v: w.pkpVendor(t), bank: createCashAccount(t, w.served, bca("BCA", w.cash))}
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1500000")
	w.fundCash(t, "2026-03-10", "1000000")
	draft := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", vendorAllocation(bill.ID, "1500000")))
	waiting := decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))

	res := vendorPayments.transition(t, p.srv.URL, p.admin, "post", waiting.ID, waiting.Version)

	if want := []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(res.postingProblem(t).fields, want) {
		t.Errorf("fields = %v, want %v; body %s", res.postingProblem(t).fields, want, res.body)
	}
}

func TestAnInactiveVendorIsStillPaidByAVendorPayment(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	res := updateVendor(t, p.srv.URL, p.admin, p.v.ID, vendorChange(p.v, map[string]any{"is_active": false}))
	if res.status != http.StatusOK {
		t.Fatalf("deactivate the Vendor: status %d; body %s", res.status, res.body)
	}

	offered := decodeInto[struct {
		Vendors []ref `json:"vendors"`
	}](t, call(t, http.MethodGet, p.srv.URL+string(vendorPayments)+"/form-options", nil, p.admin)).Vendors
	if len(offered) != 1 || offered[0].ID != p.v.ID {
		t.Errorf("vendors offered = %+v, want the inactive Vendor, still owed", offered)
	}
	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "1000000")))
	if paid.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED", paid.Status)
	}
}

func TestAnAPBillSettledByAVendorPaymentIsVoidedOnlyAfterIt(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	first := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", vendorAllocation(bill.ID, "400000")))
	second := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-16", vendorAllocation(bill.ID, "100000")))

	refused := apBills.void(t, p.srv.URL, p.admin, bill.ID, bill.Version, "2026-03-31", "Salah input")
	wantRefusal(t, refused, "vendor_payment: Tagihan Vendor sudah dibayar Pembayaran Vendor "+
		valueOf(first.Number)+", "+valueOf(second.Number)+"; void pembayarannya lebih dulu")

	vendorPayments.mustVoid(t, p.srv.URL, p.admin, second.ID, second.Version, "2026-03-20", "Salah bayar")
	voided := decodeInto[vendorPayment](t, vendorPayments.mustVoid(t, p.srv.URL, p.admin, first.ID, first.Version, "2026-03-25", "Salah bayar"))
	if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil || valueOf(voided.Number) != valueOf(first.Number) {
		t.Fatalf("voided = %+v, want VOIDED with its number and a reversing entry", voided)
	}
	if got, want := p.settlementOf(t, bill), "1000000 UNPAID "; got != want {
		t.Errorf("settlement after the voids = %q, want %q", got, want)
	}
	if got := p.accountBalance(t, p.payables); got != "1000000 CREDIT" {
		t.Errorf("Utang Usaha = %s, want 1000000 CREDIT", got)
	}

	early := apBills.void(t, p.srv.URL, p.admin, bill.ID, bill.Version, "2026-03-22", "Salah input")
	wantRefusal(t, early, "void_date: tanggal void Tagihan Vendor 22 Mar 2026 lebih awal daripada void Pembayaran Vendor yang melunasinya ("+
		valueOf(first.Number)+" dibatalkan 25 Mar 2026); pakai tanggal yang sama atau sesudahnya")
	apBills.mustVoid(t, p.srv.URL, p.admin, bill.ID, bill.Version, "2026-03-25", "Salah input")
}

func TestAVendorPaymentDoesNotPayFromAnInactiveCashAccount(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	draft := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", vendorAllocation(bill.ID, "1")))
	setCashAccountActive(t, p.served, p.bank, false)

	wantRefusal(t, vendorPayments.transition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version),
		"cash_account_id: Rekening Kas/Bank BCA nonaktif")
}

// pendingOf renders what is left of each bill a payment names and who else is about to pay it.
func (p paying) pendingOf(t *testing.T, id string) string {
	t.Helper()
	parts := []string{}
	for _, a := range decodeInto[vendorPayment](t, vendorPayments.mustGet(t, p.srv.URL, p.admin, id)).Allocations {
		if a.PendingPayments == nil {
			t.Fatalf("pending_payments of %s is absent, want a list", a.Bill.VendorBillNumber)
		}
		outstanding := "-"
		if a.Outstanding != nil {
			outstanding = *a.Outstanding
		}
		parts = append(parts, outstanding+" ["+pending(a.PendingPayments)+"]")
	}
	return strings.Join(parts, "; ")
}

func TestAVendorPaymentIsToldOfTheOtherDiajukanPaymentsOfItsBills(t *testing.T) {
	p := newPaying(t)
	grantUser(t, p.Pool, "pimpinan@jsm.co.id", map[string][]string{"Pimpinan uji": {"vendor_payment.read", "vendor_payment.approve"}})
	head := loginAs(t, p.srv.URL, "pimpinan@jsm.co.id")
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-7", "2025-11-20", "2025-12-20", "500000"))
	old := opening.Lines[0].ID
	settled := p.bill(t, p.v, "INV-2", "2026-03-10", "2026-05-09", "2000000")
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-12", vendorAllocation(settled.ID, "300000")))
	voided := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-13", vendorAllocation(settled.ID, "100000")))
	vendorPayments.mustVoid(t, p.srv.URL, p.admin, voided.ID, voided.Version, "2026-03-14", "Salah bayar")
	requireApproval(t, p.srv.URL, p.admin, "VENDOR_PAYMENT")
	p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", vendorAllocation(bill.ID, "900000")))
	body := vendorPaymentBody(p.v, p.bank, "2026-03-31",
		vendorAllocation(bill.ID, "1000000"), oldBillAllocation(old, "500000"), vendorAllocation(settled.ID, "1700000"))
	first := p.createPayment(t, body)
	if got, want := p.pendingOf(t, first.ID), "1000000 []; 500000 []; 1700000 []"; got != want {
		t.Errorf("pending of the only payment = %q, want %q (a Draf, a POSTED and a VOIDED payment are not told)", got, want)
	}
	first = decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", first.ID, first.Version))

	second := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31",
		vendorAllocation(bill.ID, "250000"), oldBillAllocation(old, "500000")))

	open := func() string {
		out := ""
		for _, b := range p.listOpenBills(t, p.v, "2026-03-31") {
			if b.PendingPayments == nil {
				t.Fatalf("pending_payments of %s is absent, want a list", b.VendorBillNumber)
			}
			out += b.VendorBillNumber + " [" + pending(b.PendingPayments) + "]; "
		}
		return out
	}
	want := "LAMA-7 [" + first.DraftCode + ":500000]; INV-1 [" + first.DraftCode + ":1000000]; INV-2 [" + first.DraftCode + ":1700000]; "
	if got := open(); got != want {
		t.Errorf("open bills = %q, want %q", got, want)
	}
	told := "1000000 [" + first.DraftCode + ":1000000]; 500000 [" + first.DraftCode + ":500000]"
	if got := p.pendingOf(t, second.ID); got != told {
		t.Errorf("pending of the second = %q, want %q", got, told)
	}

	// Approving the first and submitting the second are told, never refused.
	first = decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, head, "approve", first.ID, first.Version))
	second = decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", second.ID, second.Version))
	told = "1000000 [" + first.DraftCode + ":1000000 approved]; 500000 [" + first.DraftCode + ":500000 approved]"
	if got := p.pendingOf(t, second.ID); got != told {
		t.Errorf("pending of the submitted second = %q, want %q", got, told)
	}
	vendorPayments.mustTransition(t, p.srv.URL, head, "approve", second.ID, second.Version)
	want = "1000000 [" + second.DraftCode + ":250000 approved]; 500000 [" + second.DraftCode + ":500000 approved]; 1700000 []"
	if got := p.pendingOf(t, first.ID); got != want {
		t.Errorf("pending of the first = %q, want %q (itself is not told)", got, want)
	}

	vendorPayments.mustTransition(t, p.srv.URL, p.admin, "post", first.ID, first.Version)
	if got, want := p.pendingOf(t, first.ID), "- []; - []; - []"; got != want {
		t.Errorf("pending of a POSTED payment = %q, want %q", got, want)
	}
	posted := decodeInto[vendorPayment](t, vendorPayments.mustGet(t, p.srv.URL, p.admin, first.ID))
	vendorPayments.mustVoid(t, p.srv.URL, p.admin, posted.ID, posted.Version, "2026-03-31", "Salah bayar")
	if got, want := p.pendingOf(t, first.ID), "- []; - []; - []"; got != want {
		t.Errorf("pending of a VOIDED payment = %q, want %q", got, want)
	}
}

func TestAPostedBillTellsTheDiajukanPaymentsThatNameIt(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "LAMA-7", "2025-11-20", "2025-12-20", "500000"))
	draft := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31",
		vendorAllocation(bill.ID, "400000"), oldBillAllocation(opening.Lines[0].ID, "500000")))
	standing := func() (string, string) {
		of := func(s *apBillSettlement) string {
			if s.PendingPayments == nil {
				return "absent"
			}
			return s.summary() + "| " + pending(s.PendingPayments)
		}
		billed := decodeInto[struct {
			Settlement *apBillSettlement `json:"settlement"`
		}](t, apBills.mustGet(t, p.srv.URL, p.admin, bill.ID)).Settlement
		old := decodeInto[openingPayable](t, openingPayables.mustGet(t, p.srv.URL, p.admin, opening.ID)).Lines[0].Settlement
		return of(billed), of(old)
	}
	if billed, old := standing(); billed != "1000000 UNPAID | " || old != "500000 UNPAID | " {
		t.Errorf("standings with a Draf = %q, %q, want nothing told", billed, old)
	}
	vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version)
	billed, old := standing()
	if want := "1000000 UNPAID | " + draft.DraftCode + ":400000"; billed != want {
		t.Errorf("bill standing = %q, want %q", billed, want)
	}
	if want := "500000 UNPAID | " + draft.DraftCode + ":500000"; old != want {
		t.Errorf("old bill standing = %q, want %q", old, want)
	}
}
