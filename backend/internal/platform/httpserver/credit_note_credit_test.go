package httpserver_test

import (
	"net/http"
	"strings"
	"testing"
)

// paidInvoice posts an invoice of amount on date and a payment on payDate that settles paid of it.
func (w world) paidInvoice(t *testing.T, bank cashAccount, date, amount, payDate, paid string) (submittedInvoice, customerPayment) {
	t.Helper()
	invoice := w.postedPlainInvoice(t, date, amount)
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, payDate, paid, invoiceAllocation(invoice, paid))))
	return invoice, decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version))
}

// postedCreditNote cancels amount of line 1 of invoice on date and posts it.
func (w world) postedCreditNote(t *testing.T, invoice submittedInvoice, date, amount string) creditNote {
	t.Helper()
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, date, "Batal", cancelLine(1, amount))))
	return decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestACreditNoteBeyondWhatAPaidInvoiceStillOwesBecomesCustomerCredit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	partly, payment := w.paidInvoice(t, bank, "2026-03-10", "10000000", "2026-03-15", "9000000")
	paid, _ := w.paidInvoice(t, bank, "2026-03-11", "6000000", "2026-03-16", "6000000")

	// 2000000 cancelled of an invoice owing 1000000: the invoice owes nothing and 1000000 is credit.
	overPartly := w.postedCreditNote(t, partly, "2026-03-20", "2000000")
	if r, c := valueOf(overPartly.InvoiceReduction), valueOf(overPartly.CreditAmount); r != "1000000" || c != "1000000" {
		t.Errorf("partly paid: reduction %s credit %s, want 1000000 and 1000000", r, c)
	}
	if got, want := w.invoiceSettlement(t, partly).summary(), "0 PAID "+valueOf(payment.Number)+":9000000"; got != want {
		t.Errorf("settlement of the partly paid invoice = %q, want %q", got, want)
	}

	// Nothing of a paid invoice is owed: all of the cancelled value is credit.
	overPaid := w.postedCreditNote(t, paid, "2026-03-21", "4000000")
	if r, c := valueOf(overPaid.InvoiceReduction), valueOf(overPaid.CreditAmount); r != "0" || c != "4000000" {
		t.Errorf("paid: reduction %s credit %s, want 0 and 4000000", r, c)
	}

	want := "available 5000000: " + valueOf(overPartly.Number) + " 1000000/0/1000000; " + valueOf(overPaid.Number) + " 4000000/0/4000000; "
	if got := w.customerCredit(t, w.sinar).summary(); got != want {
		t.Errorf("credit = %q, want %q: the excess of Nota Kredit is credit like an overpayment", got, want)
	}
}

func TestCreditOfACreditNoteIsUsedByAPaymentAfterOverpaymentsAndBlocksItsVoidUntilThePaymentIsVoided(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid, _ := w.paidInvoice(t, bank, "2026-03-10", "10000000", "2026-03-15", "10000000")
	note := w.postedCreditNote(t, paid, "2026-03-20", "4000000")
	// An overpayment dated after the Nota Kredit comes after it in the order credit is used.
	other := w.postedPlainInvoice(t, "2026-03-11", "1000000")
	overpayment := w.postedOverpayment(t, bank, "2026-03-22", other, "1500000", "1000000")
	open := w.postedPlainInvoice(t, "2026-03-25", "4300000")

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-26", "0", withCredit(invoiceAllocation(open, "0"), "4300000"))))
	using := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	want := "available 200000: " +
		valueOf(note.Number) + " 4000000/4000000/0 <-" + valueOf(using.Number) + ":4000000; " +
		valueOf(overpayment.Number) + " 500000/300000/200000 <-" + valueOf(using.Number) + ":300000; "
	if got := w.customerCredit(t, w.sinar).summary(); got != want {
		t.Errorf("credit = %q, want %q: the Nota Kredit is the oldest source, then the overpayment", got, want)
	}

	void := func() response {
		return creditNotes.void(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-27", "Salah")
	}
	if res := void(); res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), valueOf(using.Number)) || !strings.Contains(string(res.body), "CUSTOMER_CREDIT_USED") {
		t.Errorf("void of a Nota Kredit whose credit is used: status %d body %s, want 422 CUSTOMER_CREDIT_USED naming %s", res.status, res.body, valueOf(using.Number))
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, using.ID, using.Version, "2026-03-27", "Salah")
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-27", "Salah")
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 500000: "+valueOf(overpayment.Number)+" 500000/0/500000; "; got != want {
		t.Errorf("credit after both voids = %q, want %q: the voided Nota Kredit's credit is gone", got, want)
	}
}

