package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
)

type invoiceHandover struct {
	ID       string `json:"id"`
	Number   string `json:"number"`
	Status   string `json:"status"`
	Customer struct {
		Code string `json:"code"`
		Name string `json:"name"`
	} `json:"customer"`
	BillingAddress string   `json:"billing_address"`
	Enclosures     []string `json:"enclosures"`
	Other          *string  `json:"other_enclosures"`
	Receipt        *struct {
		RecipientName string `json:"recipient_name"`
		ReceivedDate  string `json:"received_date"`
		RecordedBy    struct {
			Email string `json:"email"`
		} `json:"recorded_by"`
	} `json:"receipt"`
	Cancellation *struct {
		Reason string `json:"reason"`
	} `json:"cancellation"`
	Invoices []struct {
		ID               string  `json:"id"`
		Kind             string  `json:"kind"`
		Number           string  `json:"number"`
		Status           string  `json:"status"`
		TaxInvoiceNumber *string `json:"tax_invoice_number"`
		Total            string  `json:"total"`
	} `json:"invoices"`
	Total     string `json:"total"`
	Version   int    `json:"version"`
	CreatedBy struct {
		Email string `json:"email"`
	} `json:"created_by"`
}

const handoversURL = "/api/v1/invoice-handovers"

// marchClock is a day after the handovers of these tests, so a receipt up to it is not in the future.
func marchClock() apptest.Option {
	return apptest.WithClock(func() time.Time { return time.Date(2026, 3, 20, 3, 0, 0, 0, time.UTC) })
}

func (w world) handoverBody(date string, invoiceIDs ...string) map[string]any {
	if invoiceIDs == nil {
		invoiceIDs = []string{}
	}
	return map[string]any{
		"customer_id": w.sinar.ID, "handover_date": date, "invoice_ids": invoiceIDs, "enclosures": []string{},
	}
}

func createHandover(t *testing.T, s served, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPost, s.srv.URL+handoversURL, body, cookie)
}

func mustCreateHandover(t *testing.T, s served, body map[string]any) invoiceHandover {
	t.Helper()
	res := createHandover(t, s, s.admin, body)
	if res.status != http.StatusCreated {
		t.Fatalf("create handover: status %d, want 201; body %s", res.status, res.body)
	}
	return decodeInto[invoiceHandover](t, res)
}

func getHandover(t *testing.T, s served, id string) invoiceHandover {
	t.Helper()
	res := call(t, http.MethodGet, s.srv.URL+handoversURL+"/"+id, nil, s.admin)
	if res.status != http.StatusOK {
		t.Fatalf("get handover %s: status %d, want 200; body %s", id, res.status, res.body)
	}
	return decodeInto[invoiceHandover](t, res)
}

func recordReceipt(t *testing.T, s served, cookie *http.Cookie, h invoiceHandover, recipient, date string) response {
	t.Helper()
	return call(t, http.MethodPost, s.srv.URL+handoversURL+"/"+h.ID+"/receipt",
		map[string]any{"recipient_name": recipient, "received_date": date, "version": h.Version}, cookie)
}

func cancelHandover(t *testing.T, s served, cookie *http.Cookie, h invoiceHandover, reason string) response {
	t.Helper()
	return call(t, http.MethodPost, s.srv.URL+handoversURL+"/"+h.ID+"/cancel",
		map[string]any{"reason": reason, "version": h.Version}, cookie)
}

func mustHandover(t *testing.T, res response) invoiceHandover {
	t.Helper()
	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", res.status, res.body)
	}
	return decodeInto[invoiceHandover](t, res)
}

// refusedOn fails unless res is a 422 whose field says something holding message.
func refusedOn(t *testing.T, res response, field, message string) {
	t.Helper()
	if res.status != http.StatusUnprocessableEntity {
		t.Fatalf("status %d, want 422 on %s; body %s", res.status, field, res.body)
	}
	if got := res.fieldMessage(t, field); !strings.Contains(got, message) {
		t.Errorf("%s = %q, want it to hold %q", field, got, message)
	}
}

