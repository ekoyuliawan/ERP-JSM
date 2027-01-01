// Saldo Awal Utang (GLOSSARY: Opening Payable, spec #436): the bills of before Go-Live, one row
// each, posted to Utang Usaha against Ekuitas Saldo Awal and paid like any Tagihan Vendor.
package httpserver_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/shopspring/decimal"
)

const openingPayables documentClient = "/api/v1/opening-payables"

type openingPayable struct {
	ID           string  `json:"id"`
	DraftCode    string  `json:"draft_code"`
	Number       *string `json:"number"`
	Status       string  `json:"status"`
	DocumentDate string  `json:"document_date"`
	Lines        []struct {
		ID                string            `json:"id"`
		LineNo            int               `json:"line_no"`
		Vendor            ref               `json:"vendor"`
		VendorBillNumber  string            `json:"vendor_bill_number"`
		BillDate          string            `json:"bill_date"`
		DueDate           string            `json:"due_date"`
		OutstandingAmount string            `json:"outstanding_amount"`
		Settlement        *apBillSettlement `json:"settlement"`
	} `json:"lines"`
	Total   string        `json:"total"`
	Version int           `json:"version"`
	Trail   documentTrail `json:"trail"`
}

// oldBillLine is a row of a Saldo Awal Utang: an old bill of v still outstanding.
func oldBillLine(v vendor, number, billDate, dueDate, outstanding string) map[string]any {
	return map[string]any{
		"vendor_id": v.ID, "vendor_bill_number": number, "bill_date": billDate, "due_date": dueDate,
		"outstanding_amount": outstanding,
	}
}

func oldBillAllocation(lineID, cash string) map[string]any {
	return map[string]any{"bill_kind": "OPENING_PAYABLE", "bill_id": lineID, "cash": cash}
}

func (p paying) createOpeningPayable(t *testing.T, date string, lines ...map[string]any) openingPayable {
	t.Helper()
	return decodeInto[openingPayable](t, openingPayables.mustCreate(t, p.srv.URL, p.admin, openingBody(date, lines...)))
}

func (p paying) submittedOpeningPayable(t *testing.T, lines ...map[string]any) openingPayable {
	t.Helper()
	draft := p.createOpeningPayable(t, "2026-01-01", lines...)
	return decodeInto[openingPayable](t, openingPayables.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))
}

func (p paying) postedOpeningPayable(t *testing.T, date string, lines ...map[string]any) openingPayable {
	t.Helper()
	draft := p.createOpeningPayable(t, date, lines...)
	return decodeInto[openingPayable](t, openingPayables.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))
}

func TestAnOpeningPayableRunsItsCycleAndPostsOneCreditPerRowAgainstOpeningEquity(t *testing.T) {
	p := newPaying(t)
	other := p.personVendor(t)
	draft := p.createOpeningPayable(t, "2026-01-01",
		oldBillLine(p.v, "INV/2025/0117", "2025-11-20", "2025-12-20", "5000000"),
		oldBillLine(other, "INV/2025/0117", "2025-12-05", "2026-01-04", "3330000.50"),
	)
	if draft.Status != "DRAFT" || draft.Number != nil || draft.Total != "8330000.5" || len(draft.Lines) != 2 || draft.Lines[1].Vendor.Code != other.Code {
		t.Fatalf("draft = %+v, want a DRAFT of 2 rows totalling 8330000.5", draft)
	}

	posted := decodeInto[openingPayable](t, openingPayables.mustSubmitAndPost(t, p.srv.URL, p.admin, draft.ID, draft.Version))

	if posted.Status != "POSTED" || valueOf(posted.Number) != "SAU/2026/0001" {
		t.Fatalf("posted = %s %s, want POSTED as SAU/2026/0001", posted.Status, valueOf(posted.Number))
	}
	entry := posted.Trail.JournalEntry
	if entry == nil || entry.SourceType != "OPENING_PAYABLE" || entry.EntryDate != "2026-01-01" || entry.Description != "Saldo Awal Utang SAU/2026/0001" {
		t.Fatalf("entry = %+v, want an OPENING_PAYABLE entry of 1 Jan 2026 described by its number", entry)
	}
	want := "3901 DEBIT IDR@1 8330000.5=8330000.5 - Saldo awal utang; " +
		"2001 CREDIT IDR@1 5000000=5000000 - " + p.v.Code + " INV/2025/0117; " +
		"2001 CREDIT IDR@1 3330000.5=3330000.5 - " + other.Code + " INV/2025/0117; "
	if got := entryLineSummary(entry.Lines); got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	if got := posted.Lines[0].Settlement.summary(); got != "5000000 UNPAID " {
		t.Errorf("settlement of a new old bill = %q, want 5000000 UNPAID", got)
	}

	voided := decodeInto[openingPayable](t, openingPayables.mustVoid(t, p.srv.URL, p.admin, draft.ID, posted.Version, "2026-01-05", "Salah input"))
	if voided.Status != "VOIDED" || valueOf(voided.Number) != "SAU/2026/0001" || voided.Trail.ReversalJournalEntry == nil {
		t.Errorf("voided = %+v, want VOIDED keeping its number with a Jurnal Pembalik", voided)
	}
	if got := p.accountBalance(t, p.payables); got != "0" {
		t.Errorf("Utang Usaha after the void = %s, want 0", got)
	}
}

