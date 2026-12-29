// Pelanggan pemungut PPN (spec #547, #548): a Faktur Penjualan of a VAT Collector bills only the
// value of its services, the PPN the Customer pays to the state itself never being a receivable.
package httpserver_test

import (
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

// collectedInvoice is a Faktur Penjualan with what it says of the PPN its Customer collects.
type collectedInvoice struct {
	submittedInvoice
	VATCollector           string      `json:"vat_collector"`
	PPNCollectedByCustomer bool        `json:"ppn_collected_by_customer"`
	PPNCollected           string      `json:"ppn_collected"`
	NetTotal               string      `json:"net_total"`
	Settlement             *settlement `json:"settlement"`
}

// markCollector sets whom the Customer SINAR collects PPN for, "NONE", "GOVERNMENT" or "OTHER".
func markCollector(t *testing.T, w world, collector string) {
	t.Helper()
	current := currentCustomer(t, w, w.sinar.ID)
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+w.sinar.ID, customerChange(current, map[string]any{"vat_collector": collector}))
}

// collectedBody is a Faktur Penjualan of one service of price with PPN, of which the Customer collects
// the PPN or not.
func (w world) collectedBody(date, price string, collected bool) map[string]any {
	body := w.invoiceBody(date, "2026-12-31", invoiceLine(w.jasa, "1", price, &w.ppn))
	body["ppn_collected_by_customer"] = collected
	return body
}

func (w world) createCollected(t *testing.T, body map[string]any) collectedInvoice {
	t.Helper()
	return decodeInto[collectedInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) getCollected(t *testing.T, id string) collectedInvoice {
	t.Helper()
	return decodeInto[collectedInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, id))
}

func (w world) postedCollected(t *testing.T, body map[string]any) collectedInvoice {
	t.Helper()
	draft := w.createCollected(t, body)
	return decodeInto[collectedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestACustomerKeepsWhomItCollectsPPNForAndDefaultsToNone(t *testing.T) {
	w := newWorld(t)

	if got := currentCustomer(t, w, w.sinar.ID); got.VATCollector != "NONE" {
		t.Fatalf("a new Customer collects for %q, want NONE", got.VATCollector)
	}
	for _, collector := range []string{"GOVERNMENT", "OTHER", "NONE"} {
		markCollector(t, w, collector)
		if got := currentCustomer(t, w, w.sinar.ID); got.VATCollector != collector {
			t.Errorf("vat_collector = %q, want %q", got.VATCollector, collector)
		}
	}
	markCollector(t, w, "OTHER")
	current := currentCustomer(t, w, w.sinar.ID)
	// Not sent means none, as for Pemotong PPh 23.
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+w.sinar.ID, customerChange(current, nil))
	if got := currentCustomer(t, w, w.sinar.ID); got.VATCollector != "NONE" {
		t.Errorf("vat_collector after an update without it = %q, want NONE", got.VATCollector)
	}

	res := updateCustomer(t, w.srv.URL, w.admin, w.sinar.ID, customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"vat_collector": "BUMN"}))
	if got := res.invalidFields(t); len(got) != 1 || got[0] != "vat_collector" {
		t.Errorf("unknown vat_collector: invalid fields %v, want vat_collector; body %s", got, res.body)
	}
}