func TestAnInvoiceHandoverListsTwoInvoicesNumberedByMonthAndTouchesNeitherTheLedgerNorTheInvoices(t *testing.T) {
	w := newWorld(t, marchClock())
	first := postedServices(t, w.srv.URL, w.admin, w)
	second := w.secondPostedInvoice(t)
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, first.ID, taxInvoiceNumber, "2026-03-12")
	const march = "date_from=2026-03-01&date_to=2026-03-31"
	before := mustTrialBalance(t, w.srv.URL, w.admin, march)
	invoiceBefore := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/"+first.ID, nil, w.admin).body

	body := w.handoverBody("2026-03-12", second, first.ID)
	body["enclosures"] = []string{"RECEIPT", "INVOICE"}
	body["other_enclosures"] = "  Rekap jam kerja  "
	got := mustCreateHandover(t, w.served, body)

	if got.Number != "TTF/2026/03/0001" || got.Status != "AWAITING" || got.Version != 1 {
		t.Errorf("number %s status %s version %d, want TTF/2026/03/0001 AWAITING 1", got.Number, got.Status, got.Version)
	}
	if got.Customer.Name != w.sinar.Name || got.BillingAddress != w.sinar.BillingAddress || got.CreatedBy.Email != "admin@jsm.co.id" {
		t.Errorf("customer %q at %q by %q", got.Customer.Name, got.BillingAddress, got.CreatedBy.Email)
	}
	if !slices.Equal(got.Enclosures, []string{"INVOICE", "RECEIPT"}) || valueOf(got.Other) != "Rekap jam kerja" {
		t.Errorf("enclosures %v and %q", got.Enclosures, valueOf(got.Other))
	}
	// In the order of the invoice dates, each with its own Total; the Total adds them.
	if len(got.Invoices) != 2 || got.Invoices[0].ID != first.ID || got.Invoices[1].ID != second {
		t.Fatalf("invoices = %+v", got.Invoices)
	}
	if got.Invoices[0].Total != "13320000" || got.Total != "14430000" || valueOf(got.Invoices[0].TaxInvoiceNumber) != taxInvoiceNumber {
		t.Errorf("first invoice %s, total %s, faktur pajak %s", got.Invoices[0].Total, got.Total, valueOf(got.Invoices[0].TaxInvoiceNumber))
	}
	if after := mustTrialBalance(t, w.srv.URL, w.admin, march); after.Totals != before.Totals {
		t.Errorf("trial balance %+v, was %+v", after.Totals, before.Totals)
	}
	if after := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/"+first.ID, nil, w.admin).body; string(after) != string(invoiceBefore) {
		t.Errorf("invoice changed:\n%s\nwas:\n%s", after, invoiceBefore)
	}

	third := w.secondPostedInvoice(t)
	fourth := w.secondPostedInvoice(t)
	if next := mustCreateHandover(t, w.served, w.handoverBody("2026-03-31", third)); next.Number != "TTF/2026/03/0002" {
		t.Errorf("second of March = %s", next.Number)
	}
	if april := mustCreateHandover(t, w.served, w.handoverBody("2026-04-01", fourth)); april.Number != "TTF/2026/04/0001" {
		t.Errorf("first of April = %s", april.Number)
	}
}

func TestAnInvoiceHandoverTakesOnlyPostedInvoicesOfItsCustomerThatNoOtherHolds(t *testing.T) {
	w := newWorld(t, marchClock())
	posted := postedServices(t, w.srv.URL, w.admin, w)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin,
		w.invoiceBody("2026-03-11", "2026-04-10", invoiceLine(w.jasa, "1", "1000000", &w.ppn))))
	voided := w.secondPostedInvoice(t)
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, voided, 3, "2026-03-11", "Salah harga")
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("LAIN"))

	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-12")), "invoice_ids", "minimal satu")
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-12", posted.ID, posted.ID)), "invoice_ids", "sekali")
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-12", draft.ID)), "invoice_ids", "belum Diposting")
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-12", voided)), "invoice_ids", "di-Void")
	// The form shows one message per field, so it names every refused invoice.
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-12", draft.ID, voided)), "invoice_ids",
		"belum Diposting atau sudah di-Void; ")
	foreign := w.handoverBody("2026-03-12", posted.ID)
	foreign["customer_id"] = other.ID
	refusedOn(t, createHandover(t, w.served, w.admin, foreign), "invoice_ids", "bukan milik Pelanggan ini")
	unnamed := w.handoverBody("2026-03-12", posted.ID)
	unnamed["customer_id"], unnamed["handover_date"] = "00000000-0000-0000-0000-000000000000", "0001-01-01"
	res := createHandover(t, w.served, w.admin, unnamed)
	refusedOn(t, res, "customer_id", "wajib")
	refusedOn(t, res, "handover_date", "wajib")

	// A refused create takes no number.
	first := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", posted.ID))
	if first.Number != "TTF/2026/03/0001" {
		t.Errorf("number = %s", first.Number)
	}
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-13", posted.ID)), "invoice_ids",
		"INV/2026/03/0001 sudah ada di Tanda Terima TTF/2026/03/0001")

	// Cancelling needs a reason and frees the invoice.
	refusedOn(t, cancelHandover(t, w.served, w.admin, first, "  "), "reason", "wajib")
	cancelled := mustHandover(t, cancelHandover(t, w.served, w.admin, first, "Salah faktur"))
	if cancelled.Status != "CANCELLED" || cancelled.Cancellation.Reason != "Salah faktur" || len(cancelled.Invoices) != 1 {
		t.Errorf("cancelled = %+v", cancelled)
	}
	again := mustCreateHandover(t, w.served, w.handoverBody("2026-03-13", posted.ID))
	if again.Number != "TTF/2026/03/0002" {
		t.Errorf("number = %s", again.Number)
	}
	refusedOn(t, cancelHandover(t, w.served, w.admin, cancelled, "Lagi"), "status", "dibatalkan")
	refusedOn(t, recordReceipt(t, w.served, w.admin, cancelled, "Budi", "2026-03-13"), "status", "dibatalkan")
}