func TestAgingAndTheBalanceSheetCountTheCreditOfACreditNoteFromItsDateUntilItsVoidAndEqualTheLedger(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	partly, _ := w.paidInvoice(t, bank, "2026-03-10", "10000000", "2026-03-15", "9000000")
	paid, _ := w.paidInvoice(t, bank, "2026-03-11", "6000000", "2026-03-16", "6000000")
	// Dated before the payment that settled the invoice, posted after it: of the 2000000 only 1000000 was still owed.
	over := w.postedCreditNote(t, partly, "2026-03-12", "2000000")
	w.postedCreditNote(t, paid, "2026-03-21", "4000000")
	creditNotes.mustVoid(t, w.srv.URL, w.admin, over.ID, over.Version, "2026-04-10", "Salah")

	// The credit is what the Nota Kredit left over its invoice: 1000000 and 4000000, the first until its void.
	for date, want := range map[string]string{
		"2026-03-11": "credit 0 | balance 16000000",
		"2026-03-13": "credit 1000000 | balance 14000000",
		"2026-03-17": "credit 1000000 | balance -1000000",
		"2026-03-31": "credit 5000000 | balance -5000000",
		"2026-04-10": "credit 4000000 | balance -3000000",
	} {
		report := w.agingOn(t, date)
		if got := "credit " + report.Totals.Credit + " | balance " + report.Totals.Balance; got != want {
			t.Errorf("aging on %s = %q, want %q", date, got, want)
		}
	}
	w.requireAgingEqualsLedger(t, "2026-03-11", "2026-03-13", "2026-03-17", "2026-03-31", "2026-04-10")

	// The Neraca on 2026-03-31 shows the 5000000 as a liability, and Piutang usaha without it.
	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31")
	if got, want := report.total(t, "CUSTOMER_CREDIT"), "5000000"; got != want {
		t.Errorf("Kredit pelanggan on the Neraca = %s, want %s", got, want)
	}
	report.requireBalanced(t)
}

func TestACustomerRefundPaysBackTheCreditOfACreditNoteAndTheNoteCannotBeVoidedWhileTheRefundStands(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid, _ := w.paidInvoice(t, bank, "2026-03-10", "5000000", "2026-03-15", "5000000")
	note := w.postedCreditNote(t, paid, "2026-03-20", "2000000")

	refund := w.postedRefund(t, bank, "2026-03-25", "1500000")
	if len(refund.CreditSources) != 1 || refund.CreditSources[0].Kind != "CREDIT_NOTE" || refund.CreditSources[0].DocumentID != note.ID ||
		refund.CreditSources[0].Number != valueOf(note.Number) || refund.CreditSources[0].Amount != "1500000" {
		t.Errorf("credit sources = %+v, want 1500000 of the CREDIT_NOTE %s", refund.CreditSources, valueOf(note.Number))
	}
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 500000: "+valueOf(note.Number)+" 2000000/1500000/500000 <-"+valueOf(refund.Number)+":1500000; "; got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}

	if res := creditNotes.void(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-27", "Salah"); res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), valueOf(refund.Number)) {
		t.Errorf("void while the refund stands: status %d body %s, want 422 naming %s", res.status, res.body, valueOf(refund.Number))
	}
	customerRefunds.mustVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version, "2026-03-27", "Salah")
	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-27", "Salah")
}

func TestTheFormOfACreditNoteOffersAPaidInvoiceAndAnInvoiceShowsWhatItsCreditNoteReducedAndLeftAsCredit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice, _ := w.paidInvoice(t, bank, "2026-03-10", "10000000", "2026-03-15", "9000000")
	options := func() []struct {
		ID          string `json:"id"`
		Outstanding string `json:"outstanding"`
	} {
		return decodeInto[struct {
			Invoices []struct {
				ID          string `json:"id"`
				Outstanding string `json:"outstanding"`
			} `json:"invoices"`
		}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin)).Invoices
	}
	if got := options(); len(got) != 1 || got[0].ID != invoice.ID || got[0].Outstanding != "1000000" {
		t.Fatalf("form options = %+v, want the invoice owing 1000000", got)
	}

	note := w.postedCreditNote(t, invoice, "2026-03-20", "2000000")
	if got := options(); len(got) != 1 || got[0].Outstanding != "0" {
		t.Errorf("form options after the note = %+v, want the paid invoice still offered, owing 0: it has 8000000 left to cancel", got)
	}
	settled := w.invoiceSettlement(t, invoice)
	if len(settled.CreditNotes) != 1 || settled.CreditNotes[0].Total != "2000000" || settled.CreditNotes[0].Reduction != "1000000" || settled.CreditNotes[0].Number != valueOf(note.Number) {
		t.Errorf("credit notes of the invoice = %+v, want %s of 2000000 that reduced it by 1000000", settled.CreditNotes, valueOf(note.Number))
	}

	w.postedCreditNote(t, invoice, "2026-03-21", "8000000")
	if got := options(); len(got) != 0 {
		t.Errorf("form options once every line is cancelled = %+v, want none", got)
	}
}
