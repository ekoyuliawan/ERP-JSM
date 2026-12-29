package httpserver_test

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// Ctrl K (#537): one address answering with parties and documents of every module.

type searchedDocument struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Code    string `json:"code"`
	Subject string `json:"subject"`
	Date    string `json:"date"`
	Total   string `json:"total"`
	Voided  bool   `json:"voided"`
}

type searchPage struct {
	Parties []struct {
		Kind     string `json:"kind"`
		ID       string `json:"id"`
		Code     string `json:"code"`
		Name     string `json:"name"`
		IsActive bool   `json:"is_active"`
	} `json:"parties"`
	Documents []searchedDocument `json:"documents"`
	Counts    []struct {
		Kind  string `json:"kind"`
		Count int    `json:"count"`
	} `json:"counts"`
}

func (p searchPage) countsText() string {
	out := make([]string, len(p.Counts))
	for i, c := range p.Counts {
		out[i] = c.Kind + "=" + strconv.Itoa(c.Count)
	}
	sort.Strings(out)
	return strings.Join(out, " ")
}

func (p searchPage) documentsText() string {
	out := make([]string, len(p.Documents))
	for i, d := range p.Documents {
		out[i] = d.Kind + " " + d.Date
	}
	return strings.Join(out, ", ")
}

func (p searchPage) partiesText() string {
	out := make([]string, len(p.Parties))
	for i, party := range p.Parties {
		out[i] = party.Kind + " " + party.Code
	}
	return strings.Join(out, ", ")
}

func (w world) search(t *testing.T, cookie *http.Cookie, q string) searchPage {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/search?q="+url.QueryEscape(q), nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("search %q: status %d, want 200; body %s", q, res.status, res.body)
	}
	return decodeInto[searchPage](t, res)
}

// oneOfEveryKind saves a document of each of the fifteen kinds that says "sinar" somewhere, each
// on a day of its own from 1 to 15 March 2026, and returns the number of its Faktur Penjualan.
func oneOfEveryKind(t *testing.T, p paying) submittedInvoice {
	t.Helper()
	w := p.world
	day := func(n int) string { return "2026-03-" + twoDigits(n) }
	sinarVendor := vendorBody("SNR")
	sinarVendor["name"], sinarVendor["npwp"], sinarVendor["nitku"], sinarVendor["is_pkp"] = "Sinar Pemasok", nil, nil, false
	vendor := createVendor(t, w.srv.URL, w.admin, sinarVendor)
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	mandiri := createCashAccount(t, w.served, bca("MDR", mandiriAsset))

	invoice := w.postedPlainInvoice(t, day(1), "1000")
	w.createCustomerDeposit(t, w.customerDepositBody(day(2), "2000", nil))
	mustCreateHandover(t, w.served, w.handoverBody(day(3), invoice.ID))
	customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, p.bank, day(4), "4000", invoiceAllocation(invoice, "1000")))
	w.postedCreditNote(t, invoice, day(5), "500")
	w.postedReceipt(t, p.bank, day(6), "9000", invoiceAllocation(w.postedPlainInvoice(t, "2026-01-05", "100"), "100"))
	customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, p.bank, day(7), "700"))
	openingReceivables.mustCreate(t, w.srv.URL, w.admin,
		openingBody(day(8), openingLine(w.sinar, "LAMA-1", "2025-12-01", "2026-04-10", "800", "0")))
	bill := p.bill(t, vendor, "TAG-1", day(9), "2026-04-30", "900")
	vendorDeposits.mustCreate(t, w.srv.URL, w.admin, depositBody(vendor, "UM-1", day(10), "1000", nil))
	p.createPayment(t, vendorPaymentBody(vendor, p.bank, day(11), vendorAllocation(bill.ID, "900")))
	p.createOpeningPayable(t, day(12), oldBillLine(vendor, "LAMA-2", "2025-12-02", "2026-01-16", "1200"))
	for n, kind := range []cashKind{kasMasuk, kasKeluar} {
		kind.client.mustCreate(t, w.srv.URL, w.admin, kind.body(p.bank, day(13+n), "Koperasi Sinar",
			withCostCenter(kind.line(kind.passing(w), "1300", "Iuran"), w.bpo)))
	}
	transfer := transferBody(p.bank, mandiri, day(15), "1500")
	transfer["reference"] = "SINAR-1"
	cashTransfers.mustCreate(t, w.srv.URL, w.admin, transfer)
	manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody(day(16), "Koreksi Sinar",
		line(w.cash, "DEBIT", "1600"), line(w.openingEquity, "CREDIT", "1600")))
	return invoice
}