func TestTheReceiptOfAnInvoiceHandoverIsDatedFromTheHandoverToTodayAndMayBeCorrected(t *testing.T) {
	w := newWorld(t, marchClock())
	handover := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", postedServices(t, w.srv.URL, w.admin, w).ID))

	res := recordReceipt(t, w.served, w.admin, handover, " ", "2026-03-11")
	refusedOn(t, res, "recipient_name", "wajib")
	refusedOn(t, res, "received_date", "lebih awal")
	// The clock reads 20 March in Jakarta.
	refusedOn(t, recordReceipt(t, w.served, w.admin, handover, "Budi", "2026-03-21"), "received_date", "masa depan")

	received := mustHandover(t, recordReceipt(t, w.served, w.admin, handover, " Budi ", "2026-03-12"))
	if received.Status != "RECEIVED" || received.Receipt.RecipientName != "Budi" || received.Receipt.ReceivedDate != "2026-03-12" ||
		received.Receipt.RecordedBy.Email != "admin@jsm.co.id" || received.Version != 2 {
		t.Errorf("received = %s %+v v%d", received.Status, received.Receipt, received.Version)
	}
	if stale := recordReceipt(t, w.served, w.admin, handover, "Sari", "2026-03-20"); stale.status != http.StatusConflict {
		t.Errorf("stale version: status %d, want 409; body %s", stale.status, stale.body)
	}
	corrected := mustHandover(t, recordReceipt(t, w.served, w.admin, received, "Sari", "2026-03-20"))
	if corrected.Receipt.RecipientName != "Sari" || corrected.Receipt.ReceivedDate != "2026-03-20" {
		t.Errorf("corrected = %+v", corrected.Receipt)
	}
	if stale := cancelHandover(t, w.served, w.admin, received, "Salah"); stale.status != http.StatusConflict {
		t.Errorf("stale cancel: status %d, want 409; body %s", stale.status, stale.body)
	}
	// A received handover is cancelled too, and keeps who had received it.
	cancelled := mustHandover(t, cancelHandover(t, w.served, w.admin, corrected, "Tertukar"))
	if cancelled.Status != "CANCELLED" || cancelled.Receipt == nil || cancelled.Receipt.RecipientName != "Sari" {
		t.Errorf("cancelled = %s %+v", cancelled.Status, cancelled.Receipt)
	}
}

func TestAnInvoiceHandoverMarksAnInvoiceVoidedSinceAndLeavesItOutOfTheTotal(t *testing.T) {
	w := newWorld(t, marchClock())
	first := postedServices(t, w.srv.URL, w.admin, w)
	second := w.secondPostedInvoice(t)
	handover := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", first.ID, second))

	salesInvoices.mustVoid(t, w.srv.URL, w.admin, second, 3, "2026-03-13", "Salah harga")

	got := getHandover(t, w.served, handover.ID)
	if got.Invoices[1].Status != "VOIDED" || got.Total != "13320000" || got.Invoices[1].Total != "1110000" {
		t.Errorf("voided line %s %s, total %s", got.Invoices[1].Status, got.Invoices[1].Total, got.Total)
	}
	res := call(t, http.MethodGet, w.srv.URL+handoversURL, nil, w.admin)
	if page := decodeInto[handoverPage](t, res); page.Total != 1 || page.Items[0].Total != "13320000" {
		t.Errorf("list = %s", res.body)
	}
}

type handoverOptions struct {
	Customers []struct {
		Code string `json:"code"`
	} `json:"customers"`
	Invoices []struct {
		ID string `json:"id"`
	} `json:"invoices"`
}

