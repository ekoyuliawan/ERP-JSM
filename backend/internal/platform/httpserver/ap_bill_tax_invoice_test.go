package httpserver_test

import (
	"maps"
	"net/http"
	"slices"
	"testing"
)

// The Faktur Pajak a Vendor issued, as an AP Bill holds it (spec #436).
type apBillTax struct {
	ID         string `json:"id"`
	Status     string `json:"status"`
	Version    int    `json:"version"`
	TaxInvoice *struct {
		Number     string `json:"number"`
		Date       string `json:"date"`
		FirstDate  string `json:"first_date"`
		RecordedAt string `json:"recorded_at"`
		RecordedBy struct {
			Email string `json:"email"`
		} `json:"recorded_by"`
	} `json:"tax_invoice"`
	Trail documentTrail `json:"trail"`
}

func withTaxInvoice(body map[string]any, number, date string) map[string]any {
	out := maps.Clone(body)
	out["tax_invoice_number"], out["tax_invoice_date"] = number, date
	return out
}

// taxedBill is a bill of 1.000.000 of services with PPN from the PKP Vendor.
func (w world) taxedBill(v vendor, number string) map[string]any {
	return apBillBody(v, number, "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000000", &w.ppn))
}

func recordAPBillTaxInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id, number, date string) response {
	t.Helper()
	body := map[string]any{"number": number}
	if date != "" {
		body["date"] = date
	}
	url := baseURL + "/api/v1/ap-bills/" + id + "/tax-invoice"
	if cookie == nil {
		return call(t, http.MethodPut, url, body)
	}
	return call(t, http.MethodPut, url, body, cookie)
}

func (w world) recordedAPBillTaxInvoice(t *testing.T, id, number, date string) apBillTax {
	t.Helper()
	res := recordAPBillTaxInvoice(t, w.srv.URL, w.admin, id, number, date)
	if res.status != http.StatusOK {
		t.Fatalf("record tax invoice %s on %s: status %d body %s, want 200", number, id, res.status, res.body)
	}
	return decodeInto[apBillTax](t, res)
}

func (w world) readAPBillTax(t *testing.T, id string) apBillTax {
	t.Helper()
	return decodeInto[apBillTax](t, apBills.mustGet(t, w.srv.URL, w.admin, id))
}

func TestAnAPBillDraftHoldsTheVendorsTaxInvoiceThroughPosting(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	body := w.taxedBill(v, "INV-1")

	draft := decodeInto[apBillTax](t, apBills.mustCreate(t, w.srv.URL, w.admin, withTaxInvoice(body, taxInvoiceNumber, "2026-03-11")))

	if draft.TaxInvoice == nil || draft.TaxInvoice.Number != taxInvoiceNumber || draft.TaxInvoice.Date != "2026-03-11" {
		t.Fatalf("tax invoice = %+v, want %s of 2026-03-11", draft.TaxInvoice, taxInvoiceNumber)
	}
	if draft.TaxInvoice.RecordedBy.Email != "admin@jsm.co.id" || draft.TaxInvoice.RecordedAt == "" {
		t.Errorf("recorded by %q at %q, want the administrator and a time", draft.TaxInvoice.RecordedBy.Email, draft.TaxInvoice.RecordedAt)
	}

	// Saving the Draf again with the same Faktur Pajak keeps who recorded it and when.
	same := withTaxInvoice(body, taxInvoiceNumber, "2026-03-11")
	same["version"] = draft.Version
	res := call(t, http.MethodPut, w.srv.URL+"/api/v1/ap-bills/"+draft.ID, same, w.admin)
	saved := decodeInto[apBillTax](t, res)
	if res.status != http.StatusOK || saved.TaxInvoice == nil || saved.TaxInvoice.RecordedAt != draft.TaxInvoice.RecordedAt {
		t.Fatalf("status %d, tax invoice %+v, want the record of %s kept", res.status, saved.TaxInvoice, draft.TaxInvoice.RecordedAt)
	}

	posted := decodeInto[apBillTax](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, saved.Version))
	if posted.Status != "POSTED" || posted.TaxInvoice == nil || posted.TaxInvoice.Number != taxInvoiceNumber {
		t.Errorf("posted = %s %+v, want the Faktur Pajak of the Draf", posted.Status, posted.TaxInvoice)
	}
}

