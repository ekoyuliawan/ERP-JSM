// A payment or Nota Kredit dated before the Void of another that settled the same bill or invoice
// (#460): until that Void date both are in the ledger, so what is owed may not go below zero on any
// date from the new document's on.
package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"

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

// written is an API date as a refusal writes it.
func written(iso string) string {
	day, err := time.Parse(time.DateOnly, iso)
	if err != nil {
		panic(err)
	}
	return core.FormatDate(day)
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
		return "document_date: tanggal pembayaran " + written(date) + " membuat sisa tagihan " + valueOf(bill.Number) +
			" minus, karena Pembayaran Vendor " + valueOf(first.Number) + " baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya"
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

	wantRefusal(t, res, "document_date: tanggal pembayaran 1 Apr 2026 membuat sisa tagihan "+valueOf(bill.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya")
}

func TestAVendorPaymentBeforeAVoidDateIsTakenWhileTheAPBillNeverGoesBelowZero(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	p.voidedPayment(t, bill, "2026-03-15", "400000", "2026-04-20")

	p.postedPayment(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "600000")))

	if got := p.payablesOn(t, "2026-04-01"); !got.IsZero() {
		t.Errorf("Utang Usaha on 1 Apr 2026 = %s, want 0: both payments stand then", got)
	}
}

func TestTheRefusalOfABackdatedVendorPaymentNamesTheEarliestDateThatFits(t *testing.T) {
	p := newPaying(t)
	bill := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	first := p.voidedPayment(t, bill, "2026-03-15", "400000", "2026-04-20")
	second := p.voidedPayment(t, bill, "2026-03-16", "500000", "2026-04-25")
	refusal := func(earliest string) string {
		return "document_date: tanggal pembayaran 1 Apr 2026 membuat sisa tagihan " + valueOf(bill.Number) +
			" minus, karena Pembayaran Vendor " + valueOf(first.Number) + " baru dibatalkan 20 Apr 2026 dan Pembayaran Vendor " +
			valueOf(second.Number) + " baru dibatalkan 25 Apr 2026; pakai tanggal " + earliest + " atau sesudahnya"
	}

	// 600.000 does not fit beside the second alone, so only its Void date frees it.
	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "600000"))),
		refusal("25 Apr 2026"))
	// 200.000 does, once the first is gone.
	wantOnlyRefusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01", vendorAllocation(bill.ID, "200000"))),
		refusal("20 Apr 2026"))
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
		"document_date: tanggal pembayaran 1 Apr 2026 membuat sisa tagihan "+valueOf(bill.Number)+
			" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya")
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
	wantOnlyRefusals(t, res, "document_date: tanggal pembayaran 1 Apr 2026 membuat sisa tagihan "+valueOf(one.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(first.Number)+" baru dibatalkan 20 Apr 2026, dan membuat sisa tagihan "+valueOf(two.Number)+
		" minus, karena Pembayaran Vendor "+valueOf(second.Number)+" baru dibatalkan 25 Apr 2026; pakai tanggal 25 Apr 2026 atau sesudahnya")
}

