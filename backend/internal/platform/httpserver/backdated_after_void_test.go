// A payment or Nota Kredit dated before the Void of another that settled the same bill or invoice
// (#460): until that Void date both are in the ledger, so what is owed may not go below zero on any
// date from the new document's on.
package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

// voidedPayment posts a Pembayaran Vendor of cash on date over bill and voids it on voidDate.
func (p paying) voidedPayment(t *testing.T, bill apBill, date, cash, voidDate string) vendorPayment {
	t.Helper()
	paid := p.postedPayment(t, vendorPaymentBody(p.v, p.bank, date, vendorAllocation(bill.ID, cash)))
	return decodeInto[vendorPayment](t, vendorPayments.mustVoid(t, p.srv.URL, p.admin, paid.ID, paid.Version, voidDate, "Salah bayar"))
}

// payablesOn is the balance of AP_TRADE in the General Ledger on date, credit positive.
func (w world) payablesOn(t *testing.T, date string) decimal.Decimal {
	t.Helper()
	balance := decimal.Zero
	for _, row := range mustTrialBalance(t, w.srv.URL, w.admin, "date_from=2026-01-01&date_to="+date).Rows {
		if row.Account.Code == w.payables.Code {
			balance = decimal.RequireFromString(row.ClosingCredit).Sub(decimal.RequireFromString(row.ClosingDebit))
		}
	}
	return balance
}

func wantOnlyRefusals(t *testing.T, res response, want ...string) {
	t.Helper()
	if got := refusals(t, res); !slices.Equal(got, want) {
		t.Errorf("refusals = %q, want %q", got, want)
	}
}

func TestAVendorPaymentDatedBeforeTheVoidOfAnotherThatSettledTheAPBillIsRefused(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	first := p.voidedPayment(t, bill, "2026-03-15", "1000000", "2026-04-20")
	refusal := func(date string) string {
		return "document_date: tanggal pembayaran " + date + " membuat sisa tagihan " + valueOf(bill.Number) +
			" minus, karena Pembayaran Vendor " + valueOf(first.Number) + " baru dibatalkan 2026-04-20; pakai tanggal 2026-04-20 atau sesudahnya"
	}

	// Inside the days the first still stands, and before it was paid at all.
	for _, date := range []string{"2026-04-01", "2026-03-12", "2026-04-19"} {
		wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, date, vendorAllocation(bill.ID, "1000000"))), refusal(date))
	}

	// On the Void date itself the first no longer counts.
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-20", vendorAllocation(bill.ID, "1000000")))
	for _, day := range []string{"2026-04-01", "2026-04-20"} {
		if got := p.payablesOn(t, day); got.IsNegative() {
			t.Errorf("Utang Usaha on %s = %s, want none below zero", day, got)
		}
	}
}

func TestPostingAVendorPaymentRechecksTheVoidsSinceItWasSubmitted(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	draft := p.createPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "1000000")))
	waiting := decodeInto[vendorPayment](t, vendorPayments.mustTransition(t, p.srv.URL, p.admin, "submit", draft.ID, draft.Version))
	first := p.voidedPayment(t, bill, "2026-03-15", "1000000", "2026-04-20")

	res := vendorPayments.transition(t, p.srv.URL, p.admin, "post", waiting.ID, waiting.Version)

	wantRefusal(t, res, "document_date: tanggal pembayaran 2026-04-01 membuat sisa tagihan "+valueOf(bill.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 2026-04-20; pakai tanggal 2026-04-20 atau sesudahnya")
}

func TestAVendorPaymentBeforeAVoidDateIsTakenWhileTheAPBillNeverGoesBelowZero(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	p.voidedPayment(t, bill, "2026-03-15", "400000", "2026-04-20")

	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "600000")))

	if got := p.payablesOn(t, "2026-04-01"); !got.IsZero() {
		t.Errorf("Utang Usaha on 2026-04-01 = %s, want 0: both payments stand then", got)
	}
}

func TestTheRefusalOfABackdatedVendorPaymentNamesTheEarliestDateThatFits(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	first := p.voidedPayment(t, bill, "2026-03-15", "400000", "2026-04-20")
	second := p.voidedPayment(t, bill, "2026-03-16", "500000", "2026-04-25")
	refusal := func(earliest string) string {
		return "document_date: tanggal pembayaran 2026-04-01 membuat sisa tagihan " + valueOf(bill.Number) +
			" minus, karena Pembayaran Vendor " + valueOf(first.Number) + " baru dibatalkan 2026-04-20 dan Pembayaran Vendor " +
			valueOf(second.Number) + " baru dibatalkan 2026-04-25; pakai tanggal " + earliest + " atau sesudahnya"
	}

	// 600.000 does not fit beside the second alone, so only its Void date frees it.
	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "600000"))),
		refusal("2026-04-25"))
	// 200.000 does, once the first is gone.
	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "200000"))),
		refusal("2026-04-20"))
	// The date named fits, although the second still stands on it.
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-20", vendorAllocation(bill.ID, "200000")))
}

