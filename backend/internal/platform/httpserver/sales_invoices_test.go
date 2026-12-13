package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type salesInvoiceLine struct {
	LineNo         int    `json:"line_no"`
	Item           ref    `json:"item"`
	Description    string `json:"description"`
	Quantity       string `json:"quantity"`
	Unit           string `json:"unit"`
	UnitPrice      string `json:"unit_price"`
	Amount         string `json:"amount"`
	TaxCode        *ref   `json:"tax_code"`
	DPPAmount      string `json:"dpp_amount"`
	PPNAmount      string `json:"ppn_amount"`
	RevenueAccount ref    `json:"revenue_account"`
	CostCenter     *ref   `json:"cost_center"`
}

type salesInvoice struct {
	ID                string             `json:"id"`
	DraftCode         string             `json:"draft_code"`
	Number            *string            `json:"number"`
	Status            string             `json:"status"`
	Customer          ref                `json:"customer"`
	InvoiceDate       string             `json:"invoice_date"`
	DueDate           string             `json:"due_date"`
	CustomerReference string             `json:"customer_reference"`
	Notes             string             `json:"notes"`
	Currency          currency           `json:"currency"`
	ExchangeRate      string             `json:"exchange_rate"`
	Lines             []salesInvoiceLine `json:"lines"`
	Subtotal          string             `json:"subtotal"`
	TotalDPP          string             `json:"total_dpp"`
	TotalPPN          string             `json:"total_ppn"`
	Total             string             `json:"total"`
	Version           int                `json:"version"`
	CreatedBy         userRef            `json:"created_by"`
	UpdatedBy         userRef            `json:"updated_by"`
}

// invoiceWorld is what a Draf Faktur names: Customer Sinar Jaya (Net 30), Item JASA (sold to
// 4101 with Kode Pajak PPN12: 11/12 and 12%), Item REIMB (sold to 4102 with no Kode Pajak),
// and Cost Center BPO.
type invoiceWorld struct {
	itemWorld
	sinar       customer
	jasa, reimb item
}

func newInvoiceWorld(t *testing.T, baseURL string, cookie *http.Cookie) invoiceWorld {
	t.Helper()
	w := newItemWorld(t, baseURL, cookie)
	reimb := w.itemBody("REIMB")
	reimb["name"], reimb["unit"], reimb["revenue_account_id"], reimb["default_tax_code_id"] =
		"Reimbursement Biaya", "Paket", w.otherRevenue.ID, nil
	return invoiceWorld{
		itemWorld: w,
		sinar:     createCustomer(t, baseURL, cookie, customerBody("SINAR")),
		jasa:      createItem(t, baseURL, cookie, w.itemBody("JASA")),
		reimb:     createItem(t, baseURL, cookie, reimb),
	}
}

func invoiceLine(i item, quantity, unitPrice string, taxCode *taxCode) map[string]any {
	l := map[string]any{"item_id": i.ID, "description": i.Name, "quantity": quantity, "unit_price": unitPrice}
	if taxCode != nil {
		l["tax_code_id"] = taxCode.ID
	}
	return l
}

func (w invoiceWorld) invoiceBody(invoiceDate, dueDate string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{
		"customer_id": w.sinar.ID, "invoice_date": invoiceDate, "due_date": dueDate, "lines": lines,
	}
}

func postSalesInvoice(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPost, baseURL+"/api/v1/sales-invoices", body, cookie)
}

// createSalesInvoice posts body and fails the test unless the draft is created.
func createSalesInvoice(t *testing.T, baseURL string, cookie *http.Cookie, body map[string]any) salesInvoice {
	t.Helper()
	res := postSalesInvoice(t, baseURL, cookie, body)
	if res.status != http.StatusCreated {
		t.Fatalf("create sales invoice: status %d, want 201; body %s", res.status, res.body)
	}
	return decodeInto[salesInvoice](t, res)
}

// invoiceLineSummary renders lines as "JASA 1 Orang 12000000 = 12000000 PPN12 11000000 1320000
// 4101 -; ..." so they compare at once.
func invoiceLineSummary(lines []salesInvoiceLine) string {
	out := ""
	for _, l := range lines {
		tax, cc := "-", "-"
		if l.TaxCode != nil {
			tax = l.TaxCode.Code
		}
		if l.CostCenter != nil {
			cc = l.CostCenter.Code
		}
		out += fmt.Sprintf("%s %s %s %s = %s %s %s %s %s %s; ",
			l.Item.Code, l.Quantity, l.Unit, l.UnitPrice, l.Amount, tax, l.DPPAmount, l.PPNAmount, l.RevenueAccount.Code, cc)
	}
	return out
}

