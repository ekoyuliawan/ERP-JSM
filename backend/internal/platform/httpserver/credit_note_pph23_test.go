package httpserver_test

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
)

// withheldInvoice posts on invoiceDate an invoice of one 10000000 service with PPN (total 11100000, Faktur Pajak
// recorded), which the Customer pays in full on 2026-03-15 with 10900000 cash and 200000 of PPh 23 withheld.
func (w world) withheldInvoice(t *testing.T, bank cashAccount, invoiceDate, taxInvoice string) submittedInvoice {
	t.Helper()
	invoice := w.postedInvoice(t, invoiceDate, invoiceLine(w.jasa, "1", "10000000", &w.ppn))
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, taxInvoice, "2026-03-12")
	w.postedPayment(t, bank, invoice, "2026-03-15", "10900000", "200000")
	return invoice
}

// paidWithPPh23 is withheldInvoice on 2026-03-10 for a Customer that withholds, whose Bukti Potong is received as
// number on 2026-03-20 unless number is "".
func (w world) paidWithPPh23(t *testing.T, number string) (submittedInvoice, cashAccount) {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withheldInvoice(t, bank, "2026-03-10", taxInvoiceNumber)
	if number != "" {
		w.mustOK(t, w.receiveCertificates(t, w.admin, number, "2026-03-20", w.certificates(t, url.Values{})[0]))
	}
	return invoice, bank
}

// postedPPh23CreditNote cancels amount of line 1 of invoice on date, with the buyer's note it needs, and posts it.
func (w world) postedPPh23CreditNote(t *testing.T, invoice submittedInvoice, date, amount string) creditNote {
	t.Helper()
	return w.postedNotedCreditNote(t, invoice, date, cancelLine(1, amount))
}

// postedNotedCreditNote cancels lines of invoice on date, with the buyer's note it needs, and posts it.
func (w world) postedNotedCreditNote(t *testing.T, invoice submittedInvoice, date string, lines ...map[string]any) creditNote {
	t.Helper()
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(invoice, date, "Batal", lines...), "NP-"+date)))
	return decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// postedPayment pays cash of invoice on date into bank, with pph23 withheld.
func (w world) postedPayment(t *testing.T, bank cashAccount, invoice submittedInvoice, date, cash, pph23 string) customerPayment {
	t.Helper()
	return w.postedReceipt(t, bank, date, cash, withPPh23(invoiceAllocation(invoice, cash), pph23))
}

func TestACreditNoteCorrectsThePPh23TheCustomerWithheldOnTheCancelledServicesAndAwaitsItsCorrectedBuktiPotong(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-001")

	// Half of the service is cancelled: 5000000 + 550000 PPN, of which 2% PPh 23 (100000) was withheld.
	posted := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")
	if posted.Total != "5550000" || valueOf(posted.PPh23Correction) != "100000" ||
		valueOf(posted.InvoiceReduction) != "0" || valueOf(posted.CreditAmount) != "5450000" {
		t.Errorf("total %s, correction %s, reduction %s, credit %s; want 5550000, 100000, 0 and 5450000: the net effect on the receivable is the Total less the correction",
			posted.Total, valueOf(posted.PPh23Correction), valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount))
	}
	want := "4101 DEBIT IDR@1 5000000=5000000 - " + w.jasa.Name + "; 2101 DEBIT IDR@1 550000=550000 - -; 1201 CREDIT IDR@1 5550000=5550000 - -; " +
		"1201 DEBIT IDR@1 100000=100000 - -; 1301 CREDIT IDR@1 100000=100000 - -; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	if got, wanted := w.customerCredit(t, w.sinar).summary(), "available 5450000: "+valueOf(posted.Number)+" 5450000/0/5450000; "; got != wanted {
		t.Errorf("credit = %q, want %q", got, wanted)
	}

	// The Bukti Potong the Customer handed over is now worth 100000 and waits for its correction.
	got := w.certificates(t, url.Values{})
	if len(got) != 1 || got[0].Amount != "100000" || got[0].Status != "CORRECTION_PENDING" || valueOf(got[0].Number) != "BP-001" {
		t.Errorf("certificates = %s, want one of 100000 CORRECTION_PENDING still numbered BP-001", summaries(got))
	}
	if total := w.certificateTotal(t, ""); total != "100000" {
		t.Errorf("total = %s, want the 100000 the correction leaves", total)
	}
}

