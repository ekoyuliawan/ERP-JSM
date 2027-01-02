package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

const withholdingCertificates = "/api/v1/withholding-certificates"

type withholdingCertificate struct {
	ID              string `json:"id"`
	Customer        ref    `json:"customer"`
	CustomerPayment struct {
		ID     string `json:"id"`
		Number string `json:"number"`
	} `json:"customer_payment"`
	Invoice struct {
		Kind   string `json:"kind"`
		ID     string `json:"id"`
		Number string `json:"number"`
	} `json:"invoice"`
	Amount       string  `json:"amount"`
	WithheldDate string  `json:"withheld_date"`
	Status       string  `json:"status"`
	Number       *string `json:"number"`
	ReceivedDate *string `json:"received_date"`
	// PreviousNumbers are the Bukti Potong numbers a correction replaced, oldest first.
	PreviousNumbers []struct {
		Number       string `json:"number"`
		ReceivedDate string `json:"received_date"`
	} `json:"previous_numbers"`
}

// summary renders c as "payment invoice amount status number" so a list compares at once.
func (c withholdingCertificate) summary() string {
	return strings.Join([]string{c.CustomerPayment.Number, c.Invoice.Number, c.Amount, c.Status, valueOf(c.Number)}, " ")
}

func summaries(items []withholdingCertificate) string {
	out := ""
	for _, c := range items {
		out += c.summary() + "; "
	}
	return out
}

// certificates lists the Bukti Potong matching query, a url-encoded filter or "".
func (w world) certificates(t *testing.T, query url.Values) []withholdingCertificate {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"?"+query.Encode(), nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("list withholding certificates %v: status %d, want 200; body %s", query, res.status, res.body)
	}
	return decodeInto[struct {
		Items []withholdingCertificate `json:"items"`
	}](t, res).Items
}

func TestPostingACustomerPaymentMakesOnePendingCertificatePerPPh23AllocationAndVoidingItRemovesThem(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	withheld := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	untouched := w.postedPlainInvoice(t, "2026-03-11", "4000000")
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "3000000", "60000"))

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "15740000",
		withPPh23(invoiceAllocation(withheld, "9800000"), "200000"),
		invoiceAllocation(untouched, "4000000"),
		withPPh23(paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "1940000"), "60000"))))
	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Fatalf("certificates of a draft = %s, want none", summaries(got))
	}
	submitted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Fatalf("certificates of a submitted payment = %s, want none until it is posted", summaries(got))
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))

	number := valueOf(posted.Number)
	want := number + " " + valueOf(withheld.Number) + " 200000 PENDING -; " + number + " FP/2025/0117 60000 PENDING -; "
	got := w.certificates(t, url.Values{})
	if summaries(got) != want {
		t.Fatalf("certificates = %q, want %q: one PENDING per allocation that withheld PPh 23", summaries(got), want)
	}
	if c := got[0]; c.Customer.Code != "SINAR" || c.WithheldDate != "2026-03-31" || c.Invoice.Kind != "SALES_INVOICE" || c.CustomerPayment.ID != posted.ID || c.ReceivedDate != nil {
		t.Errorf("first certificate = %+v, want SINAR's of the payment dated 2026-03-31 for a Sales Invoice, not yet received", c)
	}
	if c := got[1]; c.Invoice.Kind != "OPENING_RECEIVABLE" {
		t.Errorf("second certificate kind = %s, want OPENING_RECEIVABLE", c.Invoice.Kind)
	}

	if got := w.certificateTotal(t, ""); got != "260000" {
		t.Errorf("total PPh 23 = %s, want 260000", got)
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah input")
	if got := w.certificateTotal(t, ""); got != "0" {
		t.Errorf("total PPh 23 after the void = %s, want 0", got)
	}
	if got := w.certificates(t, url.Values{}); len(got) != 0 {
		t.Errorf("certificates after the void = %s, want none: the PENDING ones go with the payment", summaries(got))
	}
}

// certificateTotal is the PPh 23 the list adds up over every page of what `query` finds.
func (w world) certificateTotal(t *testing.T, query string) string {
	t.Helper()
	return decodeInto[struct {
		TotalAmount string `json:"total_amount"`
	}](t, w.mustOK(t, call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"?"+query, nil, w.admin))).TotalAmount
}