func TestADraftOpeningPayableIsRejectedPerRowForWhatNoOldBillMayHold(t *testing.T) {
	p := newPaying(t)
	gone := p.personVendor(t)
	mustUpdate(t, p.srv.URL, p.admin, "/api/v1/vendors/"+gone.ID, vendorChange(gone, map[string]any{"is_active": false}))
	body := openingBody("2026-01-01",
		oldBillLine(p.v, "INV-1", "2025-12-10", "2025-12-09", "1000"),
		oldBillLine(p.v, "INV-2", "2026-01-02", "2026-02-01", "1000"),
		oldBillLine(p.v, "INV-3", "2025-12-10", "2026-01-09", "0"),
		oldBillLine(p.v, "INV-4", "2025-12-10", "2026-01-09", "1000.005"),
		oldBillLine(gone, "INV-5", "2025-12-10", "2026-01-09", "1000"),
		oldBillLine(p.v, "  ", "2025-12-10", "2026-01-09", "1000"),
		oldBillLine(p.v, "inv-1 ", "2025-12-10", "2026-01-09", "1000"),
	)

	got := openingPayables.create(t, p.srv.URL, p.admin, body).invalidFields(t)

	want := []string{
		"lines.0.due_date", "lines.1.bill_date", "lines.2.outstanding_amount", "lines.3.outstanding_amount",
		"lines.4.vendor_id", "lines.5.vendor_bill_number", "lines.6.vendor_bill_number",
	}
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %q\nwant %q", got, want)
	}
}

func TestAnOldBillNumberOfAVendorIsNotTakenTwiceByAnOpeningPayableOrAnAPBill(t *testing.T) {
	p := newPaying(t)
	other := p.personVendor(t)
	p.bill(t, p.v, "INV-NEW", "2026-03-10", "2026-04-09", "1000")
	p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "1000"))

	// Another Saldo Awal Utang and a Tagihan Vendor already hold the numbers, whatever their case;
	// another Vendor may use them.
	draft := p.createOpeningPayable(t, "2026-01-01",
		oldBillLine(p.v, "inv-old", "2025-12-10", "2026-01-09", "1000"),
		oldBillLine(p.v, "inv-new", "2025-12-10", "2026-01-09", "1000"),
		oldBillLine(other, "INV-OLD", "2025-12-10", "2026-01-09", "1000"),
	)
	got := openingPayables.transition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	if want := []string{"lines.0.vendor_bill_number ", "lines.1.vendor_bill_number "}; !slices.Equal(got.fields, want) {
		t.Errorf("submit violations = %q, want %q", got.fields, want)
	}

	// The other way round: a Tagihan Vendor may not take the number of an old bill.
	bill := p.createAPBill(t, apBillBody(p.v, "Inv-Old", "2026-03-10", "2026-03-10", apLine(p.salaries, "Jasa", "1", "1000", nil)))
	wantRefusal(t, apBills.transition(t, p.srv.URL, p.admin, "submit", bill.ID, bill.Version),
		"vendor_bill_number: No. tagihan Vendor Inv-Old sudah dipakai Saldo Awal Utang SAU/2026/0001")
}

func TestASubmittedOpeningPayableHoldsItsOldBillNumbersAgainstAnAPBill(t *testing.T) {
	p := newPaying(t)
	waiting := p.submittedOpeningPayable(t, oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "1000"))
	bill := p.createAPBill(t, apBillBody(p.v, "INV-OLD", "2026-03-10", "2026-03-10", apLine(p.salaries, "Jasa", "1", "1000", nil)))

	wantRefusal(t, apBills.transition(t, p.srv.URL, p.admin, "submit", bill.ID, bill.Version),
		"vendor_bill_number: No. tagihan Vendor INV-OLD sudah dipakai Saldo Awal Utang "+waiting.DraftCode)
}