func TestSavingAnAPBillDraftWithoutItsTaxInvoiceTakesItOff(t *testing.T) {
	w := newWorld(t)
	body := w.taxedBill(w.pkpVendor(t), "INV-1")
	draft := decodeInto[apBillTax](t, apBills.mustCreate(t, w.srv.URL, w.admin, withTaxInvoice(body, taxInvoiceNumber, "2026-03-11")))

	plain := maps.Clone(body)
	plain["version"] = draft.Version
	res := call(t, http.MethodPut, w.srv.URL+"/api/v1/ap-bills/"+draft.ID, plain, w.admin)

	if got := decodeInto[apBillTax](t, res); res.status != http.StatusOK || got.TaxInvoice != nil {
		t.Errorf("status %d, tax invoice %+v, want none", res.status, got.TaxInvoice)
	}
}

func TestAnAPBillDraftRefusesATaxInvoiceThatIsHalfMalformedOrTaken(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	apBills.mustCreate(t, w.srv.URL, w.admin, withTaxInvoice(w.taxedBill(v, "INV-0"), otherTaxInvoiceNumber, "2026-03-11"))

	for _, tc := range []struct {
		name string
		body map[string]any
		want string
	}{
		{"number without date", withTaxInvoice(w.taxedBill(v, "INV-1"), taxInvoiceNumber, ""), "tax_invoice_date: wajib diisi"},
		{"date without number", withTaxInvoice(w.taxedBill(v, "INV-1"), "", "2026-03-11"), "tax_invoice_number: wajib diisi"},
		{"16 digits", withTaxInvoice(w.taxedBill(v, "INV-1"), "0400260000001234", "2026-03-11"), "tax_invoice_number: harus 17 digit angka"},
		{"on another draft", withTaxInvoice(w.taxedBill(v, "INV-1"), otherTaxInvoiceNumber, "2026-03-11"), "tax_invoice_number: sudah dicatat pada dokumen Pembelian lain"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.body["tax_invoice_date"] == "" {
				delete(tc.body, "tax_invoice_date")
			}
			wantRefusal(t, apBills.create(t, w.srv.URL, w.admin, tc.body), tc.want)
		})
	}
}

// A Faktur Pajak may levy no PPN (kode 07 and 08), so, as on a Faktur Penjualan, a bill without PPN
// takes one; it only never waits for one.
func TestAnAPBillWithoutPPNTakesATaxInvoiceOnItsDraftAndOncePosted(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	untaxed := func(number string) map[string]any {
		return apBillBody(v, number, "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000000", nil))
	}

	draft := decodeInto[apBillTax](t, apBills.mustCreate(t, w.srv.URL, w.admin, withTaxInvoice(untaxed("INV-1"), taxInvoiceNumber, "2026-03-11")))
	posted := w.postedAPBill(t, untaxed("INV-2"))
	recorded := w.recordedAPBillTaxInvoice(t, posted.ID, otherTaxInvoiceNumber, "2026-03-12")

	if draft.TaxInvoice == nil || recorded.TaxInvoice == nil {
		t.Errorf("draft %+v, posted %+v, want both held", draft.TaxInvoice, recorded.TaxInvoice)
	}
}