// halfPaidWithPPh23 posts an invoice of one 10000000 service with PPN (total 11100000, Faktur Pajak recorded) whose
// Customer, a withholder, pays half on 2026-03-15: 5450000 cash and 100000 of PPh 23 withheld. Its Bukti Potong is
// received as BP-001 on 2026-03-20.
func (w world) halfPaidWithPPh23(t *testing.T) submittedInvoice {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	w.postedPayment(t, bank, invoice, "2026-03-15", "5450000", "100000")
	w.mustOK(t, w.receiveCertificates(t, w.admin, "BP-001", "2026-03-20", w.certificates(t, url.Values{})[0]))
	return invoice
}

// The Bukti Potong holds the PPh 23 of the services still given, so cancelling what the Customer never paid, and
// never withheld on, corrects nothing: of the 200000 the invoice estimates the Customer withheld 100000, and
// 100000 is still estimated on the half that stays.
func TestACreditNoteCancellingServicesTheCustomerNeverPaidCorrectsNoPPh23(t *testing.T) {
	w := newWorld(t)
	invoice := w.halfPaidWithPPh23(t)

	posted := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")

	if valueOf(posted.PPh23Correction) != "0" || valueOf(posted.InvoiceReduction) != "5550000" || valueOf(posted.CreditAmount) != "0" {
		t.Errorf("correction %s, reduction %s, credit %s; want 0, 5550000 and 0: all of the Total takes the unpaid half off the invoice",
			valueOf(posted.PPh23Correction), valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount))
	}
	want := "4101 DEBIT IDR@1 5000000=5000000 - " + w.jasa.Name + "; 2101 DEBIT IDR@1 550000=550000 - -; 1201 CREDIT IDR@1 5550000=5550000 - -; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s: no PPh 23 Dibayar Dimuka", got, want)
	}
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "100000" || got[0].Status != "RECEIVED" || valueOf(got[0].Number) != "BP-001" {
		t.Errorf("certificates = %s, want one of 100000 RECEIVED as BP-001 untouched", summaries(got))
	}
}

func TestACreditNoteCorrectsNoMorePPh23ThanWasWithheldAndNotYetCorrectedStartingFromTheNewestCertificate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	// The Customer withheld 150000 in all, less than the 200000 its invoice estimates: 100000 in the first payment, 50000 in the second.
	pay := func(date, cash, pph23 string) customerPayment {
		draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
			paymentBody(w.sinar, bank, date, cash, withPPh23(invoiceAllocation(invoice, cash), pph23))))
		return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	}
	first, second := pay("2026-03-15", "5000000", "100000"), pay("2026-03-16", "5950000", "50000")
	w.mustOK(t, w.receiveCertificates(t, w.admin, "BP-1", "2026-03-20", w.certificates(t, url.Values{"status": {"PENDING"}})[0]))
	certificates := func() string { return summaries(w.certificates(t, url.Values{})) }
	number, firstNo, secondNo := valueOf(invoice.Number), valueOf(first.Number), valueOf(second.Number)

	// The Customer withheld 150000 and the half that stays is still estimated at 100000, so only the 50000 above it is
	// corrected, and it comes off the newest certificate first.
	one := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")
	if valueOf(one.PPh23Correction) != "50000" || valueOf(one.InvoiceReduction) != "0" || valueOf(one.CreditAmount) != "5500000" {
		t.Errorf("first correction %s, reduction %s, credit %s; want 50000, 0 and 5500000: the Bukti Potong keeps the PPh 23 of the half that stays",
			valueOf(one.PPh23Correction), valueOf(one.InvoiceReduction), valueOf(one.CreditAmount))
	}
	want := firstNo + " " + number + " 100000 RECEIVED BP-1; " + secondNo + " " + number + " 0 PENDING -; "
	if got := certificates(); got != want {
		t.Errorf("certificates after the first = %q, want %q: the newest lost its 50000, the older stays as received", got, want)
	}

	// Nothing stays of the invoice now, so the other 100000 withheld is corrected, the older certificate's all of it.
	two := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	if valueOf(two.PPh23Correction) != "100000" || valueOf(two.InvoiceReduction) != "0" || valueOf(two.CreditAmount) != "5450000" {
		t.Errorf("second correction %s, reduction %s, credit %s; want 100000, 0 and 5450000: all that is left of what was withheld",
			valueOf(two.PPh23Correction), valueOf(two.InvoiceReduction), valueOf(two.CreditAmount))
	}
	want = firstNo + " " + number + " 0 CORRECTION_PENDING BP-1; " + secondNo + " " + number + " 0 PENDING -; "
	if got := certificates(); got != want {
		t.Errorf("certificates after the second = %q, want %q: emptied certificates are kept at 0", got, want)
	}
}