func TestTheDateNamedAlsoFitsALineWhoseAPBillWasNotYetBooked(t *testing.T) {
	p := newPaying(t)
	one := p.bill(t, p.v, "INV-1", "2026-03-10", "2026-04-09", "1000000")
	two := p.bill(t, p.v, "INV-2", "2026-04-05", "2026-05-05", "500000")
	p.voidedPayment(t, one, "2026-03-15", "1000000", "2026-04-20")
	p.voidedPayment(t, two, "2026-04-10", "500000", "2026-04-25")

	got := refusals(t, p.refusedSubmit(t, vendorPaymentBody(p.v, p.bank, "2026-04-01",
		vendorAllocation(one.ID, "1000000"), vendorAllocation(two.ID, "500000"))))

	if !slices.ContainsFunc(got, func(r string) bool { return strings.HasSuffix(r, "; pakai tanggal 25 Apr 2026 atau sesudahnya") }) {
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
	inTheWay := " minus, karena Penerimaan Pelanggan " + valueOf(first.Number) + " baru dibatalkan 20 Apr 2026"

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-01", "1700000", allocations...)))
	wantOnlyRefusals(t, customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version),
		"document_date: tanggal penerimaan 1 Apr 2026 membuat sisa faktur "+valueOf(invoice.Number)+inTheWay+
			", dan membuat sisa faktur FP/2025/0117"+inTheWay+"; pakai tanggal 20 Apr 2026 atau sesudahnya")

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
		"document_date: tanggal Nota Kredit 1 Apr 2026 membuat sisa faktur "+valueOf(invoice.Number)+
			" minus, karena Penerimaan Pelanggan "+valueOf(first.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya")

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
	wantOnlyRefusals(t, res, "document_date: tanggal penerimaan 1 Apr 2026 membuat sisa faktur "+valueOf(invoice.Number)+
		" minus, karena Nota Kredit "+valueOf(note.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 20 Apr 2026 atau sesudahnya")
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

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 1 Apr 2026 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 20 Apr 2026); pakai tanggal 20 Apr 2026 atau sesudahnya")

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

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 1 Apr 2026 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 20 Apr 2026); pakai tanggal 20 Apr 2026 atau sesudahnya")
}

func TestTheRefusedVoidOfASalesInvoiceNamesItsVoidedPaymentAndCreditNoteByVoidDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	paid := w.postedReceipt(t, bank, "2026-03-15", "500000", invoiceAllocation(invoice, "500000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, paid.ID, paid.Version, "2026-04-20", "Salah terima")
	note := w.voidedCreditNote(t, invoice, "2026-03-16", "500000", "2026-04-10")

	w.refusedInvoiceVoid(t, invoice, "tanggal void Faktur Penjualan 1 Apr 2026 lebih awal daripada void dokumen yang menguranginya (Nota Kredit "+
		valueOf(note.Number)+" dibatalkan 10 Apr 2026, Penerimaan Pelanggan "+valueOf(paid.Number)+
		" dibatalkan 20 Apr 2026); pakai tanggal 20 Apr 2026 atau sesudahnya")
}

// Kredit Pelanggan (#462): a payment or refund that drew credit and was voided still takes it in the
// ledger until its void date, so no document may leave the Customer's credit below zero on a date.

// creditScene is Customer SINAR holding 500.000 of credit from 11 March: a receipt of 1.500.000 that
// settled an invoice of 1.000.000, into a bank funded for refunds.
type creditScene struct {
	world
	bank   cashAccount
	source customerPayment
}

func newCreditScene(t *testing.T) creditScene {
	t.Helper()
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	return creditScene{world: w, bank: bank, source: w.postedOverpayment(t, bank, "2026-03-11", paid, "1500000", "1000000")}
}

// openInvoice posts an invoice of amount dated 12 March, to draw credit on.
func (s creditScene) openInvoice(t *testing.T, amount string) submittedInvoice {
	t.Helper()
	return s.postedPlainInvoice(t, "2026-03-12", amount)
}

// drawing is a receipt of no cash on date settling invoice with credit alone.
func (s creditScene) drawing(date string, invoice submittedInvoice, credit string) map[string]any {
	return paymentBody(s.sinar, s.bank, date, "0", withCredit(invoiceAllocation(invoice, "0"), credit))
}

func (s creditScene) postedDrawing(t *testing.T, date string, invoice submittedInvoice, credit string) customerPayment {
	t.Helper()
	return s.postedReceipt(t, s.bank, date, "0", withCredit(invoiceAllocation(invoice, "0"), credit))
}

func (s creditScene) voidReceipt(t *testing.T, p customerPayment, date string) {
	t.Helper()
	customerPayments.mustVoid(t, s.srv.URL, s.admin, p.ID, p.Version, date, "Salah terima")
}

// voidedDrawing posts a receipt on 15 March that draws 500.000 of credit and voids it on 20 April.
func (s creditScene) voidedDrawing(t *testing.T) customerPayment {
	t.Helper()
	a := s.postedDrawing(t, "2026-03-15", s.openInvoice(t, "500000"), "500000")
	s.voidReceipt(t, a, "2026-04-20")
	return a
}

func (s creditScene) submitReceipt(t *testing.T, body map[string]any) response {
	t.Helper()
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, s.srv.URL, s.admin, body))
	return customerPayments.transition(t, s.srv.URL, s.admin, "submit", draft.ID, draft.Version)
}

func (s creditScene) submitRefund(t *testing.T, date, amount string) response {
	t.Helper()
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, s.srv.URL, s.admin, refundBody(s.sinar, s.bank, date, amount)))
	return customerRefunds.transition(t, s.srv.URL, s.admin, "submit", draft.ID, draft.Version)
}

// creditShortFrom is how the refusal of dateName reads when it leaves SINAR's credit below zero because
// the document inTheWay was only voided later, naming earliest.
func (s creditScene) creditShortFrom(field, dateName, date, inTheWay, voidDate, earliest string) string {
	return field + ": " + dateName + " " + written(date) + " membuat sisa Kredit Pelanggan " + s.sinar.Code +
		" minus, karena " + inTheWay + " baru dibatalkan " + written(voidDate) + "; pakai tanggal " + written(earliest) + " atau sesudahnya"
}

