package httpserver_test

import (
	"net/http"
	"strconv"
	"testing"
)

// The list of Nota Kredit narrows by status, by a range of document dates, and by Pelanggan, the latest
// document date first, and its total counts what matches, not what the page holds.
func TestTheCreditNoteListNarrowsByStatusDateRangeAndCustomer(t *testing.T) {
	w := newWorld(t)
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	sinarInvoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	otherDraft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": other.ID, "invoice_date": "2026-03-10", "due_date": "2026-04-09",
		"ppn_collected_by_customer": false,
		"lines":                     []map[string]any{invoiceLine(w.jasa, "1", "500000", nil)},
	}))
	otherInvoice := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, otherDraft.ID, otherDraft.Version))
	mk := func(invoice submittedInvoice, date string) creditNote {
		return decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, date, "Batal", cancelLine(1, "100000"))))
	}
	march := mk(sinarInvoice, "2026-03-20")
	mk(sinarInvoice, "2026-04-05")
	mk(otherInvoice, "2026-03-25")
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)

	// Each note as "customer@date status,", then "=total".
	listed := func(query string) string {
		res := call(t, http.MethodGet, w.srv.URL+string(creditNotes)+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []struct {
				Customer     ref    `json:"customer"`
				DocumentDate string `json:"document_date"`
				Status       string `json:"status"`
			} `json:"items"`
			Total int `json:"total"`
		}](t, res)
		out := ""
		for _, n := range page.Items {
			out += n.Customer.Code + "@" + n.DocumentDate + " " + n.Status + ","
		}
		return out + "=" + strconv.Itoa(page.Total)
	}
	for query, want := range map[string]string{
		"":                         "SINAR@2026-04-05 DRAFT,DUA@2026-03-25 DRAFT,SINAR@2026-03-20 POSTED,=3",
		"?status=POSTED":           "SINAR@2026-03-20 POSTED,=1",
		"?customer_id=" + other.ID: "DUA@2026-03-25 DRAFT,=1",
		"?date_from=2026-03-22&date_to=2026-04-30":          "SINAR@2026-04-05 DRAFT,DUA@2026-03-25 DRAFT,=2",
		"?status=DRAFT&customer_id=" + w.sinar.ID:           "SINAR@2026-04-05 DRAFT,=1",
		"?customer_id=00000000-0000-0000-0000-000000000000": "=0",
	} {
		if got := listed(query); got != want {
			t.Errorf("list%s = %s, want %s", query, got, want)
		}
	}
}

// The Pelanggan the list may be narrowed to are all of them, active or not, since the notes of a
// Pelanggan closed since are still in the list; only a reader of Nota Kredit sees them.
func TestTheCreditNoteFilterOptionsOfferEveryCustomerToAReaderOnly(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"credit_note.read"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	createCustomer(t, w.srv.URL, w.admin, customerBody("ALPHA"))

	res := call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/filter-options", nil, loginAs(t, w.srv.URL, "pembaca@jsm.co.id"))
	if res.status != http.StatusOK {
		t.Fatalf("filter options: status %d, want 200; body %s", res.status, res.body)
	}
	got := decodeInto[struct {
		Customers []ref `json:"customers"`
	}](t, res)
	if codes := refCodes(got.Customers); codes != "ALPHA SINAR " {
		t.Errorf("customers = %s, want every Customer by code: ALPHA SINAR", codes)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/filter-options", nil, loginAs(t, w.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("filter options without credit_note.read: status %d, want 403", res.status)
	}
}
