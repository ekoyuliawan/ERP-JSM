package httpserver_test

import (
	"net/url"
	"slices"
	"strings"
	"testing"
)

// drawnOverACorrection is twoServices paid by two receipts that each withheld 100000 (older, then newer) and one that
// withheld nothing, then a Nota Kredit over the first service whose 100000 came off the newer's Bukti Potong, leaving a
// Kredit Pelanggan of 5450000. The receipt without PPh 23 is voided, so 2550000 is owed again for drawing on that credit.
type drawnOverACorrection struct {
	world
	invoice      submittedInvoice
	bank         cashAccount
	older, newer customerPayment
	note         creditNote
}

// newDrawnOverACorrection runs beforeNote, when given, between the receipts and the Nota Kredit.
func newDrawnOverACorrection(t *testing.T, beforeNote func(w world, newer customerPayment)) drawnOverACorrection {
	t.Helper()
	w := newWorld(t)
	d := drawnOverACorrection{world: w}
	d.invoice, d.bank = w.twoServices(t)
	d.older = w.postedPayment(t, d.bank, d.invoice, "2026-03-15", "5450000", "100000")
	d.newer = w.postedPayment(t, d.bank, d.invoice, "2026-03-16", "2900000", "100000")
	unwithheld := w.postedPayment(t, d.bank, d.invoice, "2026-03-17", "2550000", "0")
	if beforeNote != nil {
		beforeNote(w, d.newer)
	}
	d.note = w.postedNotedCreditNote(t, d.invoice, "2026-03-20", cancelLine(1, "5000000"))
	if valueOf(d.note.PPh23Correction) != "100000" || valueOf(d.note.CreditAmount) != "5450000" {
		t.Fatalf("correction %s, credit %s; want 100000 and 5450000", valueOf(d.note.PPh23Correction), valueOf(d.note.CreditAmount))
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, unwithheld.ID, unwithheld.Version, "2026-03-25", "Salah")
	return d
}

// postDrawingReceipt settles what is left of the invoice with the Nota Kredit's credit and 100000 of PPh 23.
func (d drawnOverACorrection) postDrawingReceipt(t *testing.T) customerPayment {
	t.Helper()
	return d.postedReceipt(t, d.bank, "2026-03-31", "0", withPPh23(withCredit(invoiceAllocation(d.invoice, "0"), "2450000"), "100000"))
}

// closingBalances is what every account of the 2026 trial balance closes at, those at zero left out.
func (w world) closingBalances(t *testing.T) string {
	t.Helper()
	var balances []string
	for _, r := range mustTrialBalance(t, w.srv.URL, w.admin, "date_from=2026-01-01&date_to=2026-12-31").Rows {
		if r.ClosingDebit != "0" || r.ClosingCredit != "0" {
			balances = append(balances, r.Account.Code+" "+r.ClosingDebit+"/"+r.ClosingCredit)
		}
	}
	return strings.Join(balances, ", ")
}