func (s creditScene) requireNoNegativeCredit(t *testing.T, days ...string) {
	t.Helper()
	for _, day := range days {
		if credit := decimal.RequireFromString(s.agingOn(t, day).Totals.Credit); credit.IsNegative() {
			t.Errorf("aging credit on %s = %s, want none below zero", day, credit)
		}
	}
	s.requireAgingEqualsLedger(t, days...)
}

func TestAReceiptThatDrawsCreditBeforeTheVoidOfTheReceiptThatDrewItIsRefused(t *testing.T) {
	s := newCreditScene(t)
	a := s.voidedDrawing(t)
	invoice := s.openInvoice(t, "500000")
	refusal := func(date string) string {
		return s.creditShortFrom("document_date", "tanggal penerimaan", date, "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20")
	}

	// Inside the days A still stands, and dated before A itself.
	for _, date := range []string{"2026-04-01", "2026-03-12", "2026-04-19"} {
		wantOnlyRefusals(t, s.submitReceipt(t, s.drawing(date, invoice, "500000")), refusal(date))
	}

	s.postedDrawing(t, "2026-04-20", invoice, "500000")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-10", "2026-04-20")
}

func TestARefundBeforeTheVoidOfTheReceiptThatDrewTheCreditIsRefused(t *testing.T) {
	s := newCreditScene(t)
	a := s.voidedDrawing(t)

	wantOnlyRefusals(t, s.submitRefund(t, "2026-04-01", "500000"),
		s.creditShortFrom("document_date", "tanggal pengembalian", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))

	s.postedRefund(t, s.bank, "2026-04-20", "500000")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-10", "2026-04-20")
}

func TestAReceiptThatDrawsCreditBeforeTheVoidOfTheRefundThatPaidItBackIsRefused(t *testing.T) {
	s := newCreditScene(t)
	a := s.postedRefund(t, s.bank, "2026-03-15", "500000")
	customerRefunds.mustVoid(t, s.srv.URL, s.admin, a.ID, a.Version, "2026-04-20", "Salah kirim")
	invoice := s.openInvoice(t, "500000")

	wantOnlyRefusals(t, s.submitReceipt(t, s.drawing("2026-04-01", invoice, "500000")),
		s.creditShortFrom("document_date", "tanggal penerimaan", "2026-04-01", "Pengembalian Dana Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))

	s.postedDrawing(t, "2026-04-20", invoice, "500000")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-20")
}

func TestPostingAReceiptThatDrawsCreditRechecksTheVoidsSinceItWasSubmitted(t *testing.T) {
	s := newCreditScene(t)
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, s.srv.URL, s.admin,
		s.drawing("2026-04-01", s.openInvoice(t, "500000"), "500000")))
	waiting := decodeInto[customerPayment](t, customerPayments.mustTransition(t, s.srv.URL, s.admin, "submit", draft.ID, draft.Version))
	a := s.voidedDrawing(t)

	res := customerPayments.transition(t, s.srv.URL, s.admin, "post", waiting.ID, waiting.Version)

	wantOnlyRefusals(t, res,
		s.creditShortFrom("document_date", "tanggal penerimaan", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))
}

func TestVoidingTheReceiptThatMadeTheCreditBeforeTheVoidOfTheReceiptThatDrewItIsRefused(t *testing.T) {
	s := newCreditScene(t)
	a := s.voidedDrawing(t)

	res := customerPayments.void(t, s.srv.URL, s.admin, s.source.ID, s.source.Version, "2026-04-01", "Salah terima")

	if got, want := res.postingProblem(t).fields, []string{"void_date CUSTOMER_CREDIT_USED"}; !slices.Equal(got, want) {
		t.Errorf("fields = %v, want %v", got, want)
	}
	wantOnlyRefusals(t, res,
		s.creditShortFrom("void_date", "tanggal void", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))
	s.voidReceipt(t, s.source, "2026-04-20")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-10", "2026-04-20")
}

