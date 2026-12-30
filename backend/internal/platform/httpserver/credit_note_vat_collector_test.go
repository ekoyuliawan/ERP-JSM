// Nota Kredit over the Faktur Penjualan of a VAT Collector (spec #547, #550): it reverses the PPN on
// both sides of PPN Keluaran, and only the value of the services reaches the receivable.
package httpserver_test

import (
	"testing"
)

// collectedCreditNote is a Nota Kredit with what it says of the PPN its Customer collects.
type collectedCreditNote struct {
	creditNote
	PPNCollectedByCustomer bool   `json:"ppn_collected_by_customer"`
	PPNCollected           string `json:"ppn_collected"`
	NetTotal               string `json:"net_total"`
	VATCollector           string `json:"vat_collector"`
}

// draftCollectedNote saves a Nota Kredit of invoice on date cancelling amounts, with the buyer's note.
func (w world) draftCollectedNote(t *testing.T, invoice submittedInvoice, date, amount string) collectedCreditNote {
	t.Helper()
	body := withBuyerNote(creditNoteBody(invoice, date, "Batal", cancelLine(1, amount)), "NP-"+date+"-"+amount)
	return decodeInto[collectedCreditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) postedCollectedNote(t *testing.T, invoice submittedInvoice, date, amount string) collectedCreditNote {
	t.Helper()
	draft := w.draftCollectedNote(t, invoice, date, amount)
	return decodeInto[collectedCreditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// collectorsInvoice posts, with its Faktur Pajak, the invoice of one service of price whose PPN the
// Customer collects.
func (w world) collectorsInvoice(t *testing.T, price string) submittedInvoice {
	t.Helper()
	markCollector(t, w, "OTHER")
	return w.withCollectedTaxInvoice(t, w.postedCollected(t, w.collectedBody("2026-03-10", price, true)).submittedInvoice)
}

func (w world) outstandingOf(t *testing.T, invoice submittedInvoice) string {
	t.Helper()
	got := w.getCollected(t, invoice.ID).Settlement
	if got == nil {
		t.Fatal("no settlement")
	}
	return got.Outstanding
}

func (w world) totalAfterCreditNotesOf(t *testing.T, invoice submittedInvoice) string {
	t.Helper()
	read := decodeInto[struct {
		TotalAfterCreditNotes *string `json:"total_after_credit_notes"`
	}](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, invoice.ID))
	return valueOf(read.TotalAfterCreditNotes)
}

func TestACreditNoteOverAVATCollectorsInvoiceTakesOffOnlyTheValueOfTheServices(t *testing.T) {
	w := newWorld(t)
	invoice := w.collectorsInvoice(t, "100000000")

	draft := w.draftCollectedNote(t, invoice, "2026-03-20", "40000000")
	// The print names the Faktur Pajak code from the collector frozen on the invoice.
	if draft.VATCollector != "OTHER" {
		t.Errorf("vat_collector = %q, want OTHER", draft.VATCollector)
	}
	if !draft.PPNCollectedByCustomer || draft.Total != "44400000" || draft.PPNCollected != "4400000" || draft.NetTotal != "40000000" {
		t.Fatalf("draft collected %v total %s PPN %s net %s, want true 44400000 4400000 40000000",
			draft.PPNCollectedByCustomer, draft.Total, draft.PPNCollected, draft.NetTotal)
	}
	posted := decodeInto[collectedCreditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if valueOf(posted.InvoiceReduction) != "40000000" || valueOf(posted.CreditAmount) != "0" || valueOf(posted.PPh23Correction) != "0" {
		t.Errorf("reduction %s credit %s correction %s, want 40000000 0 0",
			valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount), valueOf(posted.PPh23Correction))
	}
	requireEntry(t, posted.Trail.JournalEntry.Lines, []string{
		"4101 DEBIT IDR@1 40000000=40000000 - " + w.jasa.Name,
		"2101 DEBIT IDR@1 4400000=4400000 - -",
		"1201 CREDIT IDR@1 40000000=40000000 - -",
		"2101 CREDIT IDR@1 4400000=4400000 - -",
	})
	if got := w.outstandingOf(t, invoice); got != "60000000" {
		t.Errorf("outstanding = %s, want 60000000", got)
	}
	if got := w.totalAfterCreditNotesOf(t, invoice); got != "60000000" {
		t.Errorf("total after credit notes = %s, want 60000000", got)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran = %s, want 0", got)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")

	creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-31", "Salah input")
	if got := w.outstandingOf(t, invoice); got != "100000000" {
		t.Errorf("outstanding after Void = %s, want 100000000", got)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran after Void = %s, want 0", got)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")
}

func TestACreditNoteOverAPaidVATCollectorsInvoiceMakesACreditWithoutThePPNAndItIsRefunded(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.collectorsInvoice(t, "100000000")
	w.postedPayment(t, bank, invoice, "2026-03-15", "98000000", "2000000")

	posted := w.postedCollectedNote(t, invoice, "2026-03-20", "40000000")

	if valueOf(posted.PPh23Correction) != "800000" || valueOf(posted.InvoiceReduction) != "0" || valueOf(posted.CreditAmount) != "39200000" {
		t.Fatalf("correction %s reduction %s credit %s, want 800000 0 39200000",
			valueOf(posted.PPh23Correction), valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount))
	}
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 39200000: "+valueOf(posted.Number)+" 39200000/0/39200000; "; got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")

	w.postedRefund(t, bank, "2026-03-31", "39200000")
	if got := w.customerCredit(t, w.sinar); got.Available != "0" {
		t.Errorf("credit after the refund = %s, want 0", got.summary())
	}
	if balance := w.arTradeBalance(t, "2026-03-31"); !balance.IsZero() {
		t.Errorf("AR_TRADE = %s, want 0", balance)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran = %s, want 0", got)
	}
}