// Two Nota Kredit each cancelling half of the one line cancel all of it, and between them correct all the PPh 23 the
// Customer withheld, though each half alone rounds down: 2% of 220 is 4.4, so 4, but 2% of 440 is 8.8, so 9.
func TestTwoCreditNotesCancellingAWholeLineInHalvesCorrectExactlyWhatTheCustomerWithheld(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "440", &w.ppn)))
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-15", "1", withPPh23(invoiceAllocation(invoice, "1"), "9"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	one := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "220")
	two := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "220")

	// What stays of the line after the first, 220, is estimated at 4, so 5 of the 9 withheld is above it.
	if valueOf(one.PPh23Correction) != "5" || valueOf(two.PPh23Correction) != "4" {
		t.Errorf("corrections %s and %s, want 5 and 4: 9 in all, as the invoice's whole line estimates", valueOf(one.PPh23Correction), valueOf(two.PPh23Correction))
	}
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "0" {
		t.Errorf("certificates = %s, want the one of 9 corrected down to exactly 0", summaries(got))
	}
}

// Receipts of one date from two Cash Accounts are told apart by when each was posted: the one posted last is the
// newest, and the correction takes the PPh 23 off it first, whichever Cash Account it went to.
func TestACreditNoteTakesThePPh23OffTheReceiptPostedLastWhenTwoReceiptsShareADate(t *testing.T) {
	for _, order := range [][2]string{{"BCA", "MDR"}, {"MDR", "BCA"}} {
		t.Run(order[0]+" then "+order[1], func(t *testing.T) {
			w := newWorld(t)
			markWithholder(t, w, true)
			banks := map[string]cashAccount{
				"BCA": createCashAccount(t, w.served, bca("BCA", w.cash)),
				"MDR": createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1103", "Bank Mandiri"))),
			}
			invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
			numbers := map[string]string{}
			for _, code := range order {
				draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
					paymentBody(w.sinar, banks[code], "2026-03-15", "5450000", withPPh23(invoiceAllocation(invoice, "5450000"), "100000"))))
				posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
				numbers[code] = valueOf(posted.Number)
			}

			// Both withheld 100000 on 2026-03-15; the half that stays is estimated at 100000, so 100000 is corrected.
			posted := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")
			if valueOf(posted.PPh23Correction) != "100000" {
				t.Fatalf("correction = %s, want 100000", valueOf(posted.PPh23Correction))
			}
			amounts := map[string]string{}
			for _, c := range w.certificates(t, url.Values{}) {
				amounts[c.CustomerPayment.Number] = c.Amount
			}
			last, first := order[1], order[0]
			if amounts[numbers[last]] != "0" || amounts[numbers[first]] != "100000" {
				t.Errorf("certificates by receipt = %v, want %s (posted last) at 0 and %s at 100000", amounts, numbers[last], numbers[first])
			}
		})
	}
}

// The Customer does not withhold PPh 23, so there is nothing to correct however the cancelled services would have been taxed.
func TestACreditNoteOverAnInvoiceOfACustomerWhoDoesNotWithholdCorrectsNothingAndJournalsNoPPh23(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "5550000", invoiceAllocation(invoice, "5550000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	posted := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")

	if valueOf(posted.PPh23Correction) != "0" || valueOf(posted.InvoiceReduction) != "5550000" || valueOf(posted.CreditAmount) != "0" {
		t.Errorf("correction %s, reduction %s, credit %s, want 0, 5550000 and 0", valueOf(posted.PPh23Correction), valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount))
	}
	if want := "4101 DEBIT IDR@1 5000000=5000000 - " + w.jasa.Name + "; 2101 DEBIT IDR@1 550000=550000 - -; 1201 CREDIT IDR@1 5550000=5550000 - -; "; entryLineSummary(posted.Trail.JournalEntry.Lines) != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", entryLineSummary(posted.Trail.JournalEntry.Lines), want)
	}
	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Errorf("certificates = %s, want none: nothing was withheld", summaries(got))
	}
}

func TestACreditNoteOverAnInvoiceWhosePPh23WasNotWithheldCorrectsNothing(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "11100000", invoiceAllocation(invoice, "11100000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	posted := w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")
	if valueOf(posted.PPh23Correction) != "0" || valueOf(posted.CreditAmount) != "5550000" {
		t.Errorf("correction %s, credit %s, want 0 and 5550000: the Customer withheld nothing to correct", valueOf(posted.PPh23Correction), valueOf(posted.CreditAmount))
	}
	if want := "4101 DEBIT IDR@1 5000000=5000000 - " + w.jasa.Name + "; 2101 DEBIT IDR@1 550000=550000 - -; 1201 CREDIT IDR@1 5550000=5550000 - -; "; entryLineSummary(posted.Trail.JournalEntry.Lines) != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", entryLineSummary(posted.Trail.JournalEntry.Lines), want)
	}
}