func (w world) receiveCertificates(t *testing.T, cookie *http.Cookie, number, date string, certificates ...withholdingCertificate) response {
	t.Helper()
	ids := make([]string, 0, len(certificates))
	for _, c := range certificates {
		ids = append(ids, c.ID)
	}
	return call(t, http.MethodPost, w.srv.URL+withholdingCertificates+"/receive",
		map[string]any{"certificate_ids": ids, "number": number, "received_date": date}, cookie)
}

func (w world) cancelReceipt(t *testing.T, cookie *http.Cookie, certificates ...withholdingCertificate) response {
	t.Helper()
	ids := make([]string, 0, len(certificates))
	for _, c := range certificates {
		ids = append(ids, c.ID)
	}
	return call(t, http.MethodPost, w.srv.URL+withholdingCertificates+"/cancel-receipt", map[string]any{"certificate_ids": ids}, cookie)
}

// certificatesAreRejected wants res refused as VALIDATION_FAILED on certificate_ids, with the
// message naming what, and the certificates as they were.
func certificatesAreRejected(t *testing.T, res response, field, what string) {
	t.Helper()
	if got := res.invalidFields(t); len(got) != 1 || got[0] != field {
		t.Fatalf("invalid fields = %v, want [%s]; body %s", got, field, res.body)
	}
	if message := res.postingMessage(t, field); !strings.Contains(message, what) {
		t.Errorf("message of %s = %q, want it to say %q", field, message, what)
	}
}

func TestACustomerHandsOverOneBuktiPotongForSeveralCertificatesAndItsReceiptCanBeCancelled(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	first := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	second := w.postedPlainInvoice(t, "2026-03-11", "5000000")
	otherDraft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": other.ID, "invoice_date": "2026-03-10", "due_date": "2026-04-09",
		"ppn_collected_by_customer": false,
		"lines":                     []map[string]any{invoiceLine(w.jasa, "1", "3000000", nil)},
	}))
	otherInvoice := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, otherDraft.ID, otherDraft.Version))
	post := func(c customer, date, cash string, allocations ...map[string]any) customerPayment {
		draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(c, bank, date, cash, allocations...)))
		return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	}
	payment := post(w.sinar, "2026-03-31", "14500000",
		withPPh23(invoiceAllocation(first, "9800000"), "200000"), withPPh23(invoiceAllocation(second, "4700000"), "300000"))
	otherPayment := post(other, "2026-03-31", "2940000", withPPh23(invoiceAllocation(otherInvoice, "2940000"), "60000"))
	pending := w.certificates(t, url.Values{"customer_id": {w.sinar.ID}})
	foreign := w.certificates(t, url.Values{"customer_id": {other.ID}})
	if len(pending) != 2 || len(foreign) != 1 {
		t.Fatalf("certificates = %d of SINAR, %d of DUA, want 2 and 1", len(pending), len(foreign))
	}

	certificatesAreRejected(t, w.receiveCertificates(t, w.admin, "BP-1", "2026-04-15", pending[0], foreign[0]), "certificate_ids", "satu Pelanggan")
	certificatesAreRejected(t, w.receiveCertificates(t, w.admin, "  ", "2026-04-15", pending[0]), "number", "wajib")
	if got := w.certificates(t, url.Values{"status": {"RECEIVED"}}); len(got) != 0 {
		t.Fatalf("received after refusals = %s, want none: a refused receipt changes nothing", summaries(got))
	}

	received := decodeInto[struct {
		Items []withholdingCertificate `json:"items"`
	}](t, w.mustOK(t, w.receiveCertificates(t, w.admin, " BP-2026/0042 ", "2026-04-15", pending[0], pending[1]))).Items
	for _, c := range received {
		if c.Status != "RECEIVED" || valueOf(c.Number) != "BP-2026/0042" || valueOf(c.ReceivedDate) != "2026-04-15" {
			t.Errorf("certificate = %+v, want RECEIVED on BP-2026/0042 dated 2026-04-15: one number serves both", c)
		}
	}
	number := valueOf(payment.Number)
	if got, want := summaries(w.certificates(t, url.Values{"status": {"PENDING"}})), valueOf(otherPayment.Number)+" "+valueOf(otherInvoice.Number)+" 60000 PENDING -; "; got != want {
		t.Errorf("pending = %q, want %q", got, want)
	}
	certificatesAreRejected(t, w.receiveCertificates(t, w.admin, "BP-9", "2026-04-16", pending[0]), "certificate_ids", "belum diterima")

	customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, voidRefusal{
		date: "2026-04-20", reason: "Salah input", code: "WITHHOLDING_CERTIFICATE_RECEIVED", fields: []string{"withholding_certificates WITHHOLDING_CERTIFICATE_RECEIVED"},
	})
	res := customerPayments.void(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-04-20", "Salah input")
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, "BP-2026/0042") {
		t.Errorf("message = %q, want it to name Bukti Potong BP-2026/0042 of %s", message, number)
	}

	certificatesAreRejected(t, w.cancelReceipt(t, w.admin, pending[0], foreign[0]), "certificate_ids", "sudah diterima")
	cancelled := decodeInto[struct {
		Items []withholdingCertificate `json:"items"`
	}](t, w.mustOK(t, w.cancelReceipt(t, w.admin, pending[0], pending[1]))).Items
	for _, c := range cancelled {
		if c.Status != "PENDING" || c.Number != nil || c.ReceivedDate != nil {
			t.Errorf("certificate = %+v, want PENDING without number or date after the receipt is cancelled", c)
		}
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-04-20", "Salah input")
	if got, want := summaries(w.certificates(t, url.Values{})), valueOf(otherPayment.Number)+" "+valueOf(otherInvoice.Number)+" 60000 PENDING -; "; got != want {
		t.Errorf("certificates after the void = %q, want only DUA's %q", got, want)
	}
}

