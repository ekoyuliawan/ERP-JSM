package httpserver_test

import (
	"encoding/json"
	"fmt"
	"maps"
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
	// Cancelled is the Nilai dibatalkan of the line by POSTED Credit Notes.
	Cancelled string `json:"cancelled"`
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
	Subject           string             `json:"subject"`
	ServicePeriodFrom string             `json:"service_period_from"`
	ServicePeriodTo   string             `json:"service_period_to"`
	Currency          currency           `json:"currency"`
	ExchangeRate      string             `json:"exchange_rate"`
	Lines             []salesInvoiceLine `json:"lines"`
	Subtotal          string             `json:"subtotal"`
	TotalDPP          string             `json:"total_dpp"`
	TotalPPN          string             `json:"total_ppn"`
	Total             string             `json:"total"`
	// EstimatedPPh23 is absent unless the Customer withholds PPh 23.
	EstimatedPPh23 *string `json:"estimated_pph23"`
	// TaxInvoice is absent until a Faktur Pajak is recorded on the posted invoice.
	TaxInvoice *taxInvoice   `json:"tax_invoice"`
	Version    int           `json:"version"`
	Trail      documentTrail `json:"trail"`
}

type taxInvoice struct {
	Number     string  `json:"number"`
	Date       string  `json:"date"`
	RecordedAt string  `json:"recorded_at"`
	RecordedBy userRef `json:"recorded_by"`
}

func invoiceLine(i item, quantity, unitPrice string, taxCode *taxCode) map[string]any {
	l := map[string]any{"item_id": i.ID, "description": i.Name, "quantity": quantity, "unit_price": unitPrice}
	if taxCode != nil {
		l["tax_code_id"] = taxCode.ID
	}
	return l
}

func (w world) invoiceBody(invoiceDate, dueDate string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{
		"customer_id": w.sinar.ID, "invoice_date": invoiceDate, "due_date": dueDate, "lines": lines,
		"ppn_collected_by_customer": false,
	}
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
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	jasa := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	jasa["cost_center_id"] = w.bpo.ID
	body := w.invoiceBody("2026-03-10", "2026-04-09", jasa)
	body["customer_reference"], body["notes"] = "PO-778", "Termin Maret"

	created := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))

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
	if created.Trail.CreatedBy.Email != adminEmail || created.Trail.UpdatedBy.Email != adminEmail {
		t.Errorf("created by %s, updated by %s, want the administrator", created.Trail.CreatedBy.Email, created.Trail.UpdatedBy.Email)
	}
}

func TestEveryLineIsTaxedOnItsOwnAndAReimbursementBearsNoPPN(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	reimb := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})

	created := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "100001", &w.ppn),
		invoiceLine(w.jasa, "1", "1000000000", &w.ppn),
		// 3 × 33.333,335 is 100.000,005: half-up to the sen.
		invoiceLine(reimb, "3", "33333.335", nil),
	)))

	// Spec #54 worked examples: 100.001 → DPP 91.667,58 PPN 11.000,11; 1.000.000.000 →
	// DPP 916.666.666,67 PPN 110.000.000,00. A line with no Kode Pajak has DPP and PPN 0.
	wantLines := "JASA 1 Orang 100001 = 100001 PPN12 91668 11000 4101 -; " +
		"JASA 1 Orang 1000000000 = 1000000000 PPN12 916666667 110000000 4101 -; " +
		"REIMB 3 Paket 33333.335 = 100000.01 - 0 0 4102 -; "
	if got := invoiceLineSummary(created.Lines); got != wantLines {
		t.Errorf("lines = %s\nwant %s", got, wantLines)
	}
	if created.Subtotal != "1000200001.01" || created.TotalDPP != "916758335" ||
		created.TotalPPN != "110011000" || created.Total != "1110211001.01" {
		t.Errorf("totals = %s %s %s %s, want 1000200001.01 916758335 110011000 1110211001.01",
			created.Subtotal, created.TotalDPP, created.TotalPPN, created.Total)
	}
}