func TestADraftInvoiceIsSavedWithItsLineTaxComputedByTheServer(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["cost_center_id"] = w.bpo.ID
	body := w.invoiceBody("2026-03-10", "2026-04-09", jasa)
	body["customer_reference"], body["notes"] = "PO-778", "Termin Maret"

	created := createSalesInvoice(t, srv.URL, admin, body)

	if created.DraftCode != "DRAFT-0001" || created.Status != "DRAFT" || created.Number != nil || created.Version != 1 {
		t.Errorf("created = %s %s number %v version %d, want DRAFT-0001 DRAFT without number, version 1",
			created.DraftCode, created.Status, created.Number, created.Version)
	}
	if created.Customer.Code != "SINAR" || created.InvoiceDate != "2026-03-10" || created.DueDate != "2026-04-09" ||
		created.CustomerReference != "PO-778" || created.Notes != "Termin Maret" {
		t.Errorf("header = %+v, want SINAR 2026-03-10 due 2026-04-09 PO-778 Termin Maret", created)
	}
	if created.Currency != (currency{Code: "IDR", MinorUnit: 2}) || created.ExchangeRate != "1" {
		t.Errorf("currency = %+v rate %s, want IDR at rate 1", created.Currency, created.ExchangeRate)
	}
	// Spec #54 worked example: Rp 12.000.000 at 11/12 and 12% is DPP 11.000.000, PPN 1.320.000.
	wantLines := "JASA 1 Orang 12000000 = 12000000 PPN12 11000000 1320000 4101 BPO; "
	if got := invoiceLineSummary(created.Lines); got != wantLines {
		t.Errorf("lines = %s\nwant %s", got, wantLines)
	}
	if created.Subtotal != "12000000" || created.TotalDPP != "11000000" || created.TotalPPN != "1320000" || created.Total != "13320000" {
		t.Errorf("totals = %s %s %s %s, want 12000000 11000000 1320000 13320000",
			created.Subtotal, created.TotalDPP, created.TotalPPN, created.Total)
	}
	if created.CreatedBy.Email != adminEmail || created.UpdatedBy.Email != adminEmail {
		t.Errorf("created by %s, updated by %s, want the administrator", created.CreatedBy.Email, created.UpdatedBy.Email)
	}
}

func TestEveryLineIsTaxedOnItsOwnAndAReimbursementBearsNoPPN(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)

	created := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "100001", &w.ppn),
		invoiceLine(w.jasa, "1", "1000000000", &w.ppn),
		// 3 × 33.333,335 is 100.000,005: half-up to the sen.
		invoiceLine(w.reimb, "3", "33333.335", nil),
	))

	// Spec #54 worked examples: 100.001 → DPP 91.667,58 PPN 11.000,11; 1.000.000.000 →
	// DPP 916.666.666,67 PPN 110.000.000,00. A line with no Kode Pajak has DPP and PPN 0.
	wantLines := "JASA 1 Orang 100001 = 100001 PPN12 91667.58 11000.11 4101 -; " +
		"JASA 1 Orang 1000000000 = 1000000000 PPN12 916666666.67 110000000 4101 -; " +
		"REIMB 3 Paket 33333.335 = 100000.01 - 0 0 4102 -; "
	if got := invoiceLineSummary(created.Lines); got != wantLines {
		t.Errorf("lines = %s\nwant %s", got, wantLines)
	}
	if created.Subtotal != "1000200001.01" || created.TotalDPP != "916758334.25" ||
		created.TotalPPN != "110011000.11" || created.Total != "1110211001.12" {
		t.Errorf("totals = %s %s %s %s, want 1000200001.01 916758334.25 110011000.11 1110211001.12",
			created.Subtotal, created.TotalDPP, created.TotalPPN, created.Total)
	}
}

