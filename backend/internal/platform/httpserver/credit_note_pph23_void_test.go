package httpserver_test

import (
	"net/url"
	"strings"
	"testing"
)

const correctedCode = "WITHHOLDING_CERTIFICATE_CORRECTED"

// twoServices is an invoice of two 5000000 services with PPN (total 11100000, Faktur Pajak recorded), of which a
// withholding Customer is estimated to withhold 100000 on each, and the Cash Account it pays into.
func (w world) twoServices(t *testing.T) (submittedInvoice, cashAccount) {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	service := invoiceLine(w.jasa, "1", "5000000", &w.ppn)
	return w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", service, service)), bank
}

// booksOf is what a refused Void must leave as it was: what is left of the invoice, the Bukti Potong, and the ledger.
func (w world) booksOf(t *testing.T, invoice submittedInvoice) string {
	t.Helper()
	settled := w.invoiceSettlement(t, invoice)
	return "outstanding " + settled.Outstanding + "; " + summaries(w.certificates(t, url.Values{})) + " " +
		strings.Join(mustTrialBalance(t, w.srv.URL, w.admin, "date_from=2026-01-01&date_to=2026-12-31").rows(), " | ")
}

func TestAnOlderCreditNoteIsRefusedItsVoidWhileItWouldLeaveANewerOneCorrectingTooMuch(t *testing.T) {
	for name, c := range map[string]struct{ cash, pph23, firstCorrection, secondCorrection string }{
		// 150000 withheld: without the first Nota Kredit, the second corrects 100000 and leaves 50000 for a service
		// still estimated at 100000.
		"paid in full, withheld short": {"10950000", "150000", "50000", "100000"},
		// Half paid: the first corrects nothing itself, yet without it the second leaves nothing on the other service.
		"half paid": {"5450000", "100000", "0", "100000"},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			invoice, bank := w.twoServices(t)
			w.postedPayment(t, bank, invoice, "2026-03-15", c.cash, c.pph23)
			first := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))
			second := w.postedNotedCreditNote(t, invoice, "2026-03-21", cancelLine(2, "5000000"))
			if valueOf(first.PPh23Correction) != c.firstCorrection || valueOf(second.PPh23Correction) != c.secondCorrection {
				t.Fatalf("corrections %s and %s, want %s and %s", valueOf(first.PPh23Correction), valueOf(second.PPh23Correction), c.firstCorrection, c.secondCorrection)
			}
			before := w.booksOf(t, invoice)

			creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, first.ID, first.Version, voidRefusal{
				date: "2026-03-30", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
			})
			res := creditNotes.void(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-03-30", "Salah")
			if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, valueOf(second.Number)) {
				t.Errorf("message = %q, want it to name %s", message, valueOf(second.Number))
			}
			if after := w.booksOf(t, invoice); after != before {
				t.Errorf("books after the refusal =\n%s\nwant them as before\n%s", after, before)
			}
		})
	}
}

// Two receipts each withheld 100000 and the Nota Kredit over one service took its 100000 off the newer one's Bukti
// Potong. Voiding the older would leave no Bukti Potong for the service still given, though its own was never reduced;
// voiding the newer is refused for both reasons, naming the Nota Kredit once.
func TestAPaymentIsRefusedItsVoidWhileItWouldLeaveACreditNoteCorrectingTooMuch(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	older := w.postedPayment(t, bank, invoice, "2026-03-15", "5450000", "100000")
	newer := w.postedPayment(t, bank, invoice, "2026-03-16", "5450000", "100000")
	note := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))
	if valueOf(note.PPh23Correction) != "100000" {
		t.Fatalf("correction = %s, want 100000", valueOf(note.PPh23Correction))
	}

	for name, payment := range map[string]customerPayment{"older": older, "newer": newer} {
		customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, voidRefusal{
			date: "2026-03-30", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
		})
		res := customerPayments.void(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-03-30", "Salah")
		if message := res.postingMessage(t, "withholding_certificates"); strings.Count(message, valueOf(note.Number)) != 1 {
			t.Errorf("message for the %s = %q, want it to name %s once", name, message, valueOf(note.Number))
		}
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-30", "Salah")
	customerPayments.mustVoid(t, w.srv.URL, w.admin, older.ID, older.Version, "2026-03-30", "Salah")
}