func TestATaxInvoiceIsRecordedOnAPostedAPBillAndReplacedWithoutJournallingOrChangingIt(t *testing.T) {
	w := newWorld(t)
	posted := w.postedAPBill(t, w.taxedBill(w.pkpVendor(t), "INV-1"))
	const march = "date_from=2026-03-01&date_to=2026-03-31"
	before := mustTrialBalance(t, w.srv.URL, w.admin, march)

	got := w.recordedAPBillTaxInvoice(t, posted.ID, taxInvoiceNumber, "2026-03-12")

	if got.TaxInvoice == nil || got.TaxInvoice.Number != taxInvoiceNumber || got.TaxInvoice.Date != "2026-03-12" {
		t.Fatalf("tax invoice = %+v, want %s of 2026-03-12", got.TaxInvoice, taxInvoiceNumber)
	}
	if got.Status != "POSTED" || got.Version != posted.Version || got.Trail.UpdatedAt != posted.Trail.UpdatedAt {
		t.Errorf("status %s version %d updated %s, want the bill as posted: recording is a tax note", got.Status, got.Version, got.Trail.UpdatedAt)
	}
	if after := mustTrialBalance(t, w.srv.URL, w.admin, march); after.Totals != before.Totals || len(after.Rows) != len(before.Rows) {
		t.Errorf("trial balance moved from %+v to %+v: recording must not journal", before.Totals, after.Totals)
	}

	w.recordedAPBillTaxInvoice(t, posted.ID, otherTaxInvoiceNumber, "2026-03-20")
	if read := w.readAPBillTax(t, posted.ID); read.TaxInvoice == nil || read.TaxInvoice.Number != otherTaxInvoiceNumber || read.TaxInvoice.Date != "2026-03-20" {
		t.Errorf("read back after replacing: %+v, want %s of 2026-03-20", read.TaxInvoice, otherTaxInvoiceNumber)
	}
}

func TestRecordingATaxInvoiceOnAnAPBillIsRefusedPerField(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	posted := w.postedAPBill(t, w.taxedBill(v, "INV-1"))
	other := w.postedAPBill(t, w.taxedBill(v, "INV-2"))
	w.recordedAPBillTaxInvoice(t, other.ID, otherTaxInvoiceNumber, "2026-03-14")

	for _, tc := range []struct{ name, id, number, date, want string }{
		{"on another bill", posted.ID, otherTaxInvoiceNumber, "2026-03-12", "number: sudah dicatat pada dokumen Pembelian lain"},
		{"separators", posted.ID, "040.00.26.00000012345", "2026-03-12", "number: harus 17 digit angka"},
		{"blank number", posted.ID, "  ", "2026-03-12", "number: wajib diisi"},
		{"no date", posted.ID, taxInvoiceNumber, "", "date: wajib diisi"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wantRefusal(t, recordAPBillTaxInvoice(t, w.srv.URL, w.admin, tc.id, tc.number, tc.date), tc.want)
		})
	}
	if got := w.readAPBillTax(t, posted.ID); got.TaxInvoice != nil {
		t.Errorf("a refused record left %+v on the bill", got.TaxInvoice)
	}
}

func TestOnlyAPostedAPBillTakesARecordedTaxInvoiceAndAVoidedOneReleasesItsNumber(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	const notPosted = "status: hanya Tagihan Vendor yang Diposting yang dapat dicatat Faktur Pajaknya"
	draft := w.createAPBill(t, w.taxedBill(v, "INV-1"))
	wantRefusal(t, recordAPBillTaxInvoice(t, w.srv.URL, w.admin, draft.ID, taxInvoiceNumber, "2026-03-12"), notPosted)
	submitted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	wantRefusal(t, recordAPBillTaxInvoice(t, w.srv.URL, w.admin, submitted.ID, taxInvoiceNumber, "2026-03-12"), notPosted)
	posted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	w.recordedAPBillTaxInvoice(t, posted.ID, taxInvoiceNumber, "2026-03-12")

	apBills.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-31", "Salah catat")

	wantRefusal(t, recordAPBillTaxInvoice(t, w.srv.URL, w.admin, posted.ID, otherTaxInvoiceNumber, "2026-03-12"), notPosted)
	if got := w.readAPBillTax(t, posted.ID); got.TaxInvoice == nil || got.TaxInvoice.Number != taxInvoiceNumber {
		t.Errorf("voided bill: %+v, want its record kept", got.TaxInvoice)
	}
	apBills.mustCreate(t, w.srv.URL, w.admin, withTaxInvoice(w.taxedBill(v, "INV-2"), taxInvoiceNumber, "2026-03-12"))
	if res := recordAPBillTaxInvoice(t, w.srv.URL, w.admin, "019a0000-0000-7000-8000-000000000000", taxInvoiceNumber, "2026-03-12"); res.status != http.StatusNotFound {
		t.Errorf("unknown bill: status %d, want 404", res.status)
	}
}