func TestADraftInvoiceIsRejectedPerFieldAndLineForWhatNoInvoiceMayHold(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	nobody := "0190a000-0000-7000-8000-000000000000"
	unknownItem := invoiceLine(w.jasa, "1", "1000", nil)
	unknownItem["item_id"] = nobody
	unknownRefs := invoiceLine(w.jasa, "1", "1000", nil)
	unknownRefs["tax_code_id"], unknownRefs["cost_center_id"] = nobody, nobody
	blank := invoiceLine(w.jasa, "1", "1000", nil)
	blank["description"] = "  "
	body := w.invoiceBody("2026-03-10", "2026-03-09",
		unknownItem,
		invoiceLine(w.jasa, "0", "-1", nil),
		unknownRefs,
		blank,
		// 1.000.000 × 100.000.000.000 is beyond what an amount may hold.
		invoiceLine(w.jasa, "1000000", "100000000000", nil),
	)
	body["customer_id"] = nobody

	res := postSalesInvoice(t, srv.URL, admin, body)

	want := []string{
		"customer_id", "due_date",
		"lines.0.item_id", "lines.1.quantity", "lines.1.unit_price",
		"lines.2.cost_center_id", "lines.2.tax_code_id", "lines.3.description", "lines.4.unit_price",
	}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v\nwant %v; body %s", got, want, res.body)
	}
	if page := call(t, http.MethodPost, srv.URL+"/api/v1/sales-invoices", w.invoiceBody("2026-03-10", "2026-03-10"), admin); page.status != http.StatusCreated {
		t.Errorf("a draft due on its invoice date with no line: status %d, want 201; body %s", page.status, page.body)
	} else if got := decodeInto[salesInvoice](t, page); got.DraftCode != "DRAFT-0001" || got.Total != "0" {
		t.Errorf("draft = %s total %s, want DRAFT-0001 (the rejected one saved nothing) and total 0", got.DraftCode, got.Total)
	}
}

func putSalesInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int, body map[string]any) response {
	t.Helper()
	body["version"] = version
	return call(t, http.MethodPut, baseURL+"/api/v1/sales-invoices/"+id, body, cookie)
}

func getSalesInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+"/api/v1/sales-invoices/"+id, nil, cookie)
}

func TestSavingADraftAgainCopiesTheItemsUnitAndRevenueAccountAndNeedsTheCurrentVersion(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "2", "500000", &w.ppn)))
	// The Item now sells per Jam to 4102.
	if res := updateItem(t, srv.URL, admin, w.jasa.ID, map[string]any{
		"name": w.jasa.Name, "unit": "Jam", "revenue_account_id": w.otherRevenue.ID,
		"default_tax_code_id": w.ppn.ID, "is_active": true, "version": w.jasa.Version,
	}); res.status != http.StatusOK {
		t.Fatalf("update item: status %d; body %s", res.status, res.body)
	}

	body := w.invoiceBody("2026-03-11", "2026-04-10", invoiceLine(w.jasa, "3", "500000", nil))
	body["notes"] = "Revisi"
	res := putSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version, body)

	if res.status != http.StatusOK {
		t.Fatalf("update: status %d, want 200; body %s", res.status, res.body)
	}
	saved := decodeInto[salesInvoice](t, res)
	wantLines := "JASA 3 Jam 500000 = 1500000 - 0 0 4102 -; "
	if got := invoiceLineSummary(saved.Lines); got != wantLines {
		t.Errorf("lines = %s\nwant %s", got, wantLines)
	}
	if saved.InvoiceDate != "2026-03-11" || saved.DueDate != "2026-04-10" || saved.Notes != "Revisi" ||
		saved.Total != "1500000" || saved.Version != draft.Version+1 || saved.DraftCode != draft.DraftCode {
		t.Errorf("saved = %+v, want the new header, total 1500000, version %d, same draft code", saved, draft.Version+1)
	}
	if got := decodeInto[salesInvoice](t, getSalesInvoice(t, srv.URL, admin, draft.ID)); invoiceLineSummary(got.Lines) != wantLines {
		t.Errorf("read back lines = %s, want %s", invoiceLineSummary(got.Lines), wantLines)
	}

	stale := putSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version, w.invoiceBody("2026-03-12", "2026-04-11"))
	if stale.status != http.StatusConflict {
		t.Errorf("stale update: status %d, want 409; body %s", stale.status, stale.body)
	}
	if missing := getSalesInvoice(t, srv.URL, admin, "0190a000-0000-7000-8000-000000000000"); missing.status != http.StatusNotFound {
		t.Errorf("get an unknown invoice: status %d, want 404", missing.status)
	}
}

func deleteSalesInvoice(t *testing.T, baseURL string, cookie *http.Cookie, id string, version int) response {
	t.Helper()
	return call(t, http.MethodDelete, fmt.Sprintf("%s/api/v1/sales-invoices/%s?version=%d", baseURL, id, version), nil, cookie)
}