// Paid in full, each Nota Kredit corrected exactly the PPh 23 of its own service: either may be voided.
func TestAnOlderCreditNoteOverAFullyWithheldInvoiceIsVoided(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	w.postedPayment(t, bank, invoice, "2026-03-15", "10900000", "200000")
	first := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))
	w.postedNotedCreditNote(t, invoice, "2026-03-21", cancelLine(2, "5000000"))

	creditNotes.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-03-30", "Salah")

	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "100000" {
		t.Errorf("certificates = %s, want one of 100000", summaries(got))
	}
}

// 2% of 4.50 is 0.09, but of each half, 2.25, rounds up to 0.05: without the older Nota Kredit, the newer leaves 0.04
// on each line for a half estimated at 0.05. That is rounding, one minor unit a line, not a correction that became too
// large.
func TestAnOlderCreditNoteIsVoidedWhenOnlyRoundingLeavesLessThanEstimated(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	line := invoiceLine(w.jasa, "1", "4.50", &w.ppn)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", line, line))
	w.postedPayment(t, bank, invoice, "2026-03-15", "9.82", "0.18")
	halves := []map[string]any{cancelLine(1, "2.25"), cancelLine(2, "2.25")}
	first := w.postedNotedCreditNote(t, invoice, "2026-03-20", halves...)
	second := w.postedNotedCreditNote(t, invoice, "2026-03-21", halves...)
	if valueOf(first.PPh23Correction) != "0.08" || valueOf(second.PPh23Correction) != "0.1" {
		t.Fatalf("corrections %s and %s, want 0.08 and 0.1", valueOf(first.PPh23Correction), valueOf(second.PPh23Correction))
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-03-30", "Salah")

	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "0.08" {
		t.Errorf("certificates = %s, want one of 0.08", summaries(got))
	}
}

// One Penerimaan Pelanggan settles two invoices, and each is checked: here the Nota Kredit is over the second.
func TestAPaymentOfTwoInvoicesIsRefusedItsVoidByACreditNoteOverEitherOfThem(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	other := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "6450000",
		invoiceAllocation(other, "1000000"), withPPh23(invoiceAllocation(invoice, "5450000"), "100000"))))
	both := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	w.postedPayment(t, bank, invoice, "2026-03-16", "5450000", "100000")
	w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))

	customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, both.ID, both.Version, voidRefusal{
		date: "2026-03-30", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
	})
}

// The way out of a refused Void: void the newer Nota Kredit, then the older, then make the newer again, whose
// correction is now what it is alone.
func TestVoidingTheNewerCreditNoteFirstGivesTheCorrectionAnew(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	w.postedPayment(t, bank, invoice, "2026-03-15", "10950000", "150000")
	first := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))
	second := w.postedNotedCreditNote(t, invoice, "2026-03-21", cancelLine(2, "5000000"))

	creditNotes.mustVoid(t, w.srv.URL, w.admin, second.ID, second.Version, "2026-03-30", "Salah")
	creditNotes.mustVoid(t, w.srv.URL, w.admin, first.ID, first.Version, "2026-03-30", "Salah")
	again := w.postedNotedCreditNote(t, invoice, "2026-03-31", cancelLine(2, "5000000"))

	if got := w.certificates(t, url.Values{}); valueOf(again.PPh23Correction) != "50000" || len(got) != 1 || got[0].Amount != "100000" {
		t.Errorf("correction %s, certificates %s; want 50000 and one of 100000", valueOf(again.PPh23Correction), summaries(got))
	}
}

// A Nota Kredit that cancels services never paid corrects nothing, so voiding the payment leaves nothing too large,
// though the payment's own PPh 23 goes with it.
func TestAPaymentIsVoidedWhenNoCreditNoteCorrectedAnything(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	payment := w.postedPayment(t, bank, invoice, "2026-03-15", "5450000", "100000")
	w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))

	customerPayments.mustVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-03-30", "Salah")

	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Errorf("certificates = %s, want none", summaries(got))
	}
}

// The refusal joins the others a Void has: here the older Nota Kredit's Kredit Pelanggan was spent too.
func TestARefusedCreditNoteVoidNamesEveryReason(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	w.postedPayment(t, bank, invoice, "2026-03-15", "10950000", "150000")
	first := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "5000000"))
	w.postedNotedCreditNote(t, invoice, "2026-03-21", cancelLine(2, "5000000"))
	other := w.postedPlainInvoice(t, "2026-03-22", "1000000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-25", "0", withCredit(invoiceAllocation(other, "0"), "1000000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)

	creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, first.ID, first.Version, voidRefusal{
		date: "2026-03-30", reason: "Salah", code: correctedCode,
		fields: []string{"withholding_certificates " + correctedCode, "customer_credit CUSTOMER_CREDIT_USED"},
	})
}