// receiveCorrection records the corrected Bukti Potong of certificates as number dated date.
func (w world) receiveCorrection(t *testing.T, number, date string, certificates ...withholdingCertificate) response {
	t.Helper()
	ids := make([]string, 0, len(certificates))
	for _, c := range certificates {
		ids = append(ids, c.ID)
	}
	return call(t, http.MethodPost, w.srv.URL+withholdingCertificates+"/receive-correction",
		map[string]any{"certificate_ids": ids, "number": number, "received_date": date}, w.admin)
}

func TestTheCorrectedBuktiPotongOfSeveralCertificatesOfOneCustomerIsReceivedAtOnceAndTheOldNumberStaysAsHistory(t *testing.T) {
	w := newWorld(t)
	first, bank := w.paidWithPPh23(t, "")
	second := w.withheldInvoice(t, bank, "2026-03-11", "04002600000054321")
	w.mustOK(t, w.receiveCertificates(t, w.admin, "BP-OLD", "2026-03-20", w.certificates(t, url.Values{})...))
	// Half of each invoice is cancelled: both certificates lose 100000 and wait for the Customer's corrected Bukti Potong.
	w.postedPPh23CreditNote(t, first, "2026-03-21", "5000000")
	w.postedPPh23CreditNote(t, second, "2026-03-21", "5000000")
	waiting := w.certificates(t, url.Values{"status": {"CORRECTION_PENDING"}})
	if len(waiting) != 2 {
		t.Fatalf("certificates waiting = %s, want two", summaries(w.certificates(t, url.Values{})))
	}

	// Only certificates waiting for a correction can receive one, and an ordinary receipt cannot take them.
	certificatesAreRejected(t, w.receiveCertificates(t, w.admin, "BP-NEW", "2026-04-05", waiting[0]), "certificate_ids", "belum diterima")
	certificatesAreRejected(t, w.cancelReceipt(t, w.admin, waiting[0]), "certificate_ids", "sudah diterima")
	certificatesAreRejected(t, w.receiveCorrection(t, "  ", "2026-04-05", waiting...), "number", "wajib")

	received := decodeInto[struct {
		Items []withholdingCertificate `json:"items"`
	}](t, w.mustOK(t, w.receiveCorrection(t, " BP-NEW ", "2026-04-05", waiting...))).Items
	if len(received) != 2 {
		t.Fatalf("received = %+v, want both certificates", received)
	}
	for _, c := range received {
		if c.Status != "RECEIVED" || c.Amount != "100000" || valueOf(c.Number) != "BP-NEW" || valueOf(c.ReceivedDate) != "2026-04-05" ||
			len(c.PreviousNumbers) != 1 || c.PreviousNumbers[0].Number != "BP-OLD" || c.PreviousNumbers[0].ReceivedDate != "2026-03-20" {
			t.Errorf("certificate = %+v, want 100000 RECEIVED as BP-NEW dated 2026-04-05 with BP-OLD dated 2026-03-20 kept as history", c)
		}
	}
	// A search finds them by the Bukti Potong the correction replaced, which the row still shows.
	if got := w.certificates(t, url.Values{"search": {"bp-old"}}); len(got) != 2 {
		t.Errorf("search for the replaced Bukti Potong = %s, want both certificates", summaries(got))
	}
	certificatesAreRejected(t, w.receiveCorrection(t, "BP-X", "2026-04-06", waiting[0]), "certificate_ids", "Menunggu pembetulan")
}