// The receipt that drew the Nota Kredit's Kredit Pelanggan is voided first, as any consumer of a Customer Credit is,
// though without it and the older receipt the Nota Kredit's Koreksi PPh 23 is too large: it may be voided next.
func TestAPaymentThatDrewTheCreditOfTheOnlyCorrectingCreditNoteIsVoidedBeforeIt(t *testing.T) {
	for name, c := range map[string]struct {
		onAnotherInvoice bool
		books            string
		outstanding      string
	}{
		"credit drawn for the invoice it corrected": {false, "1101 2900000/0, 1201 8100000/0, 1301 100000/0, 2101 0/1100000, 4101 0/10000000", "8100000"},
		"credit drawn for another invoice":          {true, "1101 2900000/0, 1201 10550000/0, 1301 100000/0, 2101 0/1100000, 4101 0/12450000", "8100000"},
	} {
		t.Run(name, func(t *testing.T) {
			d := newDrawnOverACorrection(t, nil)
			var drawing customerPayment
			if c.onAnotherInvoice {
				other := d.postedPlainInvoice(t, "2026-03-22", "2450000")
				drawing = d.postedReceipt(t, d.bank, "2026-03-31", "2450000",
					withPPh23(invoiceAllocation(d.invoice, "2450000"), "100000"), withCredit(invoiceAllocation(other, "0"), "2450000"))
			} else {
				drawing = d.postDrawingReceipt(t)
			}
			customerPayments.mustVoid(t, d.srv.URL, d.admin, d.older.ID, d.older.Version, "2026-04-01", "Salah")

			// Its consumer goes first: the Nota Kredit cannot, nor can the receipt whose Bukti Potong it reduced.
			creditNotes.mustRefuseVoid(t, d.srv.URL, d.admin, d.note.ID, d.note.Version, voidRefusal{
				date: "2026-04-10", reason: "Salah", code: "CUSTOMER_CREDIT_USED", fields: []string{"customer_credit CUSTOMER_CREDIT_USED"},
			})
			customerPayments.mustRefuseVoid(t, d.srv.URL, d.admin, d.newer.ID, d.newer.Version, voidRefusal{
				date: "2026-04-10", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
			})

			customerPayments.mustVoid(t, d.srv.URL, d.admin, drawing.ID, drawing.Version, "2026-04-10", "Salah")
			creditNotes.mustVoid(t, d.srv.URL, d.admin, d.note.ID, d.note.Version, "2026-04-10", "Salah")

			got := d.certificates(t, url.Values{})
			if len(got) != 1 || got[0].CustomerPayment.ID != d.newer.ID || got[0].Amount != "100000" || got[0].Status != "PENDING" {
				t.Errorf("certificates = %s, want only the newer receipt's 100000 PENDING", summaries(got))
			}
			if settled := d.invoiceSettlement(t, d.invoice); settled.Outstanding != c.outstanding {
				t.Errorf("outstanding = %s, want %s", settled.Outstanding, c.outstanding)
			}
			if books := d.closingBalances(t); books != c.books {
				t.Errorf("closing balances =\n%s\nwant\n%s", books, c.books)
			}
		})
	}
}

// Every receipt that drew the credit goes before the Nota Kredit, the second as much as the first.
func TestEveryPaymentThatDrewTheCreditOfTheOnlyCorrectingCreditNoteIsVoidedBeforeIt(t *testing.T) {
	d := newDrawnOverACorrection(t, nil)
	first := d.postedReceipt(t, d.bank, "2026-03-31", "0", withPPh23(withCredit(invoiceAllocation(d.invoice, "0"), "1200000"), "50000"))
	second := d.postedReceipt(t, d.bank, "2026-03-31", "0", withPPh23(withCredit(invoiceAllocation(d.invoice, "0"), "1250000"), "50000"))
	customerPayments.mustVoid(t, d.srv.URL, d.admin, d.older.ID, d.older.Version, "2026-04-01", "Salah")

	customerPayments.mustVoid(t, d.srv.URL, d.admin, first.ID, first.Version, "2026-04-10", "Salah")
	customerPayments.mustVoid(t, d.srv.URL, d.admin, second.ID, second.Version, "2026-04-10", "Salah")
	creditNotes.mustVoid(t, d.srv.URL, d.admin, d.note.ID, d.note.Version, "2026-04-10", "Salah")

	got := d.certificates(t, url.Values{})
	if len(got) != 1 || got[0].CustomerPayment.ID != d.newer.ID || got[0].Amount != "100000" {
		t.Errorf("certificates = %s, want only the newer receipt's 100000", summaries(got))
	}
}

// With two Nota Kredit correcting PPh 23 on the invoice, voiding the drawer could leave the two refusing each other, so
// the receipt that drew one's credit is refused as any other.
func TestAPaymentThatDrewCreditIsRefusedItsVoidWhileTwoCreditNotesCorrectedTheInvoice(t *testing.T) {
	w := newWorld(t)
	invoice, bank := w.twoServices(t)
	older := w.postedPayment(t, bank, invoice, "2026-03-15", "5450000", "100000")
	w.postedPayment(t, bank, invoice, "2026-03-16", "2800000", "200000")
	unwithheld := w.postedPayment(t, bank, invoice, "2026-03-17", "2550000", "0")
	// Halves of the first service, each correcting from the newer receipt's Bukti Potong.
	first := w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "2500000"))
	second := w.postedNotedCreditNote(t, invoice, "2026-03-21", cancelLine(1, "2500000"))
	if valueOf(first.PPh23Correction) != "150000" || valueOf(second.PPh23Correction) != "50000" {
		t.Fatalf("corrections %s and %s, want 150000 and 50000", valueOf(first.PPh23Correction), valueOf(second.PPh23Correction))
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, unwithheld.ID, unwithheld.Version, "2026-03-25", "Salah")
	drawing := w.postedReceipt(t, bank, "2026-03-31", "0", withPPh23(withCredit(invoiceAllocation(invoice, "0"), "2450000"), "100000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, older.ID, older.Version, "2026-04-01", "Salah")

	customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, drawing.ID, drawing.Version, voidRefusal{
		date: "2026-04-10", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
	})
}