func (w world) mustOK(t *testing.T, res response) response {
	t.Helper()
	if res.status != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", res.status, res.body)
	}
	return res
}

// postedInvoiceOf posts an invoice of c's amount (no PPN) dated date, due 30 days on.
func (w world) postedInvoiceOf(t *testing.T, c customer, date, amount string) submittedInvoice {
	t.Helper()
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": c.ID, "invoice_date": date, "due_date": "2026-12-31",
		"ppn_collected_by_customer": false,
		"lines":                     []map[string]any{invoiceLine(w.jasa, "1", amount, nil)},
	}))
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// withheldOn posts a payment of c to bank on date that settles a new invoice of pph23 alone.
func (w world) withheldOn(t *testing.T, c customer, bank cashAccount, date, pph23 string) customerPayment {
	t.Helper()
	invoice := w.postedInvoiceOf(t, c, "2026-01-02", pph23)
	cash := "0"
	allocation := invoiceAllocation(invoice, cash)
	withPPh23(allocation, pph23)
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(c, bank, date, cash, allocation)))
	return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

type agingRow struct {
	Count     int    `json:"count"`
	Total     string `json:"total"`
	Age030    string `json:"age_0_30"`
	Age3160   string `json:"age_31_60"`
	Age6190   string `json:"age_61_90"`
	AgeOver90 string `json:"age_over_90"`
}

func (a agingRow) String() string {
	return strings.Join([]string{strconv.Itoa(a.Count), a.Total, a.Age030, a.Age3160, a.Age6190, a.AgeOver90}, "/")
}