func TestVoidingACreditNoteGivesBackWhatItTookOffTheCertificatesAndTheirStatus(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-001")
	one := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	two := w.postedPPh23CreditNote(t, invoice, "2026-03-22", "5000000")
	certificates := func() string { return summaries(w.certificates(t, url.Values{})) }
	payment := w.certificates(t, url.Values{})[0].CustomerPayment.Number
	prefix := payment + " " + valueOf(invoice.Number) + " "
	if got, want := certificates(), prefix+"0 CORRECTION_PENDING BP-001; "; got != want {
		t.Fatalf("certificates after both = %q, want %q", got, want)
	}

	// The certificate still waits for its correction as long as one Nota Kredit's share is off it.
	creditNotes.mustVoid(t, w.srv.URL, w.admin, two.ID, two.Version, "2026-03-25", "Salah")
	if got, want := certificates(), prefix+"100000 CORRECTION_PENDING BP-001; "; got != want {
		t.Errorf("certificates after voiding the second = %q, want %q", got, want)
	}
	creditNotes.mustVoid(t, w.srv.URL, w.admin, one.ID, one.Version, "2026-03-25", "Salah")
	if got, want := certificates(), prefix+"200000 RECEIVED BP-001; "; got != want {
		t.Errorf("certificates after voiding both = %q, want %q: back to RECEIVED with the old number", got, want)
	}
	// The PPh 23 a Customer may still withhold is what the invoice estimates again.
	if got := w.postedPPh23CreditNote(t, invoice, "2026-03-26", "10000000"); valueOf(got.PPh23Correction) != "200000" {
		t.Errorf("correction after the voids = %s, want 200000: the voided corrections count for nothing", valueOf(got.PPh23Correction))
	}
}

func TestACreditNoteCannotBeVoidedOnceTheCorrectedBuktiPotongIsRecorded(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-OLD")
	note := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	w.mustOK(t, w.receiveCorrection(t, "BP-NEW", "2026-04-05", w.certificates(t, url.Values{})[0]))

	code := "WITHHOLDING_CORRECTION_RECEIVED"
	res := creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, note.ID, note.Version, voidRefusal{
		date: "2026-04-10", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, "BP-NEW") {
		t.Errorf("message = %q, want it to name the corrected Bukti Potong BP-NEW", message)
	}
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "100000" || got[0].Status != "RECEIVED" || valueOf(got[0].Number) != "BP-NEW" {
		t.Errorf("certificates after the refusal = %s, want 100000 RECEIVED as BP-NEW untouched", summaries(got))
	}
}

// The corrected Bukti Potong answers only the Nota Kredit that had corrected the certificate when it was recorded:
// the older of two is refused its Void, naming it, while the newer, which the Customer has not answered yet, is voided.
func TestOnlyTheCreditNotesTheCorrectedBuktiPotongAnsweredAreRefusedTheirVoid(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-OLD")
	older := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	w.mustOK(t, w.receiveCorrection(t, "BP-NEW", "2026-04-05", w.certificates(t, url.Values{})[0]))
	newer := w.postedPPh23CreditNote(t, invoice, "2026-04-06", "5000000")
	if valueOf(newer.PPh23Correction) != "100000" {
		t.Fatalf("second correction = %s, want 100000", valueOf(newer.PPh23Correction))
	}

	code := "WITHHOLDING_CORRECTION_RECEIVED"
	res := creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, older.ID, older.Version, voidRefusal{
		date: "2026-04-10", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, "BP-NEW") {
		t.Errorf("message = %q, want it to name the corrected Bukti Potong BP-NEW", message)
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, newer.ID, newer.Version, "2026-04-10", "Salah")
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "100000" || valueOf(got[0].Number) != "BP-NEW" {
		t.Errorf("certificates after voiding the newer = %s, want 100000 as BP-NEW: what the older took off stays off", summaries(got))
	}
}

// Cancelling the receipt of the corrected Bukti Potong leaves nothing recorded for the Customer to have answered, so the
// Nota Kredit may be voided again: what it took off the certificate is given back, which stays Belum diterima.
func TestACreditNoteCanBeVoidedAgainOnceTheReceiptOfItsCorrectedBuktiPotongIsCancelled(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-OLD")
	note := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	w.mustOK(t, w.receiveCorrection(t, "BP-NEW", "2026-04-05", w.certificates(t, url.Values{})[0]))
	w.mustOK(t, w.cancelReceipt(t, w.admin, w.certificates(t, url.Values{})[0]))

	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-10", "Salah")

	got := w.certificates(t, url.Values{})
	if len(got) != 1 || got[0].Amount != "200000" || got[0].Status != "PENDING" || got[0].Number != nil {
		t.Errorf("certificates after the void = %s, want 200000 PENDING without a number", summaries(got))
	}
}

func TestACustomerPaymentWhoseBuktiPotongACreditNoteCorrectedCannotBeVoidedBeforeThatCreditNote(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "")
	certificate := w.certificates(t, url.Values{})[0]
	payment := decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, certificate.CustomerPayment.ID))
	note := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")

	// The certificate was never received, so only what the Nota Kredit took off it stands in the way.
	code := "WITHHOLDING_CERTIFICATE_CORRECTED"
	res := customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, voidRefusal{
		date: "2026-03-30", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, valueOf(note.Number)) {
		t.Errorf("message = %q, want it to name %s", message, valueOf(note.Number))
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-03-30", "Salah")
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "200000" || got[0].Status != "PENDING" {
		t.Fatalf("certificates after the void = %s, want 200000 PENDING again", summaries(got))
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-03-30", "Salah")
	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Errorf("certificates after both voids = %s, want none", summaries(got))
	}
}