// A Nota Kredit whose corrected Bukti Potong is recorded cannot be voided, so letting its consumer go would leave
// nothing to set the PPh 23 right.
func TestAPaymentThatDrewCreditIsRefusedItsVoidOnceTheCorrectedBuktiPotongIsRecorded(t *testing.T) {
	certificateOf := func(w world, payment customerPayment) withholdingCertificate {
		certificates := w.certificates(t, url.Values{})
		at := slices.IndexFunc(certificates, func(c withholdingCertificate) bool { return c.CustomerPayment.ID == payment.ID })
		return certificates[at]
	}
	d := newDrawnOverACorrection(t, func(w world, newer customerPayment) {
		w.mustOK(t, w.receiveCertificates(t, w.admin, "BP-001", "2026-03-18", certificateOf(w, newer)))
	})
	d.mustOK(t, d.receiveCorrection(t, "BP-002", "2026-03-22", certificateOf(d.world, d.newer)))
	drawing := d.postDrawingReceipt(t)
	customerPayments.mustVoid(t, d.srv.URL, d.admin, d.older.ID, d.older.Version, "2026-04-01", "Salah")

	customerPayments.mustRefuseVoid(t, d.srv.URL, d.admin, drawing.ID, drawing.Version, voidRefusal{
		date: "2026-04-10", reason: "Salah", code: correctedCode, fields: []string{"withholding_certificates " + correctedCode},
	})
}

// Each invoice of a receipt is judged on its own: the Nota Kredit whose credit it drew no longer stands in its way,
// one over another invoice it settled still does.
func TestAPaymentThatDrewCreditIsStillRefusedItsVoidByAnotherInvoicesCreditNote(t *testing.T) {
	d := newDrawnOverACorrection(t, nil)
	service := invoiceLine(d.jasa, "1", "5000000", &d.ppn)
	other := d.postedInvoice(t, "2026-03-22", service, service)
	mustRecordTaxInvoice(t, d.srv.URL, d.admin, other.ID, otherTaxInvoiceNumber, "2026-03-22")
	both := d.postedReceipt(t, d.bank, "2026-03-31", "5450000",
		withPPh23(withCredit(invoiceAllocation(d.invoice, "0"), "2450000"), "100000"), withPPh23(invoiceAllocation(other, "5450000"), "100000"))
	d.postedPayment(t, d.bank, other, "2026-04-02", "5450000", "100000")
	otherNote := d.postedNotedCreditNote(t, other, "2026-04-03", cancelLine(1, "5000000"))
	customerPayments.mustVoid(t, d.srv.URL, d.admin, d.older.ID, d.older.Version, "2026-04-05", "Salah")

	res := customerPayments.void(t, d.srv.URL, d.admin, both.ID, both.Version, "2026-04-10", "Salah")

	message := res.postingMessage(t, "withholding_certificates")
	if !strings.Contains(message, valueOf(otherNote.Number)) || strings.Contains(message, valueOf(d.note.Number)) {
		t.Errorf("message = %q, want it to name %s and not %s", message, valueOf(otherNote.Number), valueOf(d.note.Number))
	}
	creditNotes.mustVoid(t, d.srv.URL, d.admin, otherNote.ID, otherNote.Version, "2026-04-10", "Salah")
	customerPayments.mustVoid(t, d.srv.URL, d.admin, both.ID, both.Version, "2026-04-10", "Salah")
}
