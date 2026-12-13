package httpserver_test

import (
	"slices"
	"strings"
	"testing"
)

// The limits a Manual Journal and a Sales Invoice keep on their texts, lines and amounts
// are one set: what NUMERIC(20,4) and the API's text columns can hold.

func TestAManualJournalKeepsItsTextsAndLinesWithinTheirLimits(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	c := newJournalChart(t, srv.URL, admin)
	long := line(c.cash, "DEBIT", "1")
	long["memo"] = strings.Repeat("é", 501)
	body := journalBody("2026-03-31", strings.Repeat("D", 501), long)
	body["external_reference"] = strings.Repeat("R", 101)

	res := postManualJournal(t, srv.URL, admin, body)

	want := []string{"description", "external_reference", "lines.0.memo"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Fatalf("invalid fields = %v\nwant %v; body %s", got, want, res.body)
	}
	for field, message := range map[string]string{
		"description":        "paling banyak 500 karakter",
		"external_reference": "paling banyak 100 karakter",
		"lines.0.memo":       "paling banyak 500 karakter",
	} {
		if got := res.fieldMessage(t, field); got != message {
			t.Errorf("%s = %q, want %q", field, got, message)
		}
	}
	lines := make([]map[string]any, 501)
	for i := range lines {
		lines[i] = line(c.cash, "DEBIT", "1")
	}
	if got := postManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Banyak", lines...)).fieldMessage(t, "lines"); got != "paling banyak 500 baris" {
		t.Errorf("501 lines: lines = %q, want %q", got, "paling banyak 500 baris")
	}
	if got := postManualJournal(t, srv.URL, admin, journalBody("2026-03-31", "Besar", line(c.cash, "DEBIT", "10000000000000000"))).fieldMessage(t, "lines.0.amount"); got != "terlalu besar" {
		t.Errorf("an amount of 10^16: lines.0.amount = %q, want %q", got, "terlalu besar")
	}
	fits := line(c.cash, "DEBIT", "9999999999999999.99")
	fits["memo"] = strings.Repeat("é", 500)
	atLimits := journalBody("2026-03-31", strings.Repeat("D", 500), fits)
	atLimits["external_reference"] = strings.Repeat("R", 100)
	createManualJournal(t, srv.URL, admin, atLimits)
}

func TestAVoidReasonKeepsWithinTheLimitOfADescription(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newJournalWorld(t, srv.URL, admin)
	posted := postedRent(t, srv.URL, admin, w)

	res := voidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-02", strings.Repeat("é", 501))

	if got := res.fieldMessage(t, "reason"); got != "maksimal 500 karakter" {
		t.Errorf("reason = %q, want %q; body %s", got, "maksimal 500 karakter", res.body)
	}
	mustVoidJournal(t, srv.URL, admin, posted.manualJournal, "2026-04-02", strings.Repeat("é", 500))
}

func TestADraftInvoiceSaysWhichLimitItBroke(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	long := invoiceLine(w.jasa, "1", "1000", nil)
	long["description"] = strings.Repeat("é", 501)
	body := w.invoiceBody("2026-03-10", "2026-04-09",
		long,
		// 1 × 10^16 is the first amount NUMERIC(20,4) cannot hold.
		invoiceLine(w.jasa, "1", "10000000000000000", nil),
	)
	body["customer_reference"], body["notes"] = strings.Repeat("R", 101), strings.Repeat("N", 501)

	res := postSalesInvoice(t, srv.URL, admin, body)

	for field, message := range map[string]string{
		"customer_reference":  "paling banyak 100 karakter",
		"notes":               "paling banyak 500 karakter",
		"lines.0.description": "paling banyak 500 karakter",
		"lines.1.unit_price":  "Jumlah baris (kuantitas × harga satuan) terlalu besar",
	} {
		if got := res.fieldMessage(t, field); got != message {
			t.Errorf("%s = %q, want %q; body %s", field, got, message, res.body)
		}
	}
	lines := make([]map[string]any, 501)
	for i := range lines {
		lines[i] = invoiceLine(w.jasa, "1", "1000", nil)
	}
	if got := postSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", lines...)).fieldMessage(t, "lines"); got != "paling banyak 500 baris" {
		t.Errorf("501 lines: lines = %q, want %q", got, "paling banyak 500 baris")
	}
	fits := invoiceLine(w.jasa, "1", "9999999999999999.99", nil)
	fits["description"] = strings.Repeat("é", 500)
	atLimits := w.invoiceBody("2026-03-10", "2026-04-09", fits)
	atLimits["customer_reference"], atLimits["notes"] = strings.Repeat("R", 100), strings.Repeat("N", 500)
	createSalesInvoice(t, srv.URL, admin, atLimits)
}