func TestAVendorPaymentSettlesAnOldBillAndANewOneTogether(t *testing.T) {
	p := newPaying(t)
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "600000"))
	newBill := p.bill(t, p.v, "INV-NEW", "2026-03-10", "2026-04-09", "1000000")
	old := opening.Lines[0]

	if got, want := p.openBills(t, p.v, "2026-03-31"), "INV-OLD 600000/600000; INV-NEW 1000000/1000000; "; got != want {
		t.Errorf("open bills = %q, want %q (oldest due date first)", got, want)
	}
	// An old bill enters the books on the date of its Saldo Awal Utang, not on its own old date.
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2025-12-31", oldBillAllocation(old.ID, "1"))),
		"allocations.0.bill_id: tagihan lama INV-OLD di SAU/2026/0001 dibukukan 1 Jan 2026, sesudah tanggal pembayaran 31 Des 2025")
	wantRefusal(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-03-31", oldBillAllocation(old.ID, "600001"))),
		"allocations.0.cash: Dilunasi 600.001,00 melebihi sisa tagihan lama INV-OLD di SAU/2026/0001, yaitu 600.000,00")

	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-31",
		oldBillAllocation(old.ID, "600000"), vendorAllocation(newBill.ID, "400000")))

	wantLines := "2001 DEBIT IDR@1 1000000=1000000 - -; 1101 CREDIT IDR@1 1000000=1000000 - -; "
	if got := entryLineSummary(paid.Trail.JournalEntry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	if got := paid.Allocations[0].Bill; got.VendorBillNumber != "INV-OLD" || got.Number != "SAU/2026/0001" {
		t.Errorf("the old bill of the payment = %+v, want INV-OLD of SAU/2026/0001", got)
	}
	read := decodeInto[openingPayable](t, openingPayables.mustGet(t, p.srv.URL, p.admin, opening.ID))
	if got, want := read.Lines[0].Settlement.summary(), "0 PAID "+valueOf(paid.Number)+":600000"; got != want {
		t.Errorf("settlement of the old bill = %q, want %q", got, want)
	}
	if got, want := p.openBills(t, p.v, "2026-03-31"), "INV-NEW 600000/1000000; "; got != want {
		t.Errorf("open bills after = %q, want %q", got, want)
	}
}

func TestAnOpeningPayableSettledByAVendorPaymentIsVoidedOnlyAfterIt(t *testing.T) {
	p := newPaying(t)
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "600000"))
	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", oldBillAllocation(opening.Lines[0].ID, "400000")))

	wantRefusal(t, openingPayables.void(t, p.srv.URL, p.admin, opening.ID, opening.Version, "2026-03-31", "Salah input"),
		"vendor_payment: Saldo Awal Utang sudah dibayar Pembayaran Vendor "+valueOf(paid.Number)+"; void pembayarannya lebih dulu")

	vendorPayments.mustVoid(t, p.srv.URL, p.admin, paid.ID, paid.Version, "2026-03-25", "Salah bayar")
	wantRefusal(t, openingPayables.void(t, p.srv.URL, p.admin, opening.ID, opening.Version, "2026-03-20", "Salah input"),
		"void_date: tanggal void Saldo Awal Utang 20 Mar 2026 lebih awal daripada void Pembayaran Vendor yang melunasinya ("+
			valueOf(paid.Number)+" dibatalkan 25 Mar 2026); pakai tanggal yang sama atau sesudahnya")
	openingPayables.mustVoid(t, p.srv.URL, p.admin, opening.ID, opening.Version, "2026-03-25", "Salah input")
}

func TestTheRefusedVoidOfAnOpeningPayableNamesAPaymentOfTwoOfItsRowsOnce(t *testing.T) {
	p := newPaying(t)
	opening := p.postedOpeningPayable(t, "2026-01-01",
		oldBillLine(p.v, "INV-OLD-1", "2025-12-10", "2026-01-09", "600000"),
		oldBillLine(p.v, "INV-OLD-2", "2025-12-11", "2026-01-10", "400000"))
	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15",
		oldBillAllocation(opening.Lines[0].ID, "600000"), oldBillAllocation(opening.Lines[1].ID, "400000")))

	wantRefusal(t, openingPayables.void(t, p.srv.URL, p.admin, opening.ID, opening.Version, "2026-03-31", "Salah input"),
		"vendor_payment: Saldo Awal Utang sudah dibayar Pembayaran Vendor "+valueOf(paid.Number)+"; void pembayarannya lebih dulu")

	vendorPayments.mustVoid(t, p.srv.URL, p.admin, paid.ID, paid.Version, "2026-03-25", "Salah bayar")
	wantRefusal(t, openingPayables.void(t, p.srv.URL, p.admin, opening.ID, opening.Version, "2026-03-20", "Salah input"),
		"void_date: tanggal void Saldo Awal Utang 20 Mar 2026 lebih awal daripada void Pembayaran Vendor yang melunasinya ("+
			valueOf(paid.Number)+" dibatalkan 25 Mar 2026); pakai tanggal yang sama atau sesudahnya")
}