func TestADraftInvoiceIsRejectedPerFieldAndLineForWhatNoInvoiceMayHold(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	nobody := "0190a000-0000-7000-8000-000000000000"
	unknownItem := invoiceLine(w.jasa, "1", "1000", nil)
	unknownItem["item_id"] = nobody
	unknownRefs := invoiceLine(w.jasa, "1", "1000", nil)
	unknownRefs["tax_code_id"], unknownRefs["cost_center_id"] = nobody, nobody
	// An empty Deskripsi is not wrong on a Draf, only incomplete (sales_invoice_incomplete_test.go).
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

	res := salesInvoices.create(t, srv.URL, admin, body)

	want := []string{
		"customer_id", "due_date",
		"lines.0.item_id", "lines.1.quantity", "lines.1.unit_price",
		"lines.2.cost_center_id", "lines.2.tax_code_id", "lines.4.unit_price",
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

func TestSavingADraftAgainCopiesTheItemsUnitAndRevenueAccountAndNeedsTheCurrentVersion(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "2", "500000", &w.ppn))))
	// The Item now sells per Jam to 4102.
	if res := updateItem(t, srv.URL, admin, w.jasa.ID, map[string]any{
		"name": w.jasa.Name, "unit": "Jam", "revenue_account_id": otherRevenue.ID,
		"default_tax_code_id": w.ppn.ID, "is_active": true, "version": w.jasa.Version,
	}); res.status != http.StatusOK {
		t.Fatalf("update item: status %d; body %s", res.status, res.body)
	}

	body := w.invoiceBody("2026-03-11", "2026-04-10", invoiceLine(w.jasa, "3", "500000", nil))
	body["notes"] = "Revisi"
	res := salesInvoices.update(t, srv.URL, admin, draft.ID, draft.Version, body)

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
	if got := decodeInto[salesInvoice](t, salesInvoices.get(t, srv.URL, admin, draft.ID)); invoiceLineSummary(got.Lines) != wantLines {
		t.Errorf("read back lines = %s, want %s", invoiceLineSummary(got.Lines), wantLines)
	}

	stale := salesInvoices.update(t, srv.URL, admin, draft.ID, draft.Version, w.invoiceBody("2026-03-12", "2026-04-11"))
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d, want 409 VERSION_CONFLICT; body %s", stale.status, stale.body)
	}
	if missing := salesInvoices.get(t, srv.URL, admin, "0190a000-0000-7000-8000-000000000000"); missing.status != http.StatusNotFound {
		t.Errorf("get an unknown invoice: status %d, want 404", missing.status)
	}
}

func TestDeletingADraftInvoiceRemovesItWithItsLinesGivenTheCurrentVersion(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	reimb := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "12000000", &w.ppn), invoiceLine(reimb, "1", "250000", nil))))

	if stale := salesInvoices.remove(t, srv.URL, admin, draft.ID, draft.Version+1); stale.status != http.StatusConflict {
		t.Errorf("delete with a stale version: status %d, want 409; body %s", stale.status, stale.body)
	}
	if res := salesInvoices.remove(t, srv.URL, admin, draft.ID, draft.Version); res.status != http.StatusNoContent {
		t.Fatalf("delete: status %d, want 204; body %s", res.status, res.body)
	}
	if res := salesInvoices.get(t, srv.URL, admin, draft.ID); res.status != http.StatusNotFound {
		t.Errorf("get a deleted draft: status %d, want 404", res.status)
	}
	if res := salesInvoices.remove(t, srv.URL, admin, draft.ID, draft.Version); res.status != http.StatusNotFound {
		t.Errorf("delete it again: status %d, want 404", res.status)
	}
}

// Hal and Periode jasa (#594) are words on the bill: the period is kept as the first of its months, and
// an end left out is the start.
func TestAnInvoiceKeepsItsSubjectAndTheMonthsOfItsService(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "12000000", &w.ppn))

	bare := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))

	if bare.Subject != "" || bare.ServicePeriodFrom != "" || bare.ServicePeriodTo != "" {
		t.Errorf("without them: subject %q period %q to %q, want none", bare.Subject, bare.ServicePeriodFrom, bare.ServicePeriodTo)
	}

	body["subject"], body["service_period_from"] = "  Jasa keamanan gedung ", "2026-02-17"
	res := salesInvoices.update(t, srv.URL, admin, bare.ID, bare.Version, body)

	if res.status != http.StatusOK {
		t.Fatalf("update: status %d; body %s", res.status, res.body)
	}
	one := decodeInto[salesInvoice](t, salesInvoices.get(t, srv.URL, admin, bare.ID))
	if one.Subject != "Jasa keamanan gedung" || one.ServicePeriodFrom != "2026-02-01" || one.ServicePeriodTo != "2026-02-01" {
		t.Errorf("one month: subject %q period %s to %s, want February only", one.Subject, one.ServicePeriodFrom, one.ServicePeriodTo)
	}

	body["service_period_from"], body["service_period_to"] = "2025-12-01", "2026-01-31"
	several := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))

	if several.ServicePeriodFrom != "2025-12-01" || several.ServicePeriodTo != "2026-01-01" {
		t.Errorf("several months: %s to %s, want 2025-12-01 to 2026-01-01", several.ServicePeriodFrom, several.ServicePeriodTo)
	}
}