func TestAVATCollectorsInvoiceBillsOnlyItsServicesAndJournalsThePPNItCollects(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	markCollector(t, w, "OTHER")

	draft := w.createCollected(t, w.collectedBody("2026-03-10", "100000000", true))

	if draft.Total != "111000000" || draft.PPNCollected != "11000000" || draft.NetTotal != "100000000" ||
		!draft.PPNCollectedByCustomer || draft.VATCollector != "OTHER" {
		t.Fatalf("draft total %s collected %s net %s flag %v collector %s, want 111000000 11000000 100000000 true OTHER",
			draft.Total, draft.PPNCollected, draft.NetTotal, draft.PPNCollectedByCustomer, draft.VATCollector)
	}
	posted := decodeInto[collectedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	want := "1201 DEBIT IDR@1 100000000=100000000 - -; 2101 DEBIT IDR@1 11000000=11000000 - -; " +
		"4101 CREDIT IDR@1 100000000=100000000 - Outsourcing; 2101 CREDIT IDR@1 11000000=11000000 - -; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); !strings.HasPrefix(got, "1201 DEBIT IDR@1 100000000=100000000") ||
		strings.Count(got, "2101 DEBIT IDR@1 11000000=11000000") != 1 || strings.Count(got, "2101 CREDIT IDR@1 11000000=11000000") != 1 ||
		strings.Count(got, "4101 CREDIT IDR@1 100000000=100000000") != 1 {
		t.Errorf("entry lines =\n%s\nwant like\n%s", got, want)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")

	// The Customer pays the value of the services less its PPh 23, and nothing is left owing.
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-31", "98000000", withPPh23(invoiceAllocation(posted.submittedInvoice, "98000000"), "2000000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	after := w.getCollected(t, posted.ID)
	if after.Settlement == nil || after.Settlement.Status != "PAID" || after.Settlement.Outstanding != "0" {
		t.Errorf("settlement = %+v, want PAID with 0 outstanding", after.Settlement)
	}
	if report := w.agingOn(t, "2026-03-31"); len(report.Customers) != 0 {
		t.Errorf("aging = %s, want empty", report.summary())
	}
	if balance := w.arTradeBalance(t, "2026-03-31"); !balance.IsZero() {
		t.Errorf("AR_TRADE = %s, want 0", balance)
	}
}

func TestPayingAVATCollectorsGrossTotalOverpaysAndEverythingComesBackOnVoid(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	invoice := w.postedCollected(t, w.collectedBody("2026-03-10", "100000000", true))

	// The Customer pays 111.000.000: the 11.000.000 it should have kept is its credit.
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-31", "111000000", invoiceAllocation(invoice.submittedInvoice, "100000000"))))
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version))
	if report := w.agingOn(t, "2026-03-31"); report.Totals.Credit != "11000000" || report.Totals.Buckets.Total != "0" {
		t.Errorf("aging = %s, want nothing owing and 11000000 of credit", report.summary())
	}

	customerPayments.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-31", "Salah transfer")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-03-31", "Batal")
	if balance := w.arTradeBalance(t, "2026-03-31"); !balance.IsZero() {
		t.Errorf("AR_TRADE after the voids = %s, want 0", balance)
	}
	if report := w.agingOn(t, "2026-03-31"); len(report.Customers) != 0 {
		t.Errorf("aging after the voids = %s, want empty", report.summary())
	}
}

func TestAVATCollectorsEarlyPaymentDiscountIsTakenOfWhatItOwes(t *testing.T) {
	w := newWorld(t)
	twoTen := createPaymentTerm(t, w.served, earlyPayTerm("2/10 Net 30", 30, "2", 10))
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+w.sinar.ID,
		customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"payment_term_id": twoTen.ID, "vat_collector": "OTHER"}))
	w.postedCollected(t, w.collectedBody("2026-03-10", "100000000", true))

	offered := w.openInvoices(t, w.sinar, "2026-03-15")[0]

	if offered.Total != "100000000" || offered.Outstanding != "100000000" || offered.Discount != "2000000" {
		t.Errorf("open invoice = %+v, want 100000000 owing with 2000000 of discount", offered)
	}
}

func TestAgingIsTheLedgerAcrossInvoicesWithAndWithoutAVATCollector(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "GOVERNMENT")
	w.postedCollected(t, w.collectedBody("2026-03-10", "100000000", true))
	// The same Customer, an invoice small enough for JSM to collect the PPN itself.
	w.postedCollected(t, w.collectedBody("2026-03-11", "1000000", false))

	report := w.agingOn(t, "2026-03-31")
	want := decimal.RequireFromString("101110000")
	if !decimal.RequireFromString(report.Totals.Balance).Equal(want) {
		t.Errorf("aging total = %s, want %s: %s", report.Totals.Balance, want, report.summary())
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")
}