func TestUnreceivedBuktiPotongAreAgedPerCustomerFromTheDayTheMoneyCameAndListedPerStatusCustomerAndDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	// Against 2026-04-15: 100 days, 31 days, 30 days and (DUA) 73 days; the fourth of SINAR's is
	// received and the fifth dated after the report date, so neither counts.
	w.withheldOn(t, w.sinar, bank, "2026-01-05", "100000")
	w.withheldOn(t, w.sinar, bank, "2026-03-15", "200000")
	w.withheldOn(t, w.sinar, bank, "2026-03-16", "400000")
	w.withheldOn(t, other, bank, "2026-02-01", "1600000")
	w.withheldOn(t, w.sinar, bank, "2026-05-01", "3200000")
	received := w.withheldOn(t, w.sinar, bank, "2026-03-01", "800000")
	all := w.certificates(t, url.Values{})
	for _, c := range all {
		if c.CustomerPayment.Number == valueOf(received.Number) {
			w.mustOK(t, w.receiveCertificates(t, w.admin, "BP-1", "2026-04-01", c))
		}
	}

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/reports/unreceived-withholding-certificates?as_of=2026-04-15", nil, w.admin)
	report := decodeInto[struct {
		AsOf     string `json:"as_of"`
		Currency struct {
			Code      string `json:"code"`
			MinorUnit int    `json:"minor_unit"`
		} `json:"currency"`
		Rows []struct {
			Customer ref      `json:"customer"`
			Aging    agingRow `json:"aging"`
		} `json:"rows"`
		Totals agingRow `json:"totals"`
	}](t, w.mustOK(t, res))
	got := ""
	for _, r := range report.Rows {
		got += r.Customer.Code + " " + r.Aging.String() + "; "
	}
	if want := "DUA 1/1600000/0/0/1600000/0; SINAR 3/700000/400000/200000/0/100000; "; got != want || report.AsOf != "2026-04-15" {
		t.Errorf("report rows = %q as of %s, want %q as of 2026-04-15 (count/total/0-30/31-60/61-90/over 90)", got, report.AsOf, want)
	}
	if report.Currency.Code != "IDR" || report.Currency.MinorUnit != 2 {
		t.Errorf("report currency = %+v, want the Base Currency IDR with 2 decimals", report.Currency)
	}
	if want := "4/2300000/400000/200000/1600000/100000"; report.Totals.String() != want {
		t.Errorf("report totals = %s, want %s", report.Totals, want)
	}
	if res := call(t, http.MethodGet, w.srv.URL+"/api/v1/reports/unreceived-withholding-certificates", nil, w.admin); res.status != http.StatusBadRequest {
		t.Errorf("report without as_of: status %d, want 400", res.status)
	}

	for query, want := range map[string]int{
		"status=PENDING": 5, "status=RECEIVED": 1, "customer_id=" + other.ID: 1,
		"date_from=2026-03-01&date_to=2026-03-16": 3, "date_from=2026-03-16": 2,
	} {
		values, _ := url.ParseQuery(query)
		if got := len(w.certificates(t, values)); got != want {
			t.Errorf("certificates for %s = %d, want %d", query, got, want)
		}
	}
	page := call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"?page_size=2&page=2", nil, w.admin)
	if p := decodeInto[struct {
		Items    []withholdingCertificate `json:"items"`
		Total    int                      `json:"total"`
		Currency struct {
			Code string `json:"code"`
		} `json:"currency"`
	}](t, w.mustOK(t, page)); p.Currency.Code != "IDR" || len(p.Items) != 2 || p.Total != 6 || p.Items[0].WithheldDate != "2026-03-01" {
		t.Errorf("second page of two = %d items of %d from %s, want 2 of 6 starting 2026-03-01: oldest receipt first", len(p.Items), p.Total, p.Items[0].WithheldDate)
	}
	// Over every page of what the filters leave, not the rows of this one.
	for query, want := range map[string]string{
		"page_size=2&page=2": "6300000", "status=PENDING&page_size=1": "5500000",
		"customer_id=" + other.ID: "1600000", "date_from=2026-03-01&date_to=2026-03-16": "1400000",
	} {
		if got := w.certificateTotal(t, query); got != want {
			t.Errorf("total PPh 23 of %s = %s, want %s", query, got, want)
		}
	}
	for _, query := range []string{"status=DONE", "date_from=2026-04-01&date_to=2026-03-01"} {
		if res := call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"?"+query, nil, w.admin); res.status != http.StatusUnprocessableEntity {
			t.Errorf("list with %s: status %d, want 422", query, res.status)
		}
	}
	options := decodeInto[struct {
		Customers []ref `json:"customers"`
	}](t, w.mustOK(t, call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"/filter-options", nil, w.admin)))
	if len(options.Customers) != 2 {
		t.Errorf("filter options = %+v, want both Customers", options.Customers)
	}
}