func TestTheUnreceivedBuktiPotongReportAlsoHoldsTheCertificatesWaitingForACorrection(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-001")
	report := func() string {
		res := call(t, http.MethodGet, w.srv.URL+"/api/v1/reports/unreceived-withholding-certificates?as_of=2026-04-15", nil, w.admin)
		return decodeInto[struct {
			Totals agingRow `json:"totals"`
		}](t, w.mustOK(t, res)).Totals.String()
	}
	if got, want := report(), "0/0/0/0/0/0"; got != want {
		t.Fatalf("report with the Bukti Potong received = %s, want %s", got, want)
	}

	// 2026-03-15 to 2026-04-15 is 31 days: the 100000 left of the certificate is owed since the money came in.
	w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	if got, want := report(), "1/100000/0/100000/0/0"; got != want {
		t.Errorf("report with the certificate waiting for its correction = %s, want %s (count/total/0-30/31-60/61-90/over 90)", got, want)
	}
	rows := mustExport(t, w.srv.URL, w.admin, "unreceived-withholding-certificates/export?as_of=2026-04-15").table(t)
	if got, want := rows[len(rows)-1], "Total | 1 | 0.00 | 100,000.00 | 0.00 | 0.00 | 100,000.00"; got != want {
		t.Errorf("exported total with the certificate waiting for its correction = %q, want %q", got, want)
	}
}

// A certificate a Credit Note took down to nothing is worth no Bukti Potong, so the report does not ask the Customer for it.
func TestTheUnreceivedBuktiPotongReportLeavesOutACertificateACreditNoteTookDownToNothing(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "")
	w.postedPPh23CreditNote(t, invoice, "2026-03-21", "10000000")

	got := w.certificates(t, url.Values{})
	if len(got) != 1 || got[0].Amount != "0" || got[0].Status != "PENDING" {
		t.Fatalf("certificates = %s, want the one of 200000 corrected to 0, still PENDING", summaries(got))
	}
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/reports/unreceived-withholding-certificates?as_of=2026-04-15", nil, w.admin)
	report := decodeInto[struct {
		Totals agingRow `json:"totals"`
	}](t, w.mustOK(t, res)).Totals.String()
	if want := "0/0/0/0/0/0"; report != want {
		t.Errorf("report = %s, want %s: nothing is left to ask", report, want)
	}
}

func TestAnOpenInvoiceEstimatesPPh23OnWhatTheCustomerStillHasToWithholdAfterACreditNoteCorrectedItsWithholding(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	// The Customer withheld all 200000 its invoice estimates on the half it paid, 5350000.
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-15", "5350000", withPPh23(invoiceAllocation(invoice, "5350000"), "200000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)
	if got, want := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), valueOf(invoice.Number)+" 0; "; got != want {
		t.Fatalf("estimates before = %q, want %q", got, want)
	}

	// Half is cancelled: of the 200000 withheld, the 100000 above the PPh 23 of the half that stays is corrected, so the
	// Customer has withheld the 100000 that half is estimated at and has nothing more to withhold.
	w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")
	open := w.openInvoices(t, w.sinar, "2026-03-31")
	if len(open) != 1 || open[0].Outstanding != "100000" || open[0].EstimatedPPh23 != "0" {
		t.Errorf("open invoices = %+v, want one owing 100000 with an estimate of 0: what stays was withheld on", open)
	}
}

// A Customer that withheld less than what stays is estimated at has more to withhold: a Credit Note over a quarter
// corrects nothing, and the estimate left is the 150000 the services that stay are estimated at, less the 50000 withheld.
func TestAnOpenInvoiceKeepsWhatTheCustomerStillHasToWithholdWhenACreditNoteCorrectedNothing(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-15", "5500000", withPPh23(invoiceAllocation(invoice, "5500000"), "50000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)
	if got, want := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), valueOf(invoice.Number)+" 150000; "; got != want {
		t.Fatalf("estimates before = %q, want %q", got, want)
	}

	posted := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "2500000")

	// 7500000 stays, estimated at 150000, and the Customer withheld 50000 of it: nothing is corrected.
	if valueOf(posted.PPh23Correction) != "0" {
		t.Errorf("correction = %s, want 0", valueOf(posted.PPh23Correction))
	}
	open := w.openInvoices(t, w.sinar, "2026-03-31")
	if len(open) != 1 || open[0].Outstanding != "2775000" || open[0].EstimatedPPh23 != "100000" {
		t.Errorf("open invoices = %+v, want one owing 2775000 with an estimate of 100000 (150000 less the 50000 withheld)", open)
	}
}