func TestDeletingADraftInvoiceRemovesItWithItsLinesGivenTheCurrentVersion(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "12000000", &w.ppn), invoiceLine(w.reimb, "1", "250000", nil)))

	if stale := deleteSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version+1); stale.status != http.StatusConflict {
		t.Errorf("delete with a stale version: status %d, want 409; body %s", stale.status, stale.body)
	}
	if res := deleteSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version); res.status != http.StatusNoContent {
		t.Fatalf("delete: status %d, want 204; body %s", res.status, res.body)
	}
	if res := getSalesInvoice(t, srv.URL, admin, draft.ID); res.status != http.StatusNotFound {
		t.Errorf("get a deleted draft: status %d, want 404", res.status)
	}
	if res := deleteSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version); res.status != http.StatusNotFound {
		t.Errorf("delete it again: status %d, want 404", res.status)
	}
}

type invoiceFormOptions struct {
	Currency  currency `json:"currency"`
	Customers []struct {
		ref
		PaymentTermDays int     `json:"payment_term_days"`
		NPWP            *string `json:"npwp"`
		NITKU           *string `json:"nitku"`
	} `json:"customers"`
	Items []struct {
		ref
		Unit             string  `json:"unit"`
		DefaultTaxCodeID *string `json:"default_tax_code_id"`
	} `json:"items"`
	TaxCodes []struct {
		ref
		DPPNumerator   int    `json:"dpp_numerator"`
		DPPDenominator int    `json:"dpp_denominator"`
		PPNRate        string `json:"ppn_rate"`
	} `json:"tax_codes"`
	CostCenters []ref `json:"cost_centers"`
}

func TestTheInvoiceFormOffersOnlyActiveCustomersItemsTaxCodesAndCostCenters(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	gone := createCustomer(t, srv.URL, admin, customerBody("ALPHA"))
	goneBody := customerBody("ALPHA")
	delete(goneBody, "code")
	goneBody["is_active"], goneBody["version"] = false, gone.Version
	if res := updateCustomer(t, srv.URL, admin, gone.ID, goneBody); res.status != http.StatusOK {
		t.Fatalf("deactivate customer: status %d; body %s", res.status, res.body)
	}
	if res := updateItem(t, srv.URL, admin, w.reimb.ID, map[string]any{
		"name": w.reimb.Name, "unit": w.reimb.Unit, "revenue_account_id": w.otherRevenue.ID,
		"is_active": false, "version": w.reimb.Version,
	}); res.status != http.StatusOK {
		t.Fatalf("deactivate item: status %d; body %s", res.status, res.body)
	}
	closed := createCostCenter(t, srv.URL, admin, "OLD", "Lama")
	if res := updateCostCenter(t, srv.URL, admin, closed.ID, map[string]any{
		"name": closed.Name, "is_active": false, "version": closed.Version,
	}); res.status != http.StatusOK {
		t.Fatalf("deactivate cost center: status %d; body %s", res.status, res.body)
	}

	res := call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices/form-options", nil, admin)

	if res.status != http.StatusOK {
		t.Fatalf("form options: status %d, want 200; body %s", res.status, res.body)
	}
	got := decodeInto[invoiceFormOptions](t, res)
	if got.Currency != (currency{Code: "IDR", MinorUnit: 2}) {
		t.Errorf("currency = %+v, want IDR with 2 decimals", got.Currency)
	}
	if len(got.Customers) != 1 || got.Customers[0].Code != "SINAR" || got.Customers[0].PaymentTermDays != 30 {
		t.Errorf("customers = %+v, want only SINAR with Net 30", got.Customers)
	} else if c := got.Customers[0]; c.NPWP == nil || *c.NPWP != sinarNPWP || c.NITKU == nil || *c.NITKU != sinarHeadOffice {
		t.Errorf("SINAR npwp/nitku = %v/%v, want %s/%s for e-Faktur", c.NPWP, c.NITKU, sinarNPWP, sinarHeadOffice)
	}
	if len(got.Items) != 1 || got.Items[0].Code != "JASA" || got.Items[0].Unit != "Orang" ||
		got.Items[0].DefaultTaxCodeID == nil || *got.Items[0].DefaultTaxCodeID != w.ppn.ID {
		t.Errorf("items = %+v, want only JASA per Orang defaulting to PPN12", got.Items)
	}
	if len(got.TaxCodes) != 1 || got.TaxCodes[0].Code != "PPN12" || got.TaxCodes[0].DPPNumerator != 11 ||
		got.TaxCodes[0].DPPDenominator != 12 || got.TaxCodes[0].PPNRate != "0.12" {
		t.Errorf("tax codes = %+v, want only PPN12 at 11/12 and 0.12", got.TaxCodes)
	}
	if refCodes(got.CostCenters) != "BPO " {
		t.Errorf("cost centers = %s, want BPO only", refCodes(got.CostCenters))
	}
}