func TestAVendorPaymentDatedBeforeTheVoidOfAnotherThatSettledTheOldBillIsRefused(t *testing.T) {
	p := newPaying(t)
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "1000000"))
	old := opening.Lines[0]
	first := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-03-15", oldBillAllocation(old.ID, "1000000")))
	vendorPayments.mustVoid(t, p.srv.URL, p.admin, first.ID, first.Version, "2026-04-20", "Salah bayar")

	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", oldBillAllocation(old.ID, "1000000"))),
		"document_date: tanggal pembayaran 1 Apr 2026 membuat sisa tagihan lama INV-OLD di SAU/2026/0001 minus, karena Pembayaran Vendor "+
			valueOf(first.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya")

	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-20", oldBillAllocation(old.ID, "1000000")))
	if got := p.payablesOn(t, "2026-04-01"); got.LessThan(decimal.Zero) {
		t.Errorf("Utang Usaha on 1 Apr 2026 = %s, want none below zero", got)
	}
}

func TestAVendorPaymentDraftDoesNotHoldTheRowOfAnOpeningPayableThatMayStillChange(t *testing.T) {
	p := newPaying(t)
	draft := p.createOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-OLD", "2025-12-10", "2026-01-09", "1000"))

	body := vendorPaymentBody(p.v, p.bank, "2026-03-15", oldBillAllocation(draft.Lines[0].ID, "1000"))
	wantOnlyRefusals(t, vendorPayments.create(t, p.srv.URL, p.admin, body),
		"allocations.0.bill_id: harus tagihan yang terdaftar")

	openingPayables.must(t, http.StatusNoContent, "delete", openingPayables.remove(t, p.srv.URL, p.admin, draft.ID, draft.Version))
}

func TestADeactivatedVendorOwedOnlyAnOldBillIsStillOfferedToPay(t *testing.T) {
	p := newPaying(t)
	owed := p.personVendor(t)
	opening := p.postedOpeningPayable(t, "2026-01-01", oldBillLine(owed, "INV-OLD", "2025-12-10", "2026-01-09", "1000"))
	mustUpdate(t, p.srv.URL, p.admin, "/api/v1/vendors/"+owed.ID, vendorChange(owed, map[string]any{"is_active": false}))

	res := call(t, http.MethodGet, p.srv.URL+string(vendorPayments)+"/form-options", nil, p.admin)
	offered := decodeInto[struct {
		Vendors []ref `json:"vendors"`
	}](t, res).Vendors
	if !slices.ContainsFunc(offered, func(r ref) bool { return r.ID == owed.ID }) {
		t.Errorf("offered vendors = %+v, want the deactivated one still owed %s", offered, valueOf(opening.Number))
	}
	p.postedPayment(t, vendorPaymentBody(owed, p.bank, "2026-03-15", oldBillAllocation(opening.Lines[0].ID, "1000")))
}

func TestSubmitNamesEveryProblemOfTheOpeningPayable(t *testing.T) {
	p := newPaying(t)
	draft := p.createOpeningPayable(t, "2026-01-01", oldBillLine(p.v, "INV-1", "2025-12-10", "2026-01-09", "1000"))
	empty := p.createOpeningPayable(t, "2026-01-01")
	mustUpdate(t, p.srv.URL, p.admin, "/api/v1/vendors/"+p.v.ID, vendorChange(p.v, map[string]any{"is_active": false}))

	got := openingPayables.transition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	noRow := openingPayables.transition(t, p.srv.URL, p.admin, "submit", empty.ID, empty.Version).postingProblem(t)

	if want := []string{"lines.0.vendor_id "}; !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
	if want := []string{"lines "}; !slices.Equal(noRow.fields, want) {
		t.Errorf("violations of an empty document = %q, want %q", noRow.fields, want)
	}
}

func TestOpeningPayableFormOptionsOfferTheBaseCurrencyAndActiveVendorsOnly(t *testing.T) {
	p := newPaying(t)
	gone := p.personVendor(t)
	mustUpdate(t, p.srv.URL, p.admin, "/api/v1/vendors/"+gone.ID, vendorChange(gone, map[string]any{"is_active": false}))

	res := call(t, http.MethodGet, p.srv.URL+string(openingPayables)+"/form-options", nil, p.admin)

	got := decodeInto[struct {
		Currency currency `json:"currency"`
		Vendors  []ref    `json:"vendors"`
	}](t, res)
	if got.Currency.Code != "IDR" || len(got.Vendors) != 1 || got.Vendors[0].ID != p.v.ID {
		t.Errorf("form options = %+v, want IDR and the active Vendor alone", got)
	}
}