func TestAnInvoiceRejectsALongSubjectAndAServicePeriodWithoutItsStartOrOutOfOrder(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	for _, c := range []struct {
		name string
		set  map[string]any
		want []string
	}{
		{"101 characters", map[string]any{"subject": strings.Repeat("a", 101)}, []string{"subject"}},
		{"an end without a start", map[string]any{"service_period_to": "2026-02-01"}, []string{"service_period_from"}},
		{"an end before the start", map[string]any{"service_period_from": "2026-03-01", "service_period_to": "2026-02-28"}, []string{"service_period_to"}},
	} {
		body := w.invoiceBody("2026-03-10", "2026-04-09")
		maps.Copy(body, c.set)

		res := salesInvoices.create(t, srv.URL, admin, body)

		if res.status != http.StatusBadRequest && res.status != http.StatusUnprocessableEntity {
			t.Fatalf("%s: status %d; body %s", c.name, res.status, res.body)
		}
		if got := res.invalidFields(t); !slices.Equal(got, c.want) {
			t.Errorf("%s: invalid fields %v, want %v", c.name, got, c.want)
		}
	}
	// Exactly 100, and two days of one month in either order, are both fine.
	body := w.invoiceBody("2026-03-10", "2026-04-09")
	body["subject"] = strings.Repeat("é", 100)
	body["service_period_from"], body["service_period_to"] = "2026-03-20", "2026-03-05"
	salesInvoices.mustCreate(t, srv.URL, admin, body)
}

func TestTheSubjectAndServicePeriodAreLockedWithTheSubmittedInvoiceAndComeBackWithTheDraf(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	body := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "12000000", &w.ppn))
	body["subject"], body["service_period_from"] = "Jasa keamanan", "2026-02-01"
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, body))
	kept := func(state string, got salesInvoice) {
		t.Helper()
		if got.Subject != "Jasa keamanan" || got.ServicePeriodFrom != "2026-02-01" || got.ServicePeriodTo != "2026-02-01" {
			t.Errorf("%s: subject %q period %s to %s, want them as saved", state, got.Subject, got.ServicePeriodFrom, got.ServicePeriodTo)
		}
	}

	submitted := decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "submit", draft.ID, draft.Version))
	kept("submitted", submitted)
	body["subject"] = "Lain"
	if res := salesInvoices.update(t, srv.URL, admin, draft.ID, submitted.Version, body); res.status == http.StatusOK {
		t.Errorf("update a submitted invoice: status 200; body %s", res.body)
	}

	returned := decodeInto[salesInvoice](t, salesInvoices.mustTransition(t, srv.URL, admin, "return-to-draft", draft.ID, submitted.Version))
	kept("returned", returned)
	posted := decodeInto[salesInvoice](t, salesInvoices.mustSubmitAndPost(t, srv.URL, admin, draft.ID, returned.Version))
	kept("posted", posted)
}

type invoiceFormOptions struct {
	Currency  currency `json:"currency"`
	Customers []struct {
		ref
		PaymentTerm    paymentTermRef `json:"payment_term"`
		NPWP           *string        `json:"npwp"`
		NITKU          *string        `json:"nitku"`
		BillingAddress string         `json:"billing_address"`
		WithholdsPPh23 bool           `json:"withholds_pph23"`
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
		PPh23Rate      string `json:"pph23_rate"`
	} `json:"tax_codes"`
	CostCenters []ref `json:"cost_centers"`
}