func twoDigits(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

func TestSearchFindsPartiesAndEveryKindOfDocumentLatestFirstWithHowManyOfEachMatch(t *testing.T) {
	p := payingOn15April(t)
	oneOfEveryKind(t, p)

	got := p.search(t, p.admin, "  sinar ")

	if want := "CASH_DISBURSEMENT=1 CASH_RECEIPT=1 CASH_TRANSFER=1 CREDIT_NOTE=1 CUSTOMER=1 CUSTOMER_DEPOSIT=1 " +
		"CUSTOMER_PAYMENT=2 CUSTOMER_REFUND=1 INVOICE_HANDOVER=1 MANUAL_JOURNAL=1 OPENING_PAYABLE=1 OPENING_RECEIVABLE=1 " +
		"AP_BILL=1 SALES_INVOICE=2 VENDOR=1 VENDOR_DEPOSIT=1 VENDOR_PAYMENT=1"; got.countsText() != sorted(want) {
		t.Errorf("counts = %s, want %s", got.countsText(), sorted(want))
	}
	want := "MANUAL_JOURNAL 2026-03-16, CASH_TRANSFER 2026-03-15, CASH_DISBURSEMENT 2026-03-14, CASH_RECEIPT 2026-03-13, " +
		"OPENING_PAYABLE 2026-03-12, VENDOR_PAYMENT 2026-03-11, VENDOR_DEPOSIT 2026-03-10, AP_BILL 2026-03-09"
	if got.documentsText() != want {
		t.Errorf("documents = %s, want %s", got.documentsText(), want)
	}
	if want := "CUSTOMER SINAR, VENDOR SNR"; got.partiesText() != want {
		t.Errorf("parties = %s, want %s", got.partiesText(), want)
	}
	transfer := got.Documents[1]
	if !strings.Contains(transfer.Subject, " ke ") {
		t.Errorf("transfer subject = %q, want both Cash Accounts", transfer.Subject)
	}
	journal := got.Documents[0]
	if journal.Subject != "Koreksi Sinar" || journal.Total != "1600" || !strings.HasPrefix(journal.Code, "DRAFT-") || journal.Voided {
		t.Errorf("journal = %+v", journal)
	}
}

func sorted(words string) string {
	list := strings.Fields(words)
	sort.Strings(list)
	return strings.Join(list, " ")
}

func TestSearchPutsTheNumberTypedInFullFirstHoweverOldItIs(t *testing.T) {
	p := payingOn15April(t)
	invoice := oneOfEveryKind(t, p)
	number := valueOf(invoice.Number)

	// The receipts, handover and Nota Kredit that name the invoice are all dated after it.
	got := p.search(t, p.admin, strings.ToLower(number))

	if len(got.Documents) < 3 || got.Documents[0].Code != number || got.Documents[0].Kind != "SALES_INVOICE" {
		t.Fatalf("documents = %+v, want the invoice %s first", got.Documents, number)
	}
	if len(got.Parties) != 0 {
		t.Errorf("parties = %+v, want none", got.Parties)
	}
}

func TestSearchMarksAVoidedDocumentAndCapsPartiesAtFive(t *testing.T) {
	w := newWorld(t)
	gone := w.postedPlainInvoice(t, "2026-03-03", "32000")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, gone.ID, gone.Version, "2026-03-04", "Salah")
	for _, code := range []string{"SINAR-A", "SINAR-B", "SINAR-C", "SINAR-D", "SINAR-E"} {
		body := customerBody(code)
		body["name"], body["npwp"], body["nitku"] = "Toko "+code, nil, nil
		createCustomer(t, w.srv.URL, w.admin, body)
	}

	got := w.search(t, w.admin, valueOf(gone.Number))
	if len(got.Documents) == 0 || !got.Documents[0].Voided || got.Documents[0].Total != "32000" {
		t.Errorf("documents = %+v, want the voided invoice marked", got.Documents)
	}

	got = w.search(t, w.admin, "sinar")
	// SINAR, the one typed in full, then five of the others that begin with it, by code.
	if want := "CUSTOMER SINAR, CUSTOMER SINAR-A, CUSTOMER SINAR-B, CUSTOMER SINAR-C, CUSTOMER SINAR-D"; got.partiesText() != want {
		t.Errorf("parties = %s, want %s", got.partiesText(), want)
	}
	if want := "CUSTOMER=6 SALES_INVOICE=1"; got.countsText() != want {
		t.Errorf("counts = %s, want %s", got.countsText(), want)
	}

	// The one whose name is typed in full comes first, however late its code.
	body := customerBody("ZZ-TOKO")
	body["name"], body["npwp"], body["nitku"] = "Toko", nil, nil
	createCustomer(t, w.srv.URL, w.admin, body)
	if got, want := w.search(t, w.admin, "toko").partiesText(), "CUSTOMER ZZ-TOKO, "; !strings.HasPrefix(got, want) {
		t.Errorf("parties = %s, want them to begin %q", got, want)
	}
}