func TestAnInvoiceWithoutPPNIsNeverCollectedByItsCustomer(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	body := w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "100000000", nil))
	body["ppn_collected_by_customer"] = true

	draft := w.createCollected(t, body)

	if draft.PPNCollectedByCustomer || draft.PPNCollected != "0" || draft.NetTotal != "100000000" {
		t.Errorf("draft = flag %v collected %s net %s, want false 0 100000000", draft.PPNCollectedByCustomer, draft.PPNCollected, draft.NetTotal)
	}
}

func TestSavingAnInvoiceSaysWhetherItsCustomerCollectsThePPN(t *testing.T) {
	w := newWorld(t)
	body := w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "1000", &w.ppn))
	delete(body, "ppn_collected_by_customer")

	res := salesInvoices.create(t, w.srv.URL, w.admin, body)

	if got := res.invalidFields(t); len(got) != 1 || got[0] != "ppn_collected_by_customer" {
		t.Errorf("invalid fields = %v, want ppn_collected_by_customer; body %s", got, res.body)
	}
}

func TestTheVATCollectorIsFrozenOnSubmitAndAPostingAsksNoMore(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	draft := w.createCollected(t, w.collectedBody("2026-03-10", "100000000", true))
	submitted := decodeInto[collectedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	markCollector(t, w, "NONE")

	if got := w.getCollected(t, submitted.ID); got.VATCollector != "OTHER" || got.NetTotal != "100000000" {
		t.Errorf("submitted invoice = collector %s net %s, want OTHER 100000000", got.VATCollector, got.NetTotal)
	}
	posted := decodeInto[collectedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if posted.VATCollector != "OTHER" || posted.PPNCollected != "11000000" {
		t.Errorf("posted invoice = collector %s collected %s, want OTHER 11000000", posted.VATCollector, posted.PPNCollected)
	}
}

func TestAReturnedInvoiceTakesItsVATCollectorAgain(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	draft := w.createCollected(t, w.collectedBody("2026-03-10", "100000000", true))
	submitted := decodeInto[collectedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	markCollector(t, w, "GOVERNMENT")

	returned := decodeInto[collectedInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))

	if returned.VATCollector != "GOVERNMENT" {
		t.Errorf("a returned draft shows %s, want the Customer's present GOVERNMENT", returned.VATCollector)
	}
}

func TestSubmitRefusesTheFlagForACustomerThatDoesNotCollectPPN(t *testing.T) {
	w := newWorld(t)
	draft := w.createCollected(t, w.collectedBody("2026-03-10", "100000000", true))

	res := salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	if got := violation(t, res, "ppn_collected_by_customer"); got == "" {
		t.Errorf("submit answered %s, want a violation on ppn_collected_by_customer", res.body)
	}
}

func TestAVATCollectorsInvoiceCannotDeductADeposit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	deposit, _ := w.paidDeposit(t, bank, "2026-03-01", "20000000")
	body := w.deductingBody("2026-03-10", "100000000", fromDeposit(deposit, "20000000"))
	body["ppn_collected_by_customer"] = true

	res := w.refusedDeduction(t, body)

	if got := violation(t, res, "deposits.0.customer_deposit_id"); !strings.Contains(got, valueOf(deposit.Number)) {
		t.Errorf("violation = %q, want one naming %s; body %s", got, valueOf(deposit.Number), res.body)
	}
}

func TestACreditNoteOverAVATCollectorsInvoiceIsRefused(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	invoice := w.postedCollected(t, w.collectedBody("2026-03-10", "100000000", true))
	body := withBuyerNote(creditNoteBody(invoice.submittedInvoice, "2026-03-20", "Batal", cancelLine(1, "1000000")), "NP-1")
	note := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, body))

	res := creditNotes.transition(t, w.srv.URL, w.admin, "submit", note.ID, note.Version)

	if got := violation(t, res, "sales_invoice_id"); !strings.Contains(got, "dipungut Pelanggan") {
		t.Errorf("violation = %q, want the refusal of a collected invoice; body %s", got, res.body)
	}
}