type salesInvoiceSummary struct {
	ID        string   `json:"id"`
	DraftCode string   `json:"draft_code"`
	Number    *string  `json:"number"`
	Status    string   `json:"status"`
	Customer  ref      `json:"customer"`
	Invoice   string   `json:"invoice_date"`
	DueDate   string   `json:"due_date"`
	Currency  currency `json:"currency"`
	Total     string   `json:"total"`
}

type salesInvoicePage struct {
	Items []salesInvoiceSummary `json:"items"`
	Total int                   `json:"total"`
}

func listSalesInvoices(t *testing.T, baseURL string, cookie *http.Cookie, query string) salesInvoicePage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/sales-invoices"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list sales invoices%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	return decodeInto[salesInvoicePage](t, res)
}

// invoiceDates renders a page as "2026-03-20/SINAR 2026-03-15/BUDI ..." so it compares at once.
func invoiceDates(page salesInvoicePage) string {
	out := ""
	for _, i := range page.Items {
		out += i.Invoice + "/" + i.Customer.Code + " "
	}
	return out
}

func TestTheInvoiceListIsPagedLatestDateFirstAndFiltersByCustomerStatusAndDates(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	budi := customerBody("BUDI")
	budi["name"], budi["npwp"], budi["nitku"] = "CV Budi", nil, nil
	budiID := createCustomer(t, srv.URL, admin, budi).ID
	createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "12000000", &w.ppn)))
	createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-20", "2026-03-25"))
	other := w.invoiceBody("2026-03-15", "2026-05-15")
	other["customer_id"] = budiID
	createSalesInvoice(t, srv.URL, admin, other)

	all := listSalesInvoices(t, srv.URL, admin, "")
	if got := invoiceDates(all); got != "2026-03-20/SINAR 2026-03-15/BUDI 2026-03-10/SINAR " || all.Total != 3 {
		t.Errorf("all = %s (total %d), want latest invoice date first, total 3", got, all.Total)
	}
	if first := all.Items[2]; first.DraftCode != "DRAFT-0001" || first.Status != "DRAFT" || first.Number != nil ||
		first.DueDate != "2026-04-09" || first.Total != "13320000" || first.Currency.Code != "IDR" {
		t.Errorf("summary = %+v, want DRAFT-0001 DRAFT due 2026-04-09 total 13320000 IDR", first)
	}
	for query, want := range map[string]string{
		"?customer_id=" + w.sinar.ID:                               "2026-03-20/SINAR 2026-03-10/SINAR ",
		"?invoice_date_from=2026-03-12&invoice_date_to=2026-03-31": "2026-03-20/SINAR 2026-03-15/BUDI ",
		"?due_date_from=2026-04-01&due_date_to=2026-04-30":         "2026-03-10/SINAR ",
		"?status=SUBMITTED":                                        "",
		"?status=DRAFT&page_size=1&page=2":                         "2026-03-15/BUDI ",
	} {
		if got := invoiceDates(listSalesInvoices(t, srv.URL, admin, query)); got != want {
			t.Errorf("list%s = %q, want %q", query, got, want)
		}
	}
	if paged := listSalesInvoices(t, srv.URL, admin, "?page_size=1&page=2"); paged.Total != 3 {
		t.Errorf("total of a page = %d, want 3 (every match)", paged.Total)
	}
	for _, query := range []string{"?invoice_date_from=2026-03-31&invoice_date_to=2026-03-01", "?due_date_from=2026-05-01&due_date_to=2026-04-01"} {
		if res := call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices"+query, nil, admin); res.status != http.StatusUnprocessableEntity {
			t.Errorf("list%s: status %d, want 422 for a range that ends before it starts", query, res.status)
		}
	}
}