func TestRecordingAnAPBillTaxInvoiceNeedsItsOwnPermission(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "akuntan@jsm.co.id", map[string][]string{"Akuntan Uji": {"ap_bill.read", "ap_bill.create", "ap_bill.post"}})
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"ap_bill.read", "vendor_tax_invoice.update"}})
	posted := w.postedAPBill(t, w.taxedBill(w.pkpVendor(t), "INV-1"))

	if res := recordAPBillTaxInvoice(t, w.srv.URL, loginAs(t, w.srv.URL, "akuntan@jsm.co.id"), posted.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusForbidden {
		t.Errorf("without vendor_tax_invoice.update: status %d body %s, want 403", res.status, res.body)
	}
	if res := recordAPBillTaxInvoice(t, w.srv.URL, nil, posted.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusUnauthorized {
		t.Errorf("without a Session: status %d, want 401", res.status)
	}
	if res := recordAPBillTaxInvoice(t, w.srv.URL, loginAs(t, w.srv.URL, "pajak@jsm.co.id"), posted.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusOK {
		t.Errorf("tax staff: status %d body %s, want 200", res.status, res.body)
	}
}

func TestTheAPBillListMarksAndFiltersTheBillsAwaitingATaxInvoice(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	waiting := w.postedAPBill(t, w.taxedBill(v, "WAITING"))
	recorded := w.postedAPBill(t, w.taxedBill(v, "RECORDED"))
	w.recordedAPBillTaxInvoice(t, recorded.ID, taxInvoiceNumber, "2026-03-12")
	untaxed := w.postedAPBill(t, apBillBody(v, "UNTAXED", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000000", nil)))
	voided := w.postedAPBill(t, w.taxedBill(v, "VOIDED"))
	apBills.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-31", "Salah catat")
	drafted := w.createAPBill(t, w.taxedBill(v, "DRAFTED"))

	type row struct {
		ID                 string  `json:"id"`
		TaxInvoiceNumber   *string `json:"tax_invoice_number"`
		AwaitingTaxInvoice *bool   `json:"awaiting_tax_invoice"`
	}
	list := func(query string) []row {
		res := call(t, http.MethodGet, w.srv.URL+"/api/v1/ap-bills"+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []row `json:"items"`
			Total int   `json:"total"`
		}](t, res)
		if page.Total != len(page.Items) {
			t.Errorf("list%s: total %d for %d rows", query, page.Total, len(page.Items))
		}
		return page.Items
	}
	ids := func(rows []row) []string {
		out := []string{}
		for _, r := range rows {
			out = append(out, r.ID)
		}
		slices.Sort(out)
		return out
	}

	awaiting := map[string]bool{}
	for _, r := range list("") {
		if r.AwaitingTaxInvoice == nil {
			t.Fatalf("row %s has no awaiting_tax_invoice", r.ID)
		}
		awaiting[r.ID] = *r.AwaitingTaxInvoice
	}
	want := map[string]bool{waiting.ID: true, recorded.ID: false, untaxed.ID: false, voided.ID: false, drafted.ID: false}
	if !maps.Equal(awaiting, want) {
		t.Errorf("awaiting = %v, want %v", awaiting, want)
	}
	if got := ids(list("?tax_invoice_recorded=false")); !slices.Equal(got, []string{waiting.ID}) {
		t.Errorf("not recorded = %v, want only %s", got, waiting.ID)
	}
	done := list("?tax_invoice_recorded=true")
	if len(done) != 1 || done[0].ID != recorded.ID || done[0].TaxInvoiceNumber == nil || *done[0].TaxInvoiceNumber != taxInvoiceNumber {
		t.Errorf("recorded = %+v, want only %s with its number", done, recorded.ID)
	}
}
