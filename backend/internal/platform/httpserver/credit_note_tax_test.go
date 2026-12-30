package httpserver_test

import (
	"slices"
	"strings"
	"testing"
)

// withBuyerNote makes body carry the buyer's cancellation note number, dated as the Nota Kredit itself,
// which is what Coretax needs of a Nota Kredit over an invoice with PPN.
func withBuyerNote(body map[string]any, number string) map[string]any {
	body["buyer_note_number"] = number
	body["buyer_note_date"] = body["document_date"]
	return body
}

// withTaxInvoice records the Faktur Pajak of invoice, which a Nota Kredit over an invoice with PPN needs.
func (w world) withTaxInvoice(t *testing.T, invoice submittedInvoice) submittedInvoice {
	t.Helper()
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, taxInvoiceNumber, "2026-03-12")
	return invoice
}

// withCollectedTaxInvoice is withTaxInvoice of an invoice whose PPN a BUMN or other collector pays.
func (w world) withCollectedTaxInvoice(t *testing.T, invoice submittedInvoice) submittedInvoice {
	t.Helper()
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, "03"+taxInvoiceNumber[2:], "2026-03-12")
	return invoice
}

const taxIncomplete = "CREDIT_NOTE_TAX_INCOMPLETE"

func TestACreditNoteOverAnInvoiceWithPPNIsSubmittedWithoutItsTaxNotesButOnlyPostedOnceTheyAreComplete(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn))
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "4000000"))))
	// Submit is not held back: the buyer's note may come later.
	submitted := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	problem := creditNotes.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version).postingProblem(t)
	if want := []string{"sales_invoice_id " + taxIncomplete, "buyer_note_number " + taxIncomplete}; problem.code != taxIncomplete || !slices.Equal(problem.fields, want) {
		t.Fatalf("post refusal = %s %v, want %s on %v: no Faktur Pajak and no buyer's note", problem.code, problem.fields, taxIncomplete, want)
	}
	if after := decodeInto[creditNote](t, creditNotes.mustGet(t, w.srv.URL, w.admin, draft.ID)); after.Status != "SUBMITTED" || after.Number != nil {
		t.Errorf("after the refused post: %s %v, want it SUBMITTED without a number", after.Status, after.Number)
	}

	w.withTaxInvoice(t, invoice)
	problem = creditNotes.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version).postingProblem(t)
	if want := []string{"buyer_note_number " + taxIncomplete}; problem.code != taxIncomplete || !slices.Equal(problem.fields, want) {
		t.Fatalf("post refusal with the Faktur Pajak recorded = %s %v, want %s on %v", problem.code, problem.fields, taxIncomplete, want)
	}

	// The buyer's note is dated a day after the Nota Kredit: the two dates must be the same.
	back := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))
	body := creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "4000000"))
	body["buyer_note_number"], body["buyer_note_date"] = "NP-0042", "2026-03-21"
	updated := decodeInto[creditNote](t, creditNotes.must(t, 200, "update", creditNotes.update(t, w.srv.URL, w.admin, back.ID, back.Version, body)))
	again := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", updated.ID, updated.Version))
	problem = creditNotes.transition(t, w.srv.URL, w.admin, "post", again.ID, again.Version).postingProblem(t)
	if want := []string{"document_date " + taxIncomplete}; problem.code != taxIncomplete || !slices.Equal(problem.fields, want) {
		t.Fatalf("post refusal with other dates = %s %v, want %s on %v", problem.code, problem.fields, taxIncomplete, want)
	}

	back = decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", again.ID, again.Version))
	body["document_date"] = "2026-03-21"
	fixed := decodeInto[creditNote](t, creditNotes.must(t, 200, "update", creditNotes.update(t, w.srv.URL, w.admin, back.ID, back.Version, body)))
	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, fixed.ID, fixed.Version))
	if posted.Status != "POSTED" || posted.BuyerNoteNumber != "NP-0042" {
		t.Errorf("posted = %s %q, want POSTED once the Faktur Pajak, the buyer's note and the date are complete", posted.Status, posted.BuyerNoteNumber)
	}
}

func TestACreditNoteOverAnInvoiceWithoutPPNIsPostedWithoutFakturPajakOrBuyersNote(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "4000000"))))
	if posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)); posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED: an invoice without PPN has no Faktur Pajak to cancel", posted.Status)
	}
}