func TestABackdatedVendorPaymentIsRefusedForTheDaysALaterPaymentAlsoStands(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	first := p.voidedPayment(t, bill, "2026-03-15", "600000", "2026-04-20")
	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-10", vendorAllocation(bill.ID, "400000")))

	// 100.000 fits on 1 April, but not from 10 April on, when all three would stand until the Void.
	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "100000"))),
		"document_date: tanggal pembayaran 2026-04-01 membuat sisa tagihan "+valueOf(bill.Number)+
			" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 2026-04-20; pakai tanggal 2026-04-20 atau sesudahnya")
}

func TestAVendorPaymentOverManyAPBillsNamesOneDateThatFitsThemAll(t *testing.T) {
	p := newPaying(t)
	one := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	two := p.bill(t, p.v, "INV-2", "2026-03-10", "2026-04-09", "500000")
	first := p.voidedPayment(t, one, "2026-03-15", "1000000", "2026-04-20")
	second := p.voidedPayment(t, two, "2026-03-15", "500000", "2026-04-25")

	res := p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01",
		vendorAllocation(one.ID, "1000000"), vendorAllocation(two.ID, "500000")))

	// The later of the two dates, so that the payment fits both bills at once.
	wantOnlyRefusals(t, res, "document_date: tanggal pembayaran 2026-04-01 membuat sisa tagihan "+valueOf(one.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 2026-04-20, dan membuat sisa tagihan "+valueOf(two.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(second.Number)+" baru dibatalkan 2026-04-25; pakai tanggal 2026-04-25 atau sesudahnya")
}

func TestTheDateNamedAlsoFitsALineWhoseAPBillWasNotYetBooked(t *testing.T) {
	p := newPaying(t)
	one := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	two := p.bill(t, p.v, "INV-2", "2026-04-05", "2026-05-05", "500000")
	p.voidedPayment(t, one, "2026-03-15", "1000000", "2026-04-20")
	p.voidedPayment(t, two, "2026-04-10", "500000", "2026-04-25")

	got := refusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01",
		vendorAllocation(one.ID, "1000000"), vendorAllocation(two.ID, "500000"))))

	if !slices.ContainsFunc(got, func(r string) bool { return strings.HasSuffix(r, "; pakai tanggal 2026-04-25 atau sesudahnya") }) {
		t.Errorf("refusals = %q, want the date that fits both bills, 2026-04-25", got)
	}
}

func TestACustomerPaymentDatedBeforeTheVoidOfAnotherThatSettledTheInvoiceIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "700000", "0"))
	allocations := []map[string]any{invoiceAllocation(invoice, "1000000"), paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "700000")}
	first := w.postedReceipt(t, bank, "2026-03-15", "1700000", allocations...)
	customerPayments.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-04-20", "Salah terima")
	inTheWay := " minus, karena Penerimaan Pelanggan " + valueOf(first.Number) + " baru dibatalkan 2026-04-20"

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-01", "1700000", allocations...)))
	wantOnlyRefusals(t, customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version),
		"document_date: tanggal penerimaan 2026-04-01 membuat sisa faktur "+valueOf(invoice.Number)+inTheWay+
			", dan membuat sisa faktur FP/2025/0117"+inTheWay+"; pakai tanggal 2026-04-20 atau sesudahnya")

	w.postedReceipt(t, bank, "2026-04-20", "1700000", allocations...)
	w.requireAgingEqualsLedger(t, "2026-04-01", "2026-04-20")
}

func TestACreditNoteDatedBeforeTheVoidOfAPaymentThatSettledTheInvoiceIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	first := w.postedReceipt(t, bank, "2026-03-15", "1000000", invoiceAllocation(invoice, "1000000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-04-20", "Salah terima")

	backdated := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(invoice, "2026-04-01", "Batal", cancelLine(1, "1000000"))))
	// Refused, not moved into Kredit Pelanggan.
	wantOnlyRefusals(t, creditNotes.transition(t, w.srv.URL, w.admin, "submit", backdated.ID, backdated.Version),
		"document_date: tanggal Nota Kredit 2026-04-01 membuat sisa faktur "+valueOf(invoice.Number)+
			" minus, karena Penerimaan Pelanggan "+valueOf(first.Number)+" baru dibatalkan 2026-04-20; pakai tanggal 2026-04-20 atau sesudahnya")

	onTime := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(invoice, "2026-04-20", "Batal", cancelLine(1, "1000000"))))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, onTime.ID, onTime.Version)
	w.requireAgingEqualsLedger(t, "2026-04-01", "2026-04-20")
}