func TestUnreceivedBuktiPotongExportToExcelWithOneRowPerCustomerAndTheTotalPPh23(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	// Against 2026-04-15: 100 days, 31 days, 30 days and (DUA) 73 days; the last is dated after it.
	w.withheldOn(t, w.sinar, bank, "2026-01-05", "100000")
	w.withheldOn(t, w.sinar, bank, "2026-03-15", "200000")
	w.withheldOn(t, w.sinar, bank, "2026-03-16", "400000")
	w.withheldOn(t, other, bank, "2026-02-01", "1600000")
	w.withheldOn(t, w.sinar, bank, "2026-05-01", "3200000")

	book := mustExport(t, w.srv.URL, w.admin, "unreceived-withholding-certificates/export?as_of=2026-04-15")

	book.checkPrintLayout(t, "landscape")
	if book.filename != "Bukti-Potong-Belum-Diterima_2026-04-15.xlsx" {
		t.Errorf("filename = %q, want Bukti-Potong-Belum-Diterima_2026-04-15.xlsx", book.filename)
	}
	checkKop(t, book.kop(t), []string{
		"PT Jaya Sentosa Makmur",
		"NPWP 0123456789012345",
		"Bukti Potong belum diterima",
		"Per 15 April 2026",
		"(Dinyatakan dalam Rupiah)",
	}, adminName)
	want := []string{
		"Pelanggan | Jumlah | 0–30 hari | 31–60 hari | 61–90 hari | > 90 hari | Total PPh 23",
		"DUA " + other.Name + " | 1 | 0.00 | 0.00 | 1,600,000.00 | 0.00 | 1,600,000.00",
		"SINAR PT Sinar Jaya | 3 | 400,000.00 | 200,000.00 | 0.00 | 100,000.00 | 700,000.00",
		"Total | 4 | 400,000.00 | 200,000.00 | 1,600,000.00 | 100,000.00 | 2,300,000.00",
	}
	if got := book.table(t); !slices.Equal(got, want) {
		t.Errorf("table =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	// DUA's 61-90 days in E9, written as the exact number.
	if got := book.number(t, "E9"); got != "1600000" {
		t.Errorf("E9 = %q, want 1600000", got)
	}
	if res := getReport(t, w.srv.URL, w.admin, "unreceived-withholding-certificates/export"); res.status != http.StatusBadRequest {
		t.Errorf("export without as_of: status %d body %s, want 400", res.status, res.body)
	}
}

func TestWithholdingCertificatesNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"withholding_certificate.read"}})
	grantUser(t, w.Pool, "pencatat@jsm.co.id", map[string][]string{"Pencatat": {"withholding_certificate.read", "withholding_certificate.update"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.withheldOn(t, w.sinar, bank, "2026-03-31", "100000")
	certificate := w.certificates(t, url.Values{})[0]
	reader, recorder, warehouse := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "pencatat@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")

	for _, path := range []string{withholdingCertificates, withholdingCertificates + "/filter-options", "/api/v1/reports/unreceived-withholding-certificates?as_of=2026-04-15", "/api/v1/reports/unreceived-withholding-certificates/export?as_of=2026-04-15"} {
		if res := call(t, http.MethodGet, w.srv.URL+path, nil, warehouse); res.status != http.StatusForbidden {
			t.Errorf("GET %s without withholding_certificate.read: status %d, want 403", path, res.status)
		}
		if res := call(t, http.MethodGet, w.srv.URL+path, nil, reader); res.status != http.StatusOK {
			t.Errorf("GET %s with withholding_certificate.read: status %d, want 200", path, res.status)
		}
	}
	if res := w.receiveCertificates(t, reader, "BP-1", "2026-04-15", certificate); res.status != http.StatusForbidden {
		t.Errorf("receive with only read: status %d, want 403", res.status)
	}
	if res := w.receiveCertificates(t, recorder, "BP-1", "2026-04-15", certificate); res.status != http.StatusOK {
		t.Errorf("receive with update: status %d body %s, want 200", res.status, res.body)
	}
	if res := w.cancelReceipt(t, reader, certificate); res.status != http.StatusForbidden {
		t.Errorf("cancel receipt with only read: status %d, want 403", res.status)
	}
	if res := w.cancelReceipt(t, w.admin, certificate); res.status != http.StatusOK {
		t.Errorf("cancel receipt by the administrator: status %d body %s, want 200", res.status, res.body)
	}
	if res := call(t, http.MethodGet, w.srv.URL+withholdingCertificates, nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
}

func TestACustomerPaymentWithPPh23NeedsPPh23PrepaidMappedBeforeItCanBePosted(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingPPh23Prepaid))
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	plain := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "400000", invoiceAllocation(invoice, "400000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, plain.ID, plain.Version)
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "500000",
		withPPh23(invoiceAllocation(invoice, "500000"), "100000"))))

	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"account_mappings.PPH23_PREPAID ACCOUNT_MAPPING_MISSING"}) {
		t.Errorf("fields = %v, want PPH23_PREPAID reported missing; body %s", problem.fields, res.body)
	}
}