func TestSearchAnswersNothingButEmptyListsAndRefusesAWordOfOneLetter(t *testing.T) {
	w := newWorld(t)

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/search?q=tidakada", nil, w.admin)
	if res.status != http.StatusOK || strings.Join(strings.Fields(string(res.body)), "") != `{"counts":[],"documents":[],"parties":[]}` {
		t.Errorf("no match: status %d body %s, want empty lists", res.status, res.body)
	}
	for _, q := range []string{"s", "  s  ", "", "é"} {
		res := call(t, http.MethodGet, w.srv.URL+"/api/v1/search?q="+url.QueryEscape(q), nil, w.admin)
		if res.status != http.StatusUnprocessableEntity && res.status != http.StatusBadRequest {
			t.Errorf("search %q: status %d body %s, want refused", q, res.status, res.body)
		}
	}
	if res := call(t, http.MethodGet, w.srv.URL+"/api/v1/search?q=si", nil, w.admin); res.status != http.StatusOK {
		t.Errorf("two letters: status %d, want 200", res.status)
	}
}

func TestSearchNeverSaysAnythingOfAKindItsUserMayNotRead(t *testing.T) {
	p := payingOn15April(t)
	oneOfEveryKind(t, p)
	pool := p.Pool
	grantUser(t, pool, "faktur@jsm.co.id", map[string][]string{"Faktur Uji": {"sales_invoice.read", "customer.read"}})
	grantUser(t, pool, "vendor@jsm.co.id", map[string][]string{"Vendor Uji": {"vendor.read"}})
	grantUser(t, pool, "lain@jsm.co.id", map[string][]string{"Lain Uji": {"item.read"}})
	grantUser(t, pool, "baru@jsm.co.id", map[string][]string{"Baru Uji": {"sales_invoice.read"}})
	if _, err := pool.Exec(context.Background(), "UPDATE core_users SET must_change_password = true WHERE email = 'baru@jsm.co.id'"); err != nil {
		t.Fatal(err)
	}

	got := p.search(t, loginAs(t, p.srv.URL, "faktur@jsm.co.id"), "sinar")
	if want := "CUSTOMER=1 SALES_INVOICE=2"; got.countsText() != want {
		t.Errorf("counts = %s, want %s", got.countsText(), want)
	}
	other := func(d searchedDocument) bool { return d.Kind != "SALES_INVOICE" }
	if got.partiesText() != "CUSTOMER SINAR" || slices.ContainsFunc(got.Documents, other) {
		t.Errorf("parties %s documents %s, want the invoices and the Pelanggan only", got.partiesText(), got.documentsText())
	}

	got = p.search(t, loginAs(t, p.srv.URL, "vendor@jsm.co.id"), "sinar")
	if got.countsText() != "VENDOR=1" || got.partiesText() != "VENDOR SNR" || len(got.Documents) != 0 {
		t.Errorf("vendor reader: counts %s parties %s documents %s", got.countsText(), got.partiesText(), got.documentsText())
	}

	for email, want := range map[string]struct {
		status int
		code   string
	}{
		"lain@jsm.co.id": {http.StatusForbidden, "PERMISSION_DENIED"},
		"baru@jsm.co.id": {http.StatusForbidden, "PASSWORD_CHANGE_REQUIRED"},
	} {
		res := call(t, http.MethodGet, p.srv.URL+"/api/v1/search?q=sinar", nil, loginAs(t, p.srv.URL, email))
		if res.status != want.status || res.problemCode(t) != want.code {
			t.Errorf("%s: status %d body %s, want %d %s", email, res.status, res.body, want.status, want.code)
		}
	}
	if res := call(t, http.MethodGet, p.srv.URL+"/api/v1/search?q=sinar", nil); res.status != http.StatusUnauthorized {
		t.Errorf("without a Session: status %d, want 401", res.status)
	}
}