func TestCancellingTheWholeVATCollectorsInvoiceThatDeductedADepositLeavesTheDepositAsCredit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	deposit := w.receivedDeposit(t, bank, "2026-03-01", "30000000", true)
	invoice := w.withCollectedTaxInvoice(t, w.postedCollected(t,
		w.deductingCollected("2026-03-10", "100000000", true, fromDeposit(deposit.customerDeposit, "30000000"))).submittedInvoice)

	posted := w.postedCollectedNote(t, invoice, "2026-03-20", "100000000")

	if posted.NetTotal != "100000000" || valueOf(posted.InvoiceReduction) != "70000000" || valueOf(posted.CreditAmount) != "30000000" {
		t.Errorf("net %s reduction %s credit %s, want 100000000 70000000 30000000",
			posted.NetTotal, valueOf(posted.InvoiceReduction), valueOf(posted.CreditAmount))
	}
	if got := w.outstandingOf(t, invoice); got != "0" {
		t.Errorf("outstanding = %s, want 0", got)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran = %s, want 0", got)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")
}

func TestTwoPartialCreditNotesOverAVATCollectorsInvoiceLeaveNoRoundingBehind(t *testing.T) {
	w := newWorld(t)
	// PPN of 10000001 rounds to 1100000, and of the first 3333333 to 366667: the second takes the rest.
	invoice := w.collectorsInvoice(t, "10000001")

	first := w.postedCollectedNote(t, invoice, "2026-03-20", "3333333")
	second := w.postedCollectedNote(t, invoice, "2026-03-21", "6666668")

	if first.NetTotal != "3333333" || second.NetTotal != "6666668" || first.PPNCollected != "366667" || second.PPNCollected != "733333" {
		t.Errorf("net %s and %s, PPN %s and %s; want 3333333 and 6666668, 366667 and 733333",
			first.NetTotal, second.NetTotal, first.PPNCollected, second.PPNCollected)
	}
	if got := w.outstandingOf(t, invoice); got != "0" {
		t.Errorf("outstanding = %s, want 0", got)
	}
	if balance := w.arTradeBalance(t, "2026-03-31"); !balance.IsZero() {
		t.Errorf("AR_TRADE = %s, want 0", balance)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran = %s, want 0", got)
	}
}

func TestACreditNoteFollowsTheInvoiceItNamesAndTheFormIsToldOfIt(t *testing.T) {
	w := newWorld(t)
	ordinary := w.postedInvoice(t, "2026-03-09", invoiceLine(w.jasa, "1", "1000000", &w.ppn))
	collected := w.collectorsInvoice(t, "100000000")

	options := decodeInto[struct {
		Invoices []struct {
			ID                     string `json:"id"`
			PPNCollectedByCustomer bool   `json:"ppn_collected_by_customer"`
		} `json:"invoices"`
	}](t, call(t, "GET", w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
	flags := map[string]bool{}
	for _, i := range options.Invoices {
		flags[i.ID] = i.PPNCollectedByCustomer
	}
	if flags[ordinary.ID] || !flags[collected.ID] {
		t.Errorf("form options flags = %v, want only %s collected", flags, collected.ID)
	}

	draft := w.draftCollectedNote(t, ordinary, "2026-03-20", "500000")
	if draft.PPNCollectedByCustomer || draft.PPNCollected != "0" || draft.NetTotal != draft.Total {
		t.Errorf("ordinary note collected %v PPN %s net %s total %s, want false 0 and the Total", draft.PPNCollectedByCustomer, draft.PPNCollected, draft.NetTotal, draft.Total)
	}
	body := withBuyerNote(creditNoteBody(collected, "2026-03-20", "Batal", cancelLine(1, "500000")), "NP-9")
	body["version"] = draft.Version
	moved := decodeInto[collectedCreditNote](t, call(t, "PUT", w.srv.URL+string(creditNotes)+"/"+draft.ID, body, w.admin))
	if !moved.PPNCollectedByCustomer || moved.NetTotal != "500000" {
		t.Errorf("after naming the collected invoice: collected %v net %s, want true 500000", moved.PPNCollectedByCustomer, moved.NetTotal)
	}
}