func TestSalesInvoicesNeedTheirPermissions(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca Faktur": {"sales_invoice.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09"))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without sales_invoice.read", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices", nil, warehouse), http.StatusForbidden},
		{"detail without sales_invoice.read", getSalesInvoice(t, srv.URL, warehouse, draft.ID), http.StatusForbidden},
		{"create without sales_invoice.create", postSalesInvoice(t, srv.URL, reader, w.invoiceBody("2026-03-10", "2026-04-09")), http.StatusForbidden},
		{"form options without sales_invoice.create", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices/form-options", nil, reader), http.StatusForbidden},
		{"update without sales_invoice.create", putSalesInvoice(t, srv.URL, reader, draft.ID, draft.Version, w.invoiceBody("2026-03-10", "2026-04-09")), http.StatusForbidden},
		{"delete without sales_invoice.create", deleteSalesInvoice(t, srv.URL, reader, draft.ID, draft.Version), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if res := getSalesInvoice(t, srv.URL, reader, draft.ID); res.status != http.StatusOK {
		t.Errorf("reader opens the draft: status %d, want 200", res.status)
	}
}

func TestTheInvoiceListFiltersByAnyCustomerEvenAnInactiveOne(t *testing.T) {
	pool := provisionedInstance(t)
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca Faktur": {"sales_invoice.read"}})
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	gone := createCustomer(t, srv.URL, admin, customerBody("ALPHA"))
	goneBody := customerBody("ALPHA")
	delete(goneBody, "code")
	goneBody["is_active"], goneBody["version"] = false, gone.Version
	if res := updateCustomer(t, srv.URL, admin, gone.ID, goneBody); res.status != http.StatusOK {
		t.Fatalf("deactivate customer: status %d; body %s", res.status, res.body)
	}
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")

	res := call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices/filter-options", nil, reader)

	if res.status != http.StatusOK {
		t.Fatalf("filter options: status %d, want 200; body %s", res.status, res.body)
	}
	got := decodeInto[struct {
		Customers []ref `json:"customers"`
	}](t, res)
	if codes := refCodes(got.Customers); codes != "ALPHA SINAR " || got.Customers[1].ID != w.sinar.ID {
		t.Errorf("customers = %s, want every Customer by code, active or not: ALPHA SINAR", codes)
	}
}

func TestADraftInvoiceKeepsItsTextsAndLinesWithinTheLimitsOfAJournal(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	long := invoiceLine(w.jasa, "1", "1000", nil)
	long["description"] = strings.Repeat("é", 501)
	body := w.invoiceBody("2026-03-10", "2026-04-09", long)
	body["customer_reference"], body["notes"] = strings.Repeat("R", 101), strings.Repeat("N", 501)

	res := postSalesInvoice(t, srv.URL, admin, body)

	want := []string{"customer_reference", "lines.0.description", "notes"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v\nwant %v; body %s", got, want, res.body)
	}
	lines := make([]map[string]any, 501)
	for i := range lines {
		lines[i] = invoiceLine(w.jasa, "1", "1000", nil)
	}
	if got := postSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", lines...)).invalidFields(t); !slices.Equal(got, []string{"lines"}) {
		t.Errorf("501 lines: invalid fields = %v, want [lines]", got)
	}
	fits := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000", nil))
	fits["customer_reference"], fits["notes"] = strings.Repeat("R", 100), strings.Repeat("N", 500)
	createSalesInvoice(t, srv.URL, admin, fits)
}

func TestADraftInvoiceNeedsACustomerStillActiveWhenSaved(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newInvoiceWorld(t, srv.URL, admin)
	draft := createSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09"))
	gone := customerBody("SINAR")
	delete(gone, "code")
	gone["is_active"], gone["version"] = false, w.sinar.Version
	if res := updateCustomer(t, srv.URL, admin, w.sinar.ID, gone); res.status != http.StatusOK {
		t.Fatalf("deactivate customer: status %d; body %s", res.status, res.body)
	}

	for name, res := range map[string]response{
		"create": postSalesInvoice(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09")),
		"update": putSalesInvoice(t, srv.URL, admin, draft.ID, draft.Version, w.invoiceBody("2026-03-10", "2026-04-09")),
	} {
		if got := res.fieldMessage(t, "customer_id"); got != "harus Pelanggan yang aktif" {
			t.Errorf("%s with an inactive Customer: customer_id = %q, want %q; body %s", name, got, "harus Pelanggan yang aktif", res.body)
		}
	}
}

// fieldMessage asserts a 422 VALIDATION_FAILED and returns what it says of field, or "".
func (r response) fieldMessage(t *testing.T, field string) string {
	t.Helper()
	r.invalidFields(t)
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(r.body, &problem); err != nil {
		t.Fatal(err)
	}
	for _, e := range problem.Errors {
		if e.Field == field {
			return e.Message
		}
	}
	return ""
}