func TestTheInvoiceFormOffersOnlyActiveCustomersItemsTaxCodesAndCostCenters(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	otherRevenue := w.createFeeRevenue(t)
	reimb := createItem(t, srv.URL, admin, map[string]any{"code": "REIMB", "name": "Reimbursement Biaya", "unit": "Paket", "revenue_account_id": otherRevenue.ID})
	gone := createCustomer(t, srv.URL, admin, customerBody("ALPHA"))
	goneBody := customerBody("ALPHA")
	delete(goneBody, "code")
	goneBody["is_active"], goneBody["version"], goneBody["payment_term_id"] = false, gone.Version, gone.PaymentTerm.ID
	if res := updateCustomer(t, srv.URL, admin, gone.ID, goneBody); res.status != http.StatusOK {
		t.Fatalf("deactivate customer: status %d; body %s", res.status, res.body)
	}
	if res := updateItem(t, srv.URL, admin, reimb.ID, map[string]any{
		"name": reimb.Name, "unit": reimb.Unit, "revenue_account_id": otherRevenue.ID,
		"is_active": false, "version": reimb.Version,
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
	if len(got.Customers) != 1 || got.Customers[0].Code != "SINAR" || got.Customers[0].PaymentTerm.NetDays != 30 || got.Customers[0].WithholdsPPh23 {
		t.Errorf("customers = %+v, want only SINAR with Net 30, not withholding PPh 23", got.Customers)
	} else if c := got.Customers[0]; c.NPWP == nil || *c.NPWP != sinarNPWP || c.NITKU == nil || *c.NITKU != sinarHeadOffice {
		t.Errorf("SINAR npwp/nitku = %v/%v, want %s/%s for e-Faktur", c.NPWP, c.NITKU, sinarNPWP, sinarHeadOffice)
	}
	if len(got.Customers) == 1 && got.Customers[0].BillingAddress != "Jl. Gatot Subroto 1, Jakarta" {
		t.Errorf("SINAR billing address = %q, want the one its form shows beside the Payment Term", got.Customers[0].BillingAddress)
	}
	if len(got.Items) != 1 || got.Items[0].Code != "JASA" || got.Items[0].Unit != "Orang" ||
		got.Items[0].DefaultTaxCodeID == nil || *got.Items[0].DefaultTaxCodeID != w.ppn.ID {
		t.Errorf("items = %+v, want only JASA per Orang defaulting to PPN12", got.Items)
	}
	if len(got.TaxCodes) != 1 || got.TaxCodes[0].Code != "PPN12" || got.TaxCodes[0].DPPNumerator != 11 ||
		got.TaxCodes[0].DPPDenominator != 12 || got.TaxCodes[0].PPNRate != "0.12" || got.TaxCodes[0].PPh23Rate != "0.02" {
		t.Errorf("tax codes = %+v, want only PPN12 at 11/12, 0.12 and PPh 23 0.02", got.TaxCodes)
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
	// TaxInvoiceNumber is absent until a Faktur Pajak is recorded.
	TaxInvoiceNumber *string `json:"tax_invoice_number"`
	// AwaitingTaxInvoice is a pointer so a row that leaves it out fails: the contract requires it.
	AwaitingTaxInvoice *bool `json:"awaiting_tax_invoice"`
	DaysOverdue        *int  `json:"days_overdue"`
	rowSettlement
}

type salesInvoicePage struct {
	Items   []salesInvoiceSummary `json:"items"`
	Total   int                   `json:"total"`
	Summary listSummary           `json:"summary"`
}

func listSalesInvoices(t *testing.T, baseURL string, cookie *http.Cookie, query string) salesInvoicePage {
	t.Helper()
	res := call(t, http.MethodGet, baseURL+"/api/v1/sales-invoices"+query, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("list sales invoices%s: status %d, want 200; body %s", query, res.status, res.body)
	}
	page := decodeInto[salesInvoicePage](t, res)
	wantExport(t, baseURL, cookie, "/api/v1/sales-invoices", query, codesOf(page), page.Summary)
	return page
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
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	budi := customerBody("BUDI")
	budi["name"], budi["npwp"], budi["nitku"] = "CV Budi", nil, nil
	budiID := createCustomer(t, srv.URL, admin, budi).ID
	salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "12000000", &w.ppn)))
	salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-20", "2026-03-25"))
	other := w.invoiceBody("2026-03-15", "2026-05-15")
	other["customer_id"] = budiID
	salesInvoices.mustCreate(t, srv.URL, admin, other)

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
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca Faktur": {"sales_invoice.read"}})
	grantUser(t, pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	srv := w.srv
	admin := w.admin
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09")))
	reader := loginAs(t, srv.URL, "pembaca@jsm.co.id")
	warehouse := loginAs(t, srv.URL, "gudang@jsm.co.id")

	cases := []struct {
		name   string
		res    response
		status int
	}{
		{"list without sales_invoice.read", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices", nil, warehouse), http.StatusForbidden},
		{"detail without sales_invoice.read", salesInvoices.get(t, srv.URL, warehouse, draft.ID), http.StatusForbidden},
		{"create without sales_invoice.create", salesInvoices.create(t, srv.URL, reader, w.invoiceBody("2026-03-10", "2026-04-09")), http.StatusForbidden},
		{"form options without sales_invoice.create", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices/form-options", nil, reader), http.StatusForbidden},
		{"update without sales_invoice.create", salesInvoices.update(t, srv.URL, reader, draft.ID, draft.Version, w.invoiceBody("2026-03-10", "2026-04-09")), http.StatusForbidden},
		{"delete without sales_invoice.create", salesInvoices.remove(t, srv.URL, reader, draft.ID, draft.Version), http.StatusForbidden},
		{"list without a Session", call(t, http.MethodGet, srv.URL+"/api/v1/sales-invoices", nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if tc.res.status != tc.status {
			t.Errorf("%s: status %d body %s, want %d", tc.name, tc.res.status, tc.res.body, tc.status)
		}
	}
	if res := salesInvoices.get(t, srv.URL, reader, draft.ID); res.status != http.StatusOK {
		t.Errorf("reader opens the draft: status %d, want 200", res.status)
	}
}

func TestTheInvoiceListFiltersByAnyCustomerEvenAnInactiveOne(t *testing.T) {
	w := newWorld(t)
	pool := w.Pool
	grantUser(t, pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca Faktur": {"sales_invoice.read"}})
	srv := w.srv
	admin := w.admin
	gone := createCustomer(t, srv.URL, admin, customerBody("ALPHA"))
	goneBody := customerBody("ALPHA")
	delete(goneBody, "code")
	goneBody["is_active"], goneBody["version"], goneBody["payment_term_id"] = false, gone.Version, gone.PaymentTerm.ID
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
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	long := invoiceLine(w.jasa, "1", "1000", nil)
	long["description"] = strings.Repeat("é", 501)
	body := w.invoiceBody("2026-03-10", "2026-04-09", long)
	body["customer_reference"], body["notes"] = strings.Repeat("R", 101), strings.Repeat("N", 501)

	res := salesInvoices.create(t, srv.URL, admin, body)

	want := []string{"customer_reference", "lines.0.description", "notes"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v\nwant %v; body %s", got, want, res.body)
	}
	lines := make([]map[string]any, 501)
	for i := range lines {
		lines[i] = invoiceLine(w.jasa, "1", "1000", nil)
	}
	if got := salesInvoices.create(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09", lines...)).invalidFields(t); !slices.Equal(got, []string{"lines"}) {
		t.Errorf("501 lines: invalid fields = %v, want [lines]", got)
	}
	fits := w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000", nil))
	fits["customer_reference"], fits["notes"] = strings.Repeat("R", 100), strings.Repeat("N", 500)
	salesInvoices.mustCreate(t, srv.URL, admin, fits)
}

func TestADraftInvoiceNeedsACustomerStillActiveWhenSaved(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09")))
	gone := customerBody("SINAR")
	delete(gone, "code")
	gone["is_active"], gone["version"], gone["payment_term_id"] = false, w.sinar.Version, w.sinar.PaymentTerm.ID
	if res := updateCustomer(t, srv.URL, admin, w.sinar.ID, gone); res.status != http.StatusOK {
		t.Fatalf("deactivate customer: status %d; body %s", res.status, res.body)
	}

	for name, res := range map[string]response{
		"create": salesInvoices.create(t, srv.URL, admin, w.invoiceBody("2026-03-10", "2026-04-09")),
		"update": salesInvoices.update(t, srv.URL, admin, draft.ID, draft.Version, w.invoiceBody("2026-03-10", "2026-04-09")),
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
