package httpserver_test

import (
	"net/http"
	"strconv"
	"testing"
)

// invoiceTerm is the Payment Term as frozen on a submitted Sales Invoice.
type invoiceTerm struct {
	NetDays          int     `json:"net_days"`
	DiscountPercent  *string `json:"discount_percent"`
	DiscountDays     *int    `json:"discount_days"`
	DiscountDeadline *string `json:"discount_deadline"`
}

type termedInvoice struct {
	salesInvoice
	PaymentTerm *invoiceTerm `json:"payment_term"`
}

// describeTerm is what a Sales Invoice shows of its Payment Term: its net days, then, when it
// discounts, the percent, its days, and the last day it applies.
func describeTerm(term *invoiceTerm) string {
	if term == nil {
		return "none"
	}
	out := "net " + strconv.Itoa(term.NetDays)
	if term.DiscountPercent != nil && term.DiscountDays != nil && term.DiscountDeadline != nil {
		out += " " + *term.DiscountPercent + "% in " + strconv.Itoa(*term.DiscountDays) + " days until " + *term.DiscountDeadline
	}
	return out
}

// currentCustomer reads the Customer again, for its present version.
func currentCustomer(t *testing.T, w world, id string) customer {
	t.Helper()
	return byID(t, listCustomers(t, w.srv.URL, w.admin, "").Items, func(c customer) string { return c.ID }, id)
}

func TestSubmittingAnInvoiceFreezesTheCustomersPaymentTermAndFixesItsDueDate(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	twoTen := createPaymentTerm(t, w.served, earlyPayTerm("2/10 Net 20", 20, "2", 10))
	net45 := createPaymentTerm(t, w.served, netTerm("Net 45", 45))
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"payment_term_id": twoTen.ID}))
	// The due date typed on the draft is a proposal: the term fixes it when the invoice is submitted.
	draft := decodeInto[termedInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "1000000", &w.ppn))))
	if got := describeTerm(draft.PaymentTerm); got != "none" || draft.DueDate != "2026-12-31" {
		t.Errorf("draft = %s due %s, want no frozen term and the typed due date", got, draft.DueDate)
	}

	submitted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	if got := describeTerm(submitted.PaymentTerm); got != "net 20 2% in 10 days until 2026-03-20" || submitted.DueDate != "2026-03-30" {
		t.Errorf("submitted = %s due %s, want net 20 with 2%% until 2026-03-20, due 2026-03-30", got, submitted.DueDate)
	}

	// Another term for the Customer leaves a submitted invoice, and its posting, as it was.
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"payment_term_id": net45.ID}))
	again := decodeInto[termedInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, draft.ID))
	if got := describeTerm(again.PaymentTerm); got != "net 20 2% in 10 days until 2026-03-20" || again.DueDate != "2026-03-30" {
		t.Errorf("after the Customer moved = %s due %s, want the frozen term and due date", got, again.DueDate)
	}
	posted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", draft.ID, submitted.Version))
	if got := describeTerm(posted.PaymentTerm); got != "net 20 2% in 10 days until 2026-03-20" || posted.DueDate != "2026-03-30" {
		t.Errorf("posted = %s due %s, want the frozen term and due date", got, posted.DueDate)
	}
}

func TestReturningAnInvoiceToDraftReleasesItsPaymentTermForTheNextSubmit(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	net45 := createPaymentTerm(t, w.served, earlyPayTerm("1/5 Net 45", 45, "1.5", 5))
	draft := decodeInto[termedInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000000", &w.ppn))))
	submitted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	if got := describeTerm(submitted.PaymentTerm); got != "net 30" || submitted.DueDate != "2026-04-09" {
		t.Fatalf("submitted = %s due %s, want net 30 due 2026-04-09", got, submitted.DueDate)
	}

	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"payment_term_id": net45.ID}))
	returned := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "return-to-draft", draft.ID, submitted.Version))
	if got := describeTerm(returned.PaymentTerm); got != "none" || returned.Status != "DRAFT" {
		t.Errorf("returned = %s %s, want a DRAFT without a frozen term", got, returned.Status)
	}
	resubmitted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, returned.Version))
	if got := describeTerm(resubmitted.PaymentTerm); got != "net 45 1.5% in 5 days until 2026-03-15" || resubmitted.DueDate != "2026-04-24" {
		t.Errorf("resubmitted = %s due %s, want the new term, due 2026-04-24", got, resubmitted.DueDate)
	}
}

func TestAnInvoiceSubmittedOnADeactivatedTermStillTakesItFromItsCustomer(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	draft := decodeInto[termedInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000000", &w.ppn))))
	net30 := byID(t, listPaymentTerms(t, w.served, admin, "").Items, func(p paymentTerm) string { return p.ID }, w.sinar.PaymentTerm.ID)
	if res := updatePaymentTerm(t, w.served, admin, net30.ID, map[string]any{"name": net30.Name, "net_days": 30, "is_active": false, "version": net30.Version}); res.status != http.StatusOK {
		t.Fatalf("deactivate Net 30: status %d body %s", res.status, res.body)
	}

	submitted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))

	if got := describeTerm(submitted.PaymentTerm); got != "net 30" || submitted.DueDate != "2026-04-09" {
		t.Errorf("submitted = %s due %s, want net 30 due 2026-04-09", got, submitted.DueDate)
	}
}

func TestAPaymentTermKeepsItsNumbersWhileAnInvoiceHoldsItEvenAfterTheCustomerLeft(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	twoTen := createPaymentTerm(t, w.served, earlyPayTerm("2/10 Net 20", 20, "2", 10))
	net45 := createPaymentTerm(t, w.served, netTerm("Net 45", 45))
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"payment_term_id": twoTen.ID}))
	draft := decodeInto[termedInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000000", &w.ppn))))
	submitted := decodeInto[termedInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"payment_term_id": net45.ID}))
	change := func(version int) map[string]any {
		return map[string]any{"name": twoTen.Name, "net_days": 30, "discount_percent": "2", "discount_days": 10, "is_active": true, "version": version}
	}

	// No Customer refers to the term now, but the submitted invoice was made under it.
	res := updatePaymentTerm(t, w.served, admin, twoTen.ID, change(twoTen.Version))
	if got := res.invalidFields(t); len(got) != 1 || got[0] != "net_days" {
		t.Fatalf("change while an invoice holds the term: status %d invalid %v, want net_days refused", res.status, got)
	}

	// Returned to Draf, the invoice lets go of the term and its numbers may change again.
	salesInvoices.mustTransition(t, srv.URL, admin, "return-to-draft", draft.ID, submitted.Version)
	if res := updatePaymentTerm(t, w.served, admin, twoTen.ID, change(twoTen.Version)); res.status != http.StatusOK {
		t.Errorf("change after the invoice returned to draft: status %d body %s, want 200", res.status, res.body)
	}
}