func TestACustomerPaymentDatedBeforeTheVoidOfACreditNoteIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(invoice, "2026-03-15", "Batal", cancelLine(1, "1000000"))))
	note := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-20", "Salah faktur")

	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-01", "1000000", invoiceAllocation(invoice, "1000000"))))
	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", payment.ID, payment.Version)

	if res.status != http.StatusUnprocessableEntity {
		t.Errorf("status = %d, want 422; body %s", res.status, res.body)
	}
	wantOnlyRefusals(t, res, "document_date: tanggal penerimaan 2026-04-01 membuat sisa faktur "+valueOf(invoice.Number)+
		" minus, karena Nota Kredit "+valueOf(note.Number)+" baru dibatalkan 2026-04-20; pakai tanggal 2026-04-20 atau sesudahnya")
	w.requireAgingEqualsLedger(t, "2026-04-01", "2026-04-20")
}

// A Nota Kredit of an invoice already paid takes nothing off it: all of it is Kredit Pelanggan, which
// no earlier Void can push below what the invoice owes.
func TestACreditNoteThatTakesNothingOffAnInvoiceMayBeDatedBeforeAVoid(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	first := w.postedReceipt(t, bank, "2026-03-15", "1000000", invoiceAllocation(invoice, "1000000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-04-20", "Salah terima")
	w.postedReceipt(t, bank, "2026-04-20", "1000000", invoiceAllocation(invoice, "1000000"))

	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		creditNoteBody(invoice, "2026-04-01", "Batal", cancelLine(1, "1000000"))))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)

	w.requireAgingEqualsLedger(t, "2026-04-01", "2026-04-20")
}

// voidedCreditNote posts a Nota Kredit of amount on date over invoice and voids it on voidDate.
func (w world) voidedCreditNote(t *testing.T, invoice submittedInvoice, date, amount, voidDate string) creditNote {
	t.Helper()
	note := w.postedCreditNote(t, invoice, date, amount)
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, voidDate, "Salah faktur")
	return note
}

// refusedInvoiceVoid voids invoice on 2026-04-01 and wants it refused for message alone.
func (w world) refusedInvoiceVoid(t *testing.T, invoice submittedInvoice, message string) {
	t.Helper()
	res := salesInvoices.void(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-01", "Salah harga")
	wantOnlyRefusals(t, res, "void_date: "+message)
	if code := res.postingProblem(t).code; code != "DOCUMENT_SETTLED" {
		t.Errorf("code = %s, want DOCUMENT_SETTLED", code)
	}
}

func TestVoidingASalesInvoiceBeforeTheVoidOfItsCreditNoteIsRefused(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	note := w.voidedCreditNote(t, invoice, "2026-03-15", "1000000", "2026-04-20")

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 2026-04-01 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 2026-04-20); pakai tanggal 2026-04-20 atau sesudahnya")

	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-20", "Salah harga")
	w.requireAgingEqualsLedger(t, "2026-04-10", "2026-04-20")
	mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-04-10")
}

// A Nota Kredit of a paid invoice takes nothing off it, and still holds the invoice's Void while it stands.
func TestVoidingASalesInvoiceBeforeTheVoidOfACreditNoteThatTookNothingOffItIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	paid := w.postedReceipt(t, bank, "2026-03-15", "1000000", invoiceAllocation(invoice, "1000000"))
	note := w.postedCreditNote(t, invoice, "2026-03-16", "1000000")
	customerPayments.mustVoid(t, w.srv.URL, w.admin, paid.ID, paid.Version, "2026-03-25", "Salah terima")
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-20", "Salah faktur")

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 2026-04-01 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 2026-04-20); pakai tanggal 2026-04-20 atau sesudahnya")
}

func TestTheRefusedVoidOfASalesInvoiceNamesItsVoidedPaymentAndCreditNoteByVoidDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	paid := w.postedReceipt(t, bank, "2026-03-15", "500000", invoiceAllocation(invoice, "500000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, paid.ID, paid.Version, "2026-04-20", "Salah terima")
	note := w.voidedCreditNote(t, invoice, "2026-03-16", "500000", "2026-04-10")

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 2026-04-01 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 2026-04-10, Penerimaan Pelanggan "+valueOf(paid.Number)+
		" dibatalkan 2026-04-20); pakai tanggal 2026-04-20 atau sesudahnya")
}