func TestVoidingTheCreditNoteThatMadeTheCreditBeforeTheVoidOfTheReceiptThatDrewItIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedReceipt(t, bank, "2026-03-11", "1000000", invoiceAllocation(paid, "1000000"))
	note := w.postedCreditNote(t, paid, "2026-03-11", "500000")
	s := creditScene{world: w, bank: bank}
	a := s.voidedDrawing(t)

	res := creditNotes.void(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-01", "Salah faktur")

	wantOnlyRefusals(t, res,
		s.creditShortFrom("void_date", "tanggal void", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-20", "Salah faktur")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-20")
}

func TestAReceiptMayDrawBeforeAVoidTheCreditTheVoidedDocumentLeft(t *testing.T) {
	s := newCreditScene(t)
	a := s.postedDrawing(t, "2026-03-15", s.openInvoice(t, "200000"), "200000")
	s.voidReceipt(t, a, "2026-04-20")

	s.postedDrawing(t, "2026-04-01", s.openInvoice(t, "300000"), "300000")

	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-20")
}

func TestAReceiptMayDrawBeforeAVoidTheCreditAnotherSourceCovers(t *testing.T) {
	s := newCreditScene(t)
	a := s.voidedDrawing(t)
	invoice := s.openInvoice(t, "500000")
	paid := s.openInvoice(t, "1000000")
	// The second source is only booked on 10 April, so the days before it stay short.
	s.postedOverpayment(t, s.bank, "2026-04-10", paid, "1500000", "1000000")

	wantOnlyRefusals(t, s.submitReceipt(t, s.drawing("2026-04-01", invoice, "500000")),
		s.creditShortFrom("document_date", "tanggal penerimaan", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-10"))

	s.postedDrawing(t, "2026-04-10", invoice, "500000")
	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-10", "2026-04-20")
}

func TestAReceiptMayDrawBeforeAVoidTheCreditAnEarlierSourceCovers(t *testing.T) {
	s := newCreditScene(t)
	s.voidedDrawing(t)
	s.postedOverpayment(t, s.bank, "2026-03-20", s.openInvoice(t, "1000000"), "1500000", "1000000")

	s.postedDrawing(t, "2026-04-01", s.openInvoice(t, "500000"), "500000")

	s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-20")
}

func TestAReceiptShortOfBothItsInvoiceAndItsCreditNamesOneDateThatFitsBoth(t *testing.T) {
	s := newCreditScene(t)
	a := s.voidedDrawing(t)
	invoice := s.openInvoice(t, "500000")
	c := s.postedReceipt(t, s.bank, "2026-03-20", "500000", invoiceAllocation(invoice, "500000"))
	s.voidReceipt(t, c, "2026-04-25")

	wantOnlyRefusals(t, s.submitReceipt(t, s.drawing("2026-04-01", invoice, "500000")),
		"document_date: tanggal penerimaan 1 Apr 2026 membuat sisa faktur "+valueOf(invoice.Number)+
			" minus, karena Penerimaan Pelanggan "+valueOf(c.Number)+" baru dibatalkan 25 Apr 2026, dan membuat sisa Kredit Pelanggan "+
			s.sinar.Code+" minus, karena Penerimaan Pelanggan "+valueOf(a.Number)+" baru dibatalkan 20 Apr 2026; pakai tanggal 25 Apr 2026 atau sesudahnya")
}

// A receipt that draws credit and overpays adds only the difference to the credit, so its Void takes only
// that away: 500.000 of the first receipt and 200.000 of this one cover 500.000 drawn, but not 600.000.
func TestVoidingAReceiptThatDrewCreditAndOverpaidCountsOnlyWhatItAdded(t *testing.T) {
	for name, c := range map[string]struct {
		drawn   string
		refused bool
	}{
		"the voided drawing fits without it":         {drawn: "500000"},
		"the voided drawing needs what it has added": {drawn: "600000", refused: true},
	} {
		t.Run(name, func(t *testing.T) {
			s := newCreditScene(t)
			// Draws 100.000 of the first 500.000 and overpays 300.000.
			mixed := s.postedReceipt(t, s.bank, "2026-03-13", "400000",
				withCredit(invoiceAllocation(s.openInvoice(t, "200000"), "100000"), "100000"))
			a := s.postedDrawing(t, "2026-03-15", s.openInvoice(t, "700000"), c.drawn)
			s.voidReceipt(t, a, "2026-04-20")

			res := customerPayments.void(t, s.srv.URL, s.admin, mixed.ID, mixed.Version, "2026-04-01", "Salah terima")

			if c.refused {
				wantOnlyRefusals(t, res,
					s.creditShortFrom("void_date", "tanggal void", "2026-04-01", "Penerimaan Pelanggan "+valueOf(a.Number), "2026-04-20", "2026-04-20"))
				return
			}
			if res.status != http.StatusOK {
				t.Fatalf("status = %d, want 200; body %s", res.status, res.body)
			}
			s.requireNoNegativeCredit(t, "2026-04-01", "2026-04-20")
		})
	}
}
