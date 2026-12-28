package httpserver_test

import (
	"maps"
	"net/http"
	"net/url"
	"testing"
)

// A Faktur Pajak number as Coretax issues it (PER-11/PJ/2025 Pasal 37): 2 digits transaction code,
// 2 digits status code and the 13 digits serial number DJP gives.
const (
	taxInvoiceNumber      = "04002600000012345"
	otherTaxInvoiceNumber = "04002600000067890"
)

func recordTaxInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id, number, date string) response {
	t.Helper()
	body := map[string]any{"number": number}
	if date != "" {
		body["date"] = date
	}
	if cookie == nil {
		return call(t, http.MethodPut, baseURL+"/api/v1/sales-invoices/"+id+"/tax-invoice", body)
	}
	return call(t, http.MethodPut, baseURL+"/api/v1/sales-invoices/"+id+"/tax-invoice", body, cookie)
}

func mustRecordTaxInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id, number, date string) salesInvoice {
	t.Helper()
	res := recordTaxInvoice(t, baseURL, cookie, id, number, date)
	if res.status != http.StatusOK {
		t.Fatalf("record tax invoice %s on %s: status %d body %s, want 200", number, id, res.status, res.body)
	}
	return decodeInto[salesInvoice](t, res)
}

// secondPostedInvoice posts another invoice of 1.000.000 of services and answers its id.
func (w world) secondPostedInvoice(t *testing.T) string {
	t.Helper()
	jasa := invoiceLine(w.jasa, "1", "1000000", &w.ppn)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-11", "2026-04-10", jasa)))
	submitted := decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	return decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)).ID
}

func TestATaxInvoiceIsRecordedOnAPostedInvoiceAndReplacedWithoutJournallingOrChangingTheDocument(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	posted := postedServices(t, srv.URL, admin, w)
	const march = "date_from=2026-03-01&date_to=2026-03-31"
	before := mustTrialBalance(t, srv.URL, admin, march)

	got := mustRecordTaxInvoice(t, srv.URL, admin, posted.ID, taxInvoiceNumber, "2026-03-12")

	if got.TaxInvoice == nil || got.TaxInvoice.Number != taxInvoiceNumber || got.TaxInvoice.Date != "2026-03-12" {
		t.Fatalf("tax invoice = %+v, want %s of 2026-03-12", got.TaxInvoice, taxInvoiceNumber)
	}
	if got.TaxInvoice.RecordedBy.Email != "admin@jsm.co.id" || got.TaxInvoice.RecordedAt == "" {
		t.Errorf("recorded by %q at %q, want the administrator and a time", got.TaxInvoice.RecordedBy.Email, got.TaxInvoice.RecordedAt)
	}
	if got.Status != "POSTED" || got.Version != posted.Version {
		t.Errorf("status %s version %d, want POSTED at %d: recording is a tax note, not a transaction", got.Status, got.Version, posted.Version)
	}
	if got.Trail.JournalEntry == nil || posted.Trail.JournalEntry == nil || got.Trail.JournalEntry.ID != posted.Trail.JournalEntry.ID {
		t.Errorf("journal entry %+v, want the one the invoice posted", got.Trail.JournalEntry)
	}
	if got.Trail.UpdatedAt != posted.Trail.UpdatedAt {
		t.Errorf("trail updated_at moved from %s to %s: the document did not change", posted.Trail.UpdatedAt, got.Trail.UpdatedAt)
	}
	if after := mustTrialBalance(t, srv.URL, admin, march); after.Totals != before.Totals || len(after.Rows) != len(before.Rows) {
		t.Errorf("trial balance moved from %+v to %+v: recording must not journal", before.Totals, after.Totals)
	}

	replaced := mustRecordTaxInvoice(t, srv.URL, admin, posted.ID, otherTaxInvoiceNumber, "2026-03-20")
	if replaced.TaxInvoice == nil || replaced.TaxInvoice.Number != otherTaxInvoiceNumber || replaced.TaxInvoice.Date != "2026-03-20" {
		t.Errorf("after replacing: %+v, want %s of 2026-03-20", replaced.TaxInvoice, otherTaxInvoiceNumber)
	}
	read := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, posted.ID))
	if read.TaxInvoice == nil || read.TaxInvoice.Number != otherTaxInvoiceNumber {
		t.Errorf("read back: %+v, want %s", read.TaxInvoice, otherTaxInvoiceNumber)
	}
}