func TestAgingAndTheBalanceSheetStillEqualTheLedgerWhenACreditNoteCorrectsPPh23(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "BP-001")
	note := w.postedPPh23CreditNote(t, invoice, "2026-03-21", "5000000")

	// 5450000 reached the receivable: the 100000 corrected is debited back, so the Kredit Pelanggan is not 5550000.
	if got, want := w.agingOn(t, "2026-03-31").Totals.Credit+" | "+w.agingOn(t, "2026-03-31").Totals.Balance, "5450000 | -5450000"; got != want {
		t.Errorf("aging on 2026-03-31 credit | balance = %s, want %s", got, want)
	}
	w.requireAgingEqualsLedger(t, "2026-03-20", "2026-03-31")

	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-10", "Salah")
	w.requireAgingEqualsLedger(t, "2026-03-31", "2026-04-10")
	mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-03-31").requireBalanced(t)
}

// The form prices the correction as the server does, from the PPh 23 the Customer withheld on the invoice that no
// Nota Kredit has corrected yet.
func TestTheFormOfACreditNoteOffersThePPh23TheCustomerWithheldAndNoCreditNoteHasCorrectedYet(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.paidWithPPh23(t, "")
	left := func() string {
		options := decodeInto[struct {
			Invoices []struct {
				ID                string `json:"id"`
				PPh23WithheldLeft string `json:"pph23_withheld_left"`
			} `json:"invoices"`
		}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
		if len(options.Invoices) != 1 || options.Invoices[0].ID != invoice.ID {
			t.Fatalf("form options = %+v, want the invoice alone", options)
		}
		return options.Invoices[0].PPh23WithheldLeft
	}
	if got := left(); got != "200000" {
		t.Errorf("withheld left = %s, want the 200000 the Customer withheld", got)
	}
	w.postedPPh23CreditNote(t, invoice, "2026-03-20", "5000000")
	if got := left(); got != "100000" {
		t.Errorf("withheld left after a correction of 100000 = %s, want 100000", got)
	}
}

// A receipt from before the estimate was rounded to whole rupiah (ADR 0022) withheld its cents, here 200000.40 where
// the estimate now says 200000. Cancelling a reimbursement, which bears no PPh 23, must not correct those 40 sen.
func TestACreditNoteCorrectsNoPPh23ThatIsOnlyTheCentsWithheldBeforeRounding(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10",
		invoiceLine(w.jasa, "1", "10000020", &w.ppn), invoiceLine(w.jasa, "1", "250000", nil)))
	w.postedPayment(t, bank, invoice, "2026-03-15", "1000000", "200000.40")

	note := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(2, "250000"))

	if note.PPh23Correction != nil && *note.PPh23Correction != "0" {
		t.Errorf("correction = %s, want none", *note.PPh23Correction)
	}
	if got := w.certificates(t, url.Values{}); len(got) != 1 || got[0].Amount != "200000.4" {
		t.Errorf("certificates = %s, want the one of 200000.4 left as withheld", summaries(got))
	}
}

// overWithheldInvoice posts an invoice of one 10000000 service with PPN (total 11100000, Faktur Pajak recorded)
// whose Customer, a withholder, pays cash of it on 2026-03-15 with pph23 withheld, more than the 200000 the
// invoice estimates.
func (w world) overWithheldInvoice(t *testing.T, cash, pph23 string) submittedInvoice {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	w.postedPayment(t, bank, invoice, "2026-03-15", cash, pph23)
	return invoice
}

// creditNoteDraftOf saves a Nota Kredit cancelling amount of line 1 of invoice, with the buyer's note it needs.
func (w world) creditNoteDraftOf(t *testing.T, invoice submittedInvoice, amount string) creditNote {
	t.Helper()
	return decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, amount)), "NP-1")))
}

// wantCorrectionRefused expects res to be the refusal of a Nota Kredit smaller than its Koreksi PPh 23, saying message.
func wantCorrectionRefused(t *testing.T, res response, message string) {
	t.Helper()
	if res.status != http.StatusUnprocessableEntity {
		t.Fatalf("status %d body %s, want 422", res.status, res.body)
	}
	if got := res.fieldMessage(t, "lines"); got != message {
		t.Errorf("message = %q, want %q", got, message)
	}
}