func TestAnInvoicesEstimatedPPh23AndTheOneACustomerPaymentOffersLeaveOutWhatPostedCreditNotesCancelledAndTheirVoidRestoresIt(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	// 2% of 12.000.000 is 240.000.
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "12000000", &w.ppn)))
	want := func(label, estimate string) {
		t.Helper()
		shown := estimateOf(t, decodeInto[salesInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, invoice.ID)))
		if got, wanted := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), valueOf(invoice.Number)+" "+estimate+"; "; got != wanted || shown != estimate {
			t.Errorf("%s: the Customer Payment offers %q and the invoice shows %s, want both %s", label, got, shown, estimate)
		}
	}
	want("before any credit note", "240000")

	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Batal separuh", cancelLine(1, "6000000")), "NP-1")))
	want("with the credit note still a draft", "240000")
	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	want("after posting a credit note of half the line", "120000")

	creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-25", "Salah")
	want("after the void", "240000")
}

// Parts priced apart do not add up to what the whole line booked, so the half that cancels the last of a line
// takes what the first one left. Rp100 carries DPP 92 and PPN 11, but each half DPP 46 and PPN 6: a rupiah more
// PPN. Rp90 carries DPP 83 and PPN 10, but each half DPP 41: a rupiah less DPP.
func TestTheCreditNoteThatCancelsTheLastOfALineTakesTheDPPAndPPNStillOnIt(t *testing.T) {
	for _, tt := range []struct {
		name, line, total, half string
		posted                  [2]string
	}{
		{"parts round up", "100", "111", "50", [2]string{"46 6 56", "46 5 55"}},
		{"parts round down", "90", "100", "45", [2]string{"41 5 50", "42 5 50"}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t)
			invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", tt.line, &w.ppn)))
			if invoice.Total != tt.total {
				t.Fatalf("invoice total = %s, want %s", invoice.Total, tt.total)
			}
			half := func(noteNumber string) creditNote {
				return decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
					withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, tt.half)), noteNumber)))
			}
			// Both are saved before either is posted, so neither knows yet which one is last.
			drafts := []creditNote{half("NP-1"), half("NP-2")}

			for i, draft := range drafts {
				posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
				line := posted.Lines[0]
				if got := line.DPPAmount + " " + line.PPNAmount + " " + posted.Total; got != tt.posted[i] {
					t.Errorf("%s: DPP PPN Total = %s, want %s", posted.DraftCode, got, tt.posted[i])
				}
				if posted.TotalDPP != line.DPPAmount || posted.TotalPPN != line.PPNAmount {
					t.Errorf("%s: totals DPP %s PPN %s, want those of its line", posted.DraftCode, posted.TotalDPP, posted.TotalPPN)
				}
				if want := "2101 DEBIT IDR@1 " + line.PPNAmount + "=" + line.PPNAmount + " - -; "; !strings.Contains(entryLineSummary(posted.Trail.JournalEntry.Lines), want) {
					t.Errorf("%s: entry lines = %s, want %q among them", posted.DraftCode, entryLineSummary(posted.Trail.JournalEntry.Lines), want)
				}
			}
			if got := w.invoiceSettlement(t, invoice).Outstanding; got != "0" {
				t.Errorf("outstanding = %s, want 0: two Nota Kredit cancelled all of it", got)
			}
		})
	}
}

func TestADraftSavedAfterAPartWasCancelledShowsTheDPPAndPPNStillOnTheLine(t *testing.T) {
	w := newWorld(t)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "100", &w.ppn)))
	w.postedNotedCreditNote(t, invoice, "2026-03-20", cancelLine(1, "50"))

	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(invoice, "2026-03-21", "Batal", cancelLine(1, "50")), "NP-2")))

	if draft.TotalDPP != "46" || draft.TotalPPN != "5" || draft.Total != "55" {
		t.Errorf("DPP PPN Total = %s %s %s, want 46 5 55", draft.TotalDPP, draft.TotalPPN, draft.Total)
	}
	lines := w.cancellableLines(t, invoice)
	if got := lines[0].DPPLeft + " " + lines[0].PPNLeft; got != "46 5" {
		t.Errorf("DPP and PPN left of the invoice line = %s, want 46 5", got)
	}
}