func TestRecordingATaxInvoiceNeedsItsOwnPermission(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"sales_invoice.read", "sales_invoice.create", "sales_invoice.post"}})
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"sales_invoice.read", "faktur_pajak.update"}})
	posted := postedServices(t, srv.URL, admin, w)

	if res := recordTaxInvoice(t, srv.URL, loginAs(t, srv.URL, "akuntan@jsm.co.id"), posted.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusForbidden {
		t.Errorf("without faktur_pajak.update: status %d body %s, want 403", res.status, res.body)
	}
	if res := recordTaxInvoice(t, srv.URL, nil, posted.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusUnauthorized {
		t.Errorf("without a Session: status %d, want 401", res.status)
	}
	if got := mustRecordTaxInvoice(t, srv.URL, loginAs(t, srv.URL, "pajak@jsm.co.id"), posted.ID, taxInvoiceNumber, "2026-03-12"); got.TaxInvoice == nil {
		t.Error("tax staff with faktur_pajak.update recorded nothing")
	}
}

func TestATaxInvoiceIsRefusedPerFieldForWhatCoretaxNeverIssues(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	posted := postedServices(t, srv.URL, admin, w)
	mustRecordTaxInvoice(t, srv.URL, admin, w.secondPostedInvoice(t), otherTaxInvoiceNumber, "2026-03-14")

	cases := []struct{ name, number, date, field, message string }{
		{"already on another invoice", otherTaxInvoiceNumber, "2026-03-12", "number", "sudah dicatat pada Faktur Penjualan atau Uang Muka Pelanggan lain"},
		{"letters", "0400260000001234A", "2026-03-12", "number", "harus 17 digit angka"},
		{"separators", "040.00.26.00000012345", "2026-03-12", "number", "harus 17 digit angka"},
		{"16 digits of the old e-Faktur", "0400260000001234", "2026-03-12", "number", "harus 17 digit angka"},
		{"18 digits", "040026000000123456", "2026-03-12", "number", "harus 17 digit angka"},
		{"blank number", "  ", "2026-03-12", "number", "wajib diisi"},
		{"no date", taxInvoiceNumber, "", "date", "wajib diisi"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := recordTaxInvoice(t, srv.URL, admin, posted.ID, tc.number, tc.date).fieldMessage(t, tc.field); got != tc.message {
				t.Errorf("%s = %q, want %q", tc.field, got, tc.message)
			}
		})
	}
	if got := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, srv.URL, admin, posted.ID)); got.TaxInvoice != nil {
		t.Errorf("a refused record left %+v on the invoice", got.TaxInvoice)
	}
	if got := mustRecordTaxInvoice(t, srv.URL, admin, posted.ID, taxInvoiceNumber, "2026-03-12"); got.TaxInvoice == nil {
		t.Error("the same invoice could not record a valid number after the refusals")
	}
	if got := mustRecordTaxInvoice(t, srv.URL, admin, posted.ID, taxInvoiceNumber, "2026-03-13"); got.TaxInvoice == nil || got.TaxInvoice.Date != "2026-03-13" {
		t.Errorf("recording its own number again with a new date: %+v, want 2026-03-13", got.TaxInvoice)
	}
}

func TestOnlyAPostedInvoiceTakesATaxInvoice(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	jasa := invoiceLine(w.jasa, "1", "1000000", &w.ppn)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", jasa)))
	if got := recordTaxInvoice(t, srv.URL, admin, draft.ID, taxInvoiceNumber, "2026-03-12").fieldMessage(t, "status"); got != "hanya Faktur Penjualan yang Diposting yang dapat dicatat Faktur Pajaknya" {
		t.Errorf("draft: status = %q", got)
	}
	submitted := decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	if got := recordTaxInvoice(t, srv.URL, admin, submitted.ID, taxInvoiceNumber, "2026-03-12").fieldMessage(t, "status"); got == "" {
		t.Error("submitted invoice took a tax invoice")
	}
	posted := decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version))
	mustRecordTaxInvoice(t, srv.URL, admin, posted.ID, taxInvoiceNumber, "2026-03-12")
	salesInvoices.mustVoid(t, srv.URL, admin, posted.ID, posted.Version, "2026-03-31", "Salah tagih")
	if got := recordTaxInvoice(t, srv.URL, admin, posted.ID, otherTaxInvoiceNumber, "2026-03-12").fieldMessage(t, "status"); got == "" {
		t.Error("voided invoice took a tax invoice")
	}
	if res := recordTaxInvoice(t, srv.URL, admin, "019a0000-0000-7000-8000-000000000000", taxInvoiceNumber, "2026-03-12"); res.status != http.StatusNotFound {
		t.Errorf("unknown invoice: status %d, want 404", res.status)
	}
}