func overTotal(correction, total string) string {
	return "Koreksi PPh 23 " + correction + " lebih besar dari Total " + total +
		". PPh 23 yang dicatat di penerimaan melebihi perkiraan; periksa penerimaan faktur ini dulu"
}

// Refused at Ajukan, where the database would refuse the split at Posting.
func TestACreditNoteSmallerThanItsPPh23CorrectionIsRefusedAtSubmit(t *testing.T) {
	for name, c := range map[string]struct{ cash, pph23, cancelled, correction, total string }{
		"PPh 23 withheld of the value with PPN":                 {"10878000", "222000", "10000", "22.200,00", "11.100,00"},
		"an invoice still partly unpaid":                        {"5000000", "222000", "10000", "22.200,00", "11.100,00"},
		"a PPh 23 recorded wrong":                               {"10600000", "500000", "100000", "302.000,00", "111.000,00"},
		"a correction one rupiah above the Total of the credit": {"10790999", "309001", "100000", "111.001,00", "111.000,00"},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			draft := w.creditNoteDraftOf(t, w.overWithheldInvoice(t, c.cash, c.pph23), c.cancelled)
			want := overTotal(c.correction, c.total)
			wantCorrectionRefused(t, creditNotes.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version), want)
		})
	}
}

func TestACreditNoteNotSmallerThanItsPPh23CorrectionIsPosted(t *testing.T) {
	for name, c := range map[string]struct{ cash, pph23, correction string }{
		"above the correction":    {"10878000", "222000", "24000"},
		"equal to the correction": {"10791000", "309000", "111000"},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			draft := w.creditNoteDraftOf(t, w.overWithheldInvoice(t, c.cash, c.pph23), "100000")

			posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

			if posted.Total != "111000" || valueOf(posted.PPh23Correction) != c.correction || valueOf(posted.InvoiceReduction) != "0" {
				t.Errorf("total %s, correction %s, reduction %s; want 111000, %s and 0",
					posted.Total, valueOf(posted.PPh23Correction), valueOf(posted.InvoiceReduction), c.correction)
			}
		})
	}
}

// The PPN a Pungut PPN Customer pays to the state never reaches the receivable, so it does not count against the
// correction: the Total of 23310 is above the correction of 22420, the Nilai ke piutang of 21000 is not.
func TestACreditNoteOverAVATCollectorsInvoiceIsMeasuredWithoutThePPNAgainstItsPPh23Correction(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.collectorsInvoice(t, "10000000")
	w.postedPayment(t, bank, invoice, "2026-03-15", "9778000", "222000")
	draft := w.draftCollectedNote(t, invoice, "2026-03-20", "21000")

	wantCorrectionRefused(t, creditNotes.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version),
		"Koreksi PPh 23 22.420,00 lebih besar dari nilai ke piutang 21.000,00. PPh 23 yang dicatat di penerimaan melebihi perkiraan; periksa penerimaan faktur ini dulu")
}

// A payment posted while the Nota Kredit waits can withhold too much, so the journal preview and Posting look again.
func TestACreditNoteIsRefusedAtPostingWhenAReceiptWithheldTooMuchAfterItWasSubmitted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	draft := w.creditNoteDraftOf(t, invoice, "10000")
	submitted := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	w.postedPayment(t, bank, invoice, "2026-03-15", "10878000", "222000")
	want := overTotal("22.200,00", "11.100,00")

	wantCorrectionRefused(t, creditNotes.preview(t, w.srv.URL, w.admin, submitted.ID), want)
	wantCorrectionRefused(t, creditNotes.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version), want)
}

// A Nota Kredit without its lines or amounts is told that, not of a correction worked from nothing.
func TestAnIncompleteCreditNoteIsNotToldOfItsPPh23Correction(t *testing.T) {
	w := newWorld(t)
	invoice := w.overWithheldInvoice(t, "10878000", "222000")
	for name, c := range map[string]struct {
		lines []map[string]any
		field string
		want  string
	}{
		"no lines":        {nil, "lines", "Nota Kredit membutuhkan minimal satu baris"},
		"no amount typed": {[]map[string]any{{"invoice_line_no": 1}}, "lines", ""},
	} {
		draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
			creditNoteBody(invoice, "2026-03-20", "Batal", c.lines...)))
		res := creditNotes.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
		if got := res.fieldMessage(t, c.field); got != c.want {
			t.Errorf("%s: %s = %q, want %q (body %s)", name, c.field, got, c.want, res.body)
		}
	}
}
