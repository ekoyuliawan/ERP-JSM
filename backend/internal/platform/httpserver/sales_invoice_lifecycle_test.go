package httpserver_test

import (
	"fmt"
	"net/http"
	"testing"
)

// The lifecycle itself (every action from every status, versions, rejections, numbering, the
// Jurnal Pembalik's lines) is proven once for every Source Document by internal/app's suite.
// This smoke test proves the Sales Invoice's HTTP API drives it: the permission each action
// needs, who acted, the Customer frozen on submit and dropped on return, the official number,
// and the Journal Entry and its Jurnal Pembalik as the API shows them.
func TestASalesInvoiceRunsItsLifecycleOverHTTP(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "penjualan@jsm.co.id", map[string][]string{"Penjualan": {"sales_invoice.read", "sales_invoice.submit"}})
	grantUser(t, pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"sales_invoice.read", "sales_invoice.post"}})
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"sales_invoice.read"}})
	srv := w.srv
	admin := w.admin
	seller := loginAs(t, srv.URL, "penjualan@jsm.co.id")
	reviewer := loginAs(t, srv.URL, "pemeriksa@jsm.co.id")
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["description"], jasa["cost_center_id"] = "Jasa Outsourcing Maret", w.bpo.ID
	body := w.invoiceBody("2026-03-10", "2026-04-09", jasa)
	body["customer_reference"] = "PO-77"
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))

	// Segregation of duties: each action needs its own permission, not a sibling one.
	for name, res := range map[string]response{
		"submit by a reader":                  salesInvoices.transition(t, srv.URL, reader, "submit", draft.ID, 1),
		"submit with only sales_invoice.post": salesInvoices.transition(t, srv.URL, reviewer, "submit", draft.ID, 1),
		"return to draft by a reader":         salesInvoices.transition(t, srv.URL, reader, "return-to-draft", draft.ID, 1),
	} {
		if res.status != http.StatusForbidden {
			t.Errorf("%s: status %d, want 403", name, res.status)
		}
	}

	submitted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, seller, "submit", draft.ID, draft.Version))
	if submitted.Status != "SUBMITTED" || submitted.Number != nil ||
		submitted.Trail.SubmittedBy == nil || submitted.Trail.SubmittedBy.Email != "penjualan@jsm.co.id" || submitted.Trail.SubmittedAt == nil {
		t.Errorf("submitted = %s number %v by %v at %v, want SUBMITTED without a number, by the seller",
			submitted.Status, submitted.Number, submitted.Trail.SubmittedBy, submitted.Trail.SubmittedAt)
	}
	frozen := billedCustomer{Name: "PT Sinar Jaya", NPWP: sinarNPWP, NITKU: sinarHeadOffice, BillingAddress: "Jl. Gatot Subroto 1, Jakarta"}
	if got := submitted.BilledCustomer; got == nil || *got != frozen {
		t.Fatalf("billed customer = %+v, want %+v", got, frozen)
	}
	mustUpdate(t, srv.URL, admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{
		"name": "PT Sinar Jaya Abadi", "billing_address": "Jl. Baru 9, Bandung",
	}))
	if got := decodeInto[submittedInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, draft.ID)).BilledCustomer; got == nil || *got != frozen {
		t.Errorf("billed customer after the Customer changed = %+v, want still %+v", got, frozen)
	}
	if res := salesInvoices.transition(t, srv.URL, seller, "post", draft.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only sales_invoice.submit: status %d, want 403", res.status)
	}

	rejected := decodeInto[submittedInvoice](t, salesInvoices.must(t, http.StatusOK, "return", salesInvoices.returnToDraft(t, srv.URL, reviewer, draft.ID, submitted.Version, "Salah harga")))
	if rejected.Status != "DRAFT" || rejected.BilledCustomer != nil || rejected.Trail.SubmittedBy != nil ||
		rejected.Trail.UpdatedBy.Email != "pemeriksa@jsm.co.id" {
		t.Errorf("returned = %s billed %v submitted by %v updated by %s, want a DRAFT the reviewer sent back, with neither",
			rejected.Status, rejected.BilledCustomer, rejected.Trail.SubmittedBy, rejected.Trail.UpdatedBy.Email)
	}
	resubmitted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, seller, "submit", draft.ID, rejected.Version))
	if got := resubmitted.BilledCustomer; got == nil || got.Name != "PT Sinar Jaya Abadi" || got.BillingAddress != "Jl. Baru 9, Bandung" {
		t.Errorf("billed customer on resubmit = %+v, want the Customer as it is now", got)
	}
	withdrawn := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, seller, "return-to-draft", draft.ID, resubmitted.Version))
	if withdrawn.Status != "DRAFT" || withdrawn.Trail.UpdatedBy.Email != "penjualan@jsm.co.id" {
		t.Errorf("withdrawn = %s by %s, want a DRAFT the seller withdrew", withdrawn.Status, withdrawn.Trail.UpdatedBy.Email)
	}
	again := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, seller, "submit", draft.ID, withdrawn.Version))

	posted := decodeInto[submittedInvoice](t, salesInvoices.mustTransition(t, srv.URL, reviewer, "post", draft.ID, again.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != "INV/2026/03/0001" ||
		posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.PostedAt == nil {
		t.Errorf("posted = %s %s by %v at %v, want POSTED as INV/2026/03/0001 by the reviewer",
			posted.Status, valueOf(posted.Number), posted.Trail.PostedBy, posted.Trail.PostedAt)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted invoice has no Journal Entry; body %+v", posted)
	}
	if got := fmt.Sprintf("%s %s %s %s %s", entry.EntryDate, entry.EntryKind, entry.SourceType, entry.SourceNumber, entry.Description); got != "2026-03-10 ORIGINAL SALES_INVOICE INV/2026/03/0001 Faktur Penjualan INV/2026/03/0001 - PT Sinar Jaya Abadi" {
		t.Errorf("entry = %q", got)
	}
	wantLines := "1201 DEBIT IDR@1 13320000=13320000 - PO-77; " +
		"4101 CREDIT IDR@1 12000000=12000000 BPO Jasa Outsourcing Maret; " +
		"2101 CREDIT IDR@1 1320000=1320000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, wantLines)
	}
	if res := salesInvoices.void(t, srv.URL, reviewer, draft.ID, posted.Version, "2026-04-02", "Salah harga"); res.status != http.StatusForbidden {
		t.Errorf("void with only sales_invoice.post: status %d, want 403", res.status)
	}

	voided := decodeInto[submittedInvoice](t, salesInvoices.mustVoid(t, srv.URL, admin, draft.ID, posted.Version, "2026-04-02", "  Salah harga  "))
	if got := fmt.Sprintf("%s %s %s %q", voided.Status, valueOf(voided.Number), valueOf(voided.Trail.VoidDate), valueOf(voided.Trail.VoidReason)); got != `VOIDED INV/2026/03/0001 2026-04-02 "Salah harga"` {
		t.Errorf("voided = %s", got)
	}
	if voided.Trail.VoidedBy == nil || voided.Trail.VoidedBy.Email != adminEmail || voided.Trail.VoidedAt == nil {
		t.Errorf("voided by %v at %v, want the administrator and a time", voided.Trail.VoidedBy, voided.Trail.VoidedAt)
	}
	if voided.Trail.JournalEntry == nil || voided.Trail.JournalEntry.ID != entry.ID {
		t.Errorf("original entry after void = %+v, want %s still shown", voided.Trail.JournalEntry, entry.ID)
	}
	reversal := voided.Trail.ReversalJournalEntry
	if reversal == nil {
		t.Fatalf("voided invoice has no Jurnal Pembalik; body %+v", voided)
	}
	if got := fmt.Sprintf("%s %s %s %s %s", reversal.EntryDate, reversal.EntryKind, reversal.SourceType, reversal.SourceNumber, reversal.Description); got != "2026-04-02 REVERSAL SALES_INVOICE INV/2026/03/0001 Salah harga" {
		t.Errorf("reversal = %q", got)
	}
	if len(reversal.Lines) != len(entry.Lines) {
		t.Errorf("reversal has %d lines, want one per original line (%d)", len(reversal.Lines), len(entry.Lines))
	}
	reread := decodeInto[submittedInvoice](t, salesInvoices.get(t, srv.URL, admin, draft.ID))
	if reread.Status != "VOIDED" || reread.Trail.ReversalJournalEntry == nil || reread.Trail.ReversalJournalEntry.ID != reversal.ID {
		t.Errorf("re-read = %s reversal %+v, want the same voided invoice", reread.Status, reread.Trail.ReversalJournalEntry)
	}

	if res := salesInvoices.void(t, srv.URL, admin, "0190f1d2-0000-7000-8000-000000000000", 1, "2026-04-01", "Batal"); res.status != http.StatusNotFound {
		t.Errorf("void of no invoice: status %d, want 404", res.status)
	}
}