func TestTheInvoiceListFiltersPostedInvoicesWhoseTaxInvoiceIsNotRecordedYet(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	recorded := postedServices(t, srv.URL, admin, w)
	open := w.secondPostedInvoice(t)
	mustRecordTaxInvoice(t, srv.URL, admin, recorded.ID, taxInvoiceNumber, "2026-03-12")

	missing := listSalesInvoices(t, srv.URL, admin, "?"+url.Values{"tax_invoice_recorded": {"false"}}.Encode())
	if len(missing.Items) != 1 || missing.Items[0].ID != open {
		t.Fatalf("not recorded = %+v, want only %s", missing.Items, open)
	}
	if missing.Items[0].TaxInvoiceNumber != nil {
		t.Errorf("a row without a tax invoice shows %q", *missing.Items[0].TaxInvoiceNumber)
	}
	done := listSalesInvoices(t, srv.URL, admin, "?"+url.Values{"tax_invoice_recorded": {"true"}}.Encode())
	if len(done.Items) != 1 || done.Items[0].ID != recorded.ID || done.Items[0].TaxInvoiceNumber == nil || *done.Items[0].TaxInvoiceNumber != taxInvoiceNumber {
		t.Errorf("recorded = %+v, want only %s with its number", done.Items, recorded.ID)
	}
	if all := listSalesInvoices(t, srv.URL, admin, ""); len(all.Items) != 2 {
		t.Errorf("unfiltered list holds %d invoices, want 2", len(all.Items))
	}
}

func TestTheInvoiceListMarksTheSameInvoicesAsAwaitingATaxInvoiceAsItsFilterKeeps(t *testing.T) {
	w := newWorld(t)
	srv, admin := w.srv, w.admin
	// draft creates an invoice of 1.000.000 of services, with PPN when a tax code is given.
	draft := func(tax *taxCode) salesInvoice {
		body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000000", tax))
		return decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))
	}
	submit := func(i salesInvoice) salesInvoice {
		return decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", i.ID, i.Version))
	}
	post := func(tax *taxCode) salesInvoice {
		i := submit(draft(tax))
		return decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "post", i.ID, i.Version))
	}
	waiting := post(&w.ppn)
	recorded := post(&w.ppn)
	mustRecordTaxInvoice(t, srv.URL, admin, recorded.ID, taxInvoiceNumber, "2026-03-12")
	noPPN := post(nil)
	voided := post(&w.ppn)
	salesInvoices.mustVoid(t, srv.URL, admin, voided.ID, voided.Version, "2026-03-31", "Salah tagih")
	drafted := draft(&w.ppn)
	submitted := submit(draft(&w.ppn))

	all := listSalesInvoices(t, srv.URL, admin, "")
	got := map[string]bool{}
	for _, row := range all.Items {
		if row.AwaitingTaxInvoice == nil {
			t.Fatalf("row %s has no awaiting_tax_invoice", row.ID)
		}
		got[row.ID] = *row.AwaitingTaxInvoice
	}
	want := map[string]bool{
		waiting.ID: true, recorded.ID: false, noPPN.ID: false,
		voided.ID: false, drafted.ID: false, submitted.ID: false,
	}
	if !maps.Equal(got, want) {
		t.Errorf("awaiting = %v, want %v", got, want)
	}
	missing := listSalesInvoices(t, srv.URL, admin, "?"+url.Values{"tax_invoice_recorded": {"false"}}.Encode())
	if len(missing.Items) != 1 || missing.Items[0].ID != waiting.ID ||
		missing.Items[0].AwaitingTaxInvoice == nil || !*missing.Items[0].AwaitingTaxInvoice {
		t.Errorf("not recorded = %+v, want only %s, marked", missing.Items, waiting.ID)
	}
}

func TestATaxInvoiceNumberIsNotReplacedWhileAPostedCreditNoteRefersToItAndIsFreeAgainOnceItIsVoided(t *testing.T) {
	w := newWorld(t)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn)))
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "4000000")), "NP-1")))
	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	// The refusal names the Nota Kredit that holds the number.
	const held = "tidak dapat diganti karena Nota Kredit NK/2026/03/0001 merujuk Faktur Pajak faktur ini"
	if got := recordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, otherTaxInvoiceNumber, "2026-03-12").fieldMessage(t, "number"); got != held {
		t.Errorf("replacing the number: %q, want %q", got, held)
	}
	if got := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, invoice.ID)); got.TaxInvoice == nil || got.TaxInvoice.Number != taxInvoiceNumber {
		t.Errorf("after the refusal: %+v, want %s still on the invoice", got.TaxInvoice, taxInvoiceNumber)
	}
	// The number is what the Nota Kredit refers to, so correcting only the date of the same number stays possible.
	if got := mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, taxInvoiceNumber, "2026-03-13"); got.TaxInvoice == nil || got.TaxInvoice.Date != "2026-03-13" {
		t.Errorf("same number on a new date: %+v, want 2026-03-13", got.TaxInvoice)
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-25", "Salah")
	if got := mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, otherTaxInvoiceNumber, "2026-03-14"); got.TaxInvoice == nil || got.TaxInvoice.Number != otherTaxInvoiceNumber {
		t.Errorf("after the void: %+v, want %s: the number is free again", got.TaxInvoice, otherTaxInvoiceNumber)
	}
}