func TestTheBuktiPotongListIsSearchedByItsDocumentsItsCustomerAndItsAmount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	body := customerBody("DUA")
	body["name"] = "CV Dua Samudra"
	other := createCustomer(t, w.srv.URL, w.admin, body)
	first := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	second := w.postedPlainInvoice(t, "2026-03-11", "5000000")
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": other.ID, "invoice_date": "2026-03-10", "due_date": "2026-04-09",
		"ppn_collected_by_customer": false,
		"lines":                     []map[string]any{invoiceLine(w.jasa, "1", "3000000", nil)},
	}))
	third := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	post := func(c customer, date, cash string, allocations ...map[string]any) customerPayment {
		draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(c, bank, date, cash, allocations...)))
		return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	}
	post(w.sinar, "2026-03-31", "14500000",
		withPPh23(invoiceAllocation(first, "9800000"), "200000"), withPPh23(invoiceAllocation(second, "4700000"), "300000"))
	otherPayment := post(other, "2026-03-31", "2940000", withPPh23(invoiceAllocation(third, "2940000"), "60000"))
	all := w.certificates(t, url.Values{})
	if len(all) != 3 {
		t.Fatalf("certificates = %s, want three", summaries(all))
	}

	amounts := func(query url.Values) string {
		var found []string
		for _, c := range w.certificates(t, query) {
			found = append(found, c.Amount)
		}
		return strings.Join(found, " ")
	}
	for name, c := range map[string]struct{ search, want string }{
		"the payment number":        {valueOf(otherPayment.Number), "60000"},
		"the invoice number":        {valueOf(first.Number), "200000"},
		"the Customer code":         {"dua", "60000"},
		"the Customer name":         {"sinar", "200000 300000"},
		"the amount with its dots":  {"300.000", "300000"},
		"a sign that is not a mask": {"%", ""},
		"what nothing holds":        {"tidak ada", ""},
	} {
		if got := amounts(url.Values{"search": {c.search}}); got != c.want {
			t.Errorf("search for %s (%q) = %q, want %q", name, c.search, got, c.want)
		}
	}
	w.mustOK(t, w.receiveCertificates(t, w.admin, "BPX/77", "2026-04-15", all[0]))
	if got := amounts(url.Values{"search": {"bpx/77"}}); got != all[0].Amount {
		t.Errorf("search for the Bukti Potong number = %q, want %q", got, all[0].Amount)
	}
	// The other filters still narrow a search, and the total counts what it found.
	if got := amounts(url.Values{"search": {"sinar"}, "status": {"PENDING"}}); strings.Contains(got, " ") || got == "" {
		t.Errorf("pending of SINAR = %q, want the one not yet received", got)
	}
	found := decodeInto[struct {
		Total int `json:"total"`
	}](t, call(t, http.MethodGet, w.srv.URL+withholdingCertificates+"?page_size=1&search=sinar", nil, w.admin))
	if found.Total != 2 {
		t.Errorf("total = %d, want 2", found.Total)
	}
	if got := w.certificateTotal(t, "page_size=1&search=sinar"); got != "500000" {
		t.Errorf("total PPh 23 of SINAR found = %s, want 500000", got)
	}
}