type handoverPage struct {
	Items []struct {
		Number       string  `json:"number"`
		Status       string  `json:"status"`
		ReceivedDate *string `json:"received_date"`
		Total        string  `json:"total"`
	} `json:"items"`
	Total int `json:"total"`
}

func TestTheInvoiceHandoverListFiltersAndTheFormOffersTheInvoicesNoneHolds(t *testing.T) {
	w := newWorld(t, marchClock())
	first := postedServices(t, w.srv.URL, w.admin, w)
	second := w.secondPostedInvoice(t)
	third := w.secondPostedInvoice(t)
	older := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", first.ID))
	mustHandover(t, recordReceipt(t, w.served, w.admin, older, "Budi", "2026-03-13"))
	mustCreateHandover(t, w.served, w.handoverBody("2026-04-01", second))

	numbers := func(query string) string {
		t.Helper()
		res := call(t, http.MethodGet, w.srv.URL+handoversURL+"?"+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list %s: status %d; body %s", query, res.status, res.body)
		}
		var out []string
		for _, item := range decodeInto[handoverPage](t, res).Items {
			out = append(out, item.Number+" "+item.Status+" "+valueOf(item.ReceivedDate))
		}
		return strings.Join(out, "; ")
	}
	const march, april = "TTF/2026/03/0001 RECEIVED 2026-03-13", "TTF/2026/04/0001 AWAITING -"
	for query, want := range map[string]string{
		"":                                      april + "; " + march,
		"search=04/":                            april,
		"status=RECEIVED":                       march,
		"date_from=2026-03-13":                  april,
		"date_to=2026-03-31":                    march,
		"sales_invoice_id=" + first.ID:          march,
		"sales_invoice_id=" + third:             "",
		"customer_id=" + w.sinar.ID + "&page=2": "",
	} {
		if got := numbers(query); got != want {
			t.Errorf("list %q = %q, want %q", query, got, want)
		}
	}

	// A Customer made inactive is still offered the invoices it was billed.
	if res := updateCustomer(t, w.srv.URL, w.admin, w.sinar.ID, map[string]any{
		"name": w.sinar.Name, "billing_address": w.sinar.BillingAddress, "payment_term_id": w.sinar.PaymentTerm.ID,
		"is_active": false, "version": w.sinar.Version,
	}); res.status != http.StatusOK {
		t.Fatalf("deactivate: status %d; body %s", res.status, res.body)
	}
	options := decodeInto[handoverOptions](t, call(t, http.MethodGet, w.srv.URL+handoversURL+"/form-options?customer_id="+w.sinar.ID, nil, w.admin))
	if len(options.Customers) != 1 || options.Customers[0].Code != "SINAR" || len(options.Invoices) != 1 || options.Invoices[0].ID != third {
		t.Errorf("form options = %+v", options)
	}
	mustCreateHandover(t, w.served, w.handoverBody("2026-04-02", third))
}

func TestEachInvoiceHandoverActionNeedsItsPermission(t *testing.T) {
	w := newWorld(t, marchClock())
	invoice := postedServices(t, w.srv.URL, w.admin, w)
	handover := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", invoice.ID))
	spare := w.secondPostedInvoice(t)
	grantUser(t, w.Pool, "baca@jsm.co.id", map[string][]string{"PEMBACA": {"invoice_handover.read"}})
	reader := loginAs(t, w.srv.URL, "baca@jsm.co.id")

	denied := map[string]response{
		"create":  createHandover(t, w.served, reader, w.handoverBody("2026-03-12", spare)),
		"receipt": recordReceipt(t, w.served, reader, handover, "Budi", "2026-03-12"),
		"cancel":  cancelHandover(t, w.served, reader, handover, "Salah"),
	}
	for action, res := range denied {
		if res.status != http.StatusForbidden {
			t.Errorf("%s: status %d, want 403; body %s", action, res.status, res.body)
		}
	}
	if res := call(t, http.MethodGet, w.srv.URL+handoversURL+"/"+handover.ID, nil, reader); res.status != http.StatusOK {
		t.Errorf("read: status %d, want 200; body %s", res.status, res.body)
	}
}

func TestAnInvoiceHandoverOfAVATCollectorListsWhatItTransfers(t *testing.T) {
	w := newWorld(t, marchClock())
	invoice := w.collectorsInvoice(t, "100000000")

	handover := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", invoice.ID))

	if handover.Total != "100000000" || handover.Invoices[0].Total != "100000000" {
		t.Errorf("total %s invoice %s, want the Tagihan bersih 100000000 without the collected PPN",
			handover.Total, handover.Invoices[0].Total)
	}
}
