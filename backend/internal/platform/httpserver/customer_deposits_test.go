package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

const customerDeposits documentClient = "/api/v1/customer-deposits"

type customerDeposit struct {
	ID          string  `json:"id"`
	DraftCode   string  `json:"draft_code"`
	Number      *string `json:"number"`
	Status      string  `json:"status"`
	Customer    ref     `json:"customer"`
	InvoiceDate string  `json:"invoice_date"`
	DueDate     string  `json:"due_date"`
	Description string  `json:"description"`
	Amount      string  `json:"amount"`
	TaxCode     *ref    `json:"tax_code"`
	DPPAmount   string  `json:"dpp_amount"`
	PPNAmount   string  `json:"ppn_amount"`
	Total       string  `json:"total"`
	// EstimatedPPh23 is absent unless the Customer withholds PPh 23.
	EstimatedPPh23 *string       `json:"estimated_pph23"`
	TaxInvoice     *taxInvoice   `json:"tax_invoice"`
	Settlement     *settlement   `json:"settlement"`
	Version        int           `json:"version"`
	Trail          documentTrail `json:"trail"`
}

// customerDepositBody is a Uang Muka Pelanggan of amount to SINAR, dated date.
func (w world) customerDepositBody(date, amount string, tax *taxCode) map[string]any {
	body := map[string]any{
		"customer_id": w.sinar.ID, "invoice_date": date, "due_date": "2026-12-31", "description": "Uang muka jasa", "amount": amount,
		"ppn_collected_by_customer": false,
	}
	if tax != nil {
		body["tax_code_id"] = tax.ID
	}
	return body
}

func (w world) createCustomerDeposit(t *testing.T, body map[string]any) customerDeposit {
	t.Helper()
	return decodeInto[customerDeposit](t, customerDeposits.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) postedCustomerDeposit(t *testing.T, body map[string]any) customerDeposit {
	t.Helper()
	draft := w.createCustomerDeposit(t, body)
	return decodeInto[customerDeposit](t, customerDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func (w world) getCustomerDeposit(t *testing.T, id string) customerDeposit {
	t.Helper()
	return decodeInto[customerDeposit](t, customerDeposits.mustGet(t, w.srv.URL, w.admin, id))
}

func depositReceipt(d customerDeposit, cash string) map[string]any {
	return paymentAllocation("CUSTOMER_DEPOSIT", d.ID, cash)
}

func TestPostingACustomerDepositWritesItsJournalAndTheCustomerOwesIt(t *testing.T) {
	w := newWorld(t)

	draft := w.createCustomerDeposit(t, w.customerDepositBody("2026-03-10", "10000000", &w.ppn))

	got := []string{draft.Amount, draft.DPPAmount, draft.PPNAmount, draft.Total}
	want := []string{"10000000", "9166667", "1100000", "11100000"}
	if !slices.Equal(got, want) || draft.Description != "Uang muka jasa" || draft.DraftCode != "DRAFT-0001" || draft.Status != "DRAFT" {
		t.Fatalf("draft = %v %q %s %s, want %v, DRAFT-0001 DRAFT", got, draft.Description, draft.DraftCode, draft.Status, want)
	}

	posted := decodeInto[customerDeposit](t, customerDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if posted.Number == nil || *posted.Number != "UMP/2026/03/0001" {
		t.Fatalf("number = %v, want UMP/2026/03/0001", posted.Number)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil || entry.SourceType != "CUSTOMER_DEPOSIT" || entry.SourceNumber != *posted.Number ||
		entry.Description != "Uang Muka Pelanggan UMP/2026/03/0001 - PT Sinar Jaya" {
		t.Fatalf("journal = %+v, want a CUSTOMER_DEPOSIT entry naming the deposit and Customer", entry)
	}
	wantLines := "1201 DEBIT IDR@1 11100000=11100000 - -; " +
		"2130 CREDIT IDR@1 10000000=10000000 - Uang muka jasa; " +
		"2101 CREDIT IDR@1 1100000=1100000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	if posted.Settlement == nil || posted.Settlement.summary() != "11100000 UNPAID " {
		t.Errorf("settlement = %q, want 11100000 UNPAID", posted.Settlement.summary())
	}

	voided := decodeInto[customerDeposit](t, customerDeposits.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Batal"))
	if voided.Status != "VOIDED" || w.accountBalance(t, w.receivables) != "0" || w.accountBalance(t, w.salesDeposit) != "0" {
		t.Errorf("after the void: %s, Piutang Usaha %s, Uang Muka %s, want VOIDED with both 0",
			voided.Status, w.accountBalance(t, w.receivables), w.accountBalance(t, w.salesDeposit))
	}
}

func TestACustomerDepositWithoutPPNPostsItsAmountAlone(t *testing.T) {
	w := newWorld(t)

	posted := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "5000000", nil))

	want := "1201 DEBIT IDR@1 5000000=5000000 - -; 2130 CREDIT IDR@1 5000000=5000000 - Uang muka jasa; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want || posted.TaxCode != nil || posted.PPNAmount != "0" {
		t.Errorf("journal lines = %s (tax %v PPN %s), want %s", got, posted.TaxCode, posted.PPNAmount, want)
	}
}

func TestACustomerDepositIsNeitherASalesInvoiceNorCorrectedByACreditNote(t *testing.T) {
	w := newWorld(t)
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")

	if res := salesInvoices.get(t, w.srv.URL, w.admin, deposit.ID); res.status != http.StatusNotFound {
		t.Errorf("a deposit read as a Faktur Penjualan: status %d, want 404", res.status)
	}
	if res := customerDeposits.get(t, w.srv.URL, w.admin, invoice.ID); res.status != http.StatusNotFound {
		t.Errorf("an invoice read as a Uang Muka Pelanggan: status %d, want 404", res.status)
	}
	if got := listedIDs(t, w, salesInvoices); !slices.Equal(got, []string{invoice.ID}) {
		t.Errorf("listed Faktur Penjualan = %v, want the invoice alone", got)
	}
	if got := listedIDs(t, w, customerDeposits); !slices.Equal(got, []string{deposit.ID}) {
		t.Errorf("listed Uang Muka Pelanggan = %v, want the deposit alone", got)
	}
	note := creditNoteBody(submittedInvoice{ID: deposit.ID}, "2026-03-20", "Batal", cancelLine(1, "1000"))
	res := creditNotes.create(t, w.srv.URL, w.admin, note)
	if got := res.fieldMessage(t, "sales_invoice_id"); got != "harus Faktur Penjualan yang terdaftar" {
		t.Errorf("Nota Kredit on a deposit: %q, want it refused as no Faktur Penjualan", got)
	}
}

func listedIDs(t *testing.T, w world, client documentClient) []string {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+string(client), nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("list %s: status %d body %s, want 200", client, res.status, res.body)
	}
	ids := []string{}
	for _, item := range decodeInto[struct{ Items []struct{ ID string } }](t, res).Items {
		ids = append(ids, item.ID)
	}
	return ids
}

func TestOneCustomerPaymentSettlesACustomerDepositAndASalesInvoiceWithPPh23WithheldOnBoth(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "10000000", &w.ppn))
	invoice := w.postedPlainInvoice(t, "2026-03-11", "4000000")

	open := w.openInvoices(t, w.sinar, "2026-03-31")
	if got, want := openInvoiceSummary(open), valueOf(deposit.Number)+" 11100000/11100000; "+valueOf(invoice.Number)+" 4000000/4000000; "; got != want {
		t.Errorf("open invoices = %q, want %q", got, want)
	}
	if open[0].Kind != "CUSTOMER_DEPOSIT" || open[0].EstimatedPPh23 != "200000" || open[0].Discount != "0" {
		t.Errorf("open deposit = %+v, want CUSTOMER_DEPOSIT with PPh 23 200000 and no discount", open[0])
	}

	// The deposit is paid net of PPh 23, the invoice in part.
	allocation := depositReceipt(deposit, "10900000")
	allocation["pph23_withheld"] = "200000"
	receipt := w.postedReceipt(t, bank, "2026-03-15", "11900000", allocation, invoiceAllocation(invoice, "1000000"))

	paid := w.getCustomerDeposit(t, deposit.ID)
	if want := "0 PAID " + valueOf(receipt.Number) + ":11100000"; paid.Settlement.summary() != want {
		t.Errorf("deposit settlement = %q, want %q", paid.Settlement.summary(), want)
	}
	certificates := w.certificates(t, nil)
	if len(certificates) != 1 || certificates[0].Invoice.Kind != "CUSTOMER_DEPOSIT" || certificates[0].Invoice.ID != deposit.ID ||
		certificates[0].Invoice.Number != valueOf(deposit.Number) || certificates[0].Amount != "200000" {
		t.Errorf("certificates = %+v, want one of 200000 on the deposit", certificates)
	}
	if got := w.accountBalance(t, w.receivables); got != "3000000 DEBIT" {
		t.Errorf("Piutang Usaha = %s, want 3000000", got)
	}
}

func TestACustomerDepositTakesNoEarlyPaymentDiscount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))

	allocation := depositReceipt(deposit, "990000")
	allocation["discount"] = "10000"
	res := customerPayments.create(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-11", "990000", allocation))

	if got := res.fieldMessage(t, "allocations.0.discount"); got != "Uang Muka Pelanggan tidak dapat diberi diskon pelunasan" {
		t.Errorf("discount on a deposit: %q", got)
	}
}

func TestAReceivedCustomerDepositIsVoidedOnlyAfterItsCustomerPayment(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))
	receipt := w.postedReceipt(t, bank, "2026-03-11", "400000", depositReceipt(deposit, "400000"))

	res := customerDeposits.mustRefuseVoid(t, w.srv.URL, w.admin, deposit.ID, deposit.Version, voidRefusal{
		date: "2026-03-20", reason: "Batal", code: "DOCUMENT_SETTLED", fields: []string{"customer_payment DOCUMENT_SETTLED"},
	})
	if message := res.postingMessage(t, "customer_payment"); !strings.Contains(message, valueOf(receipt.Number)) {
		t.Errorf("message = %q, want it to name %s", message, valueOf(receipt.Number))
	}

	customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, "2026-03-15", "Salah")
	voided := decodeInto[customerDeposit](t, customerDeposits.mustVoid(t, w.srv.URL, w.admin, deposit.ID, deposit.Version, "2026-03-20", "Batal"))
	if voided.Status != "VOIDED" || w.accountBalance(t, w.receivables) != "0" {
		t.Errorf("after both voids: %s, Piutang Usaha %s", voided.Status, w.accountBalance(t, w.receivables))
	}
}

func recordDepositTaxInvoice(t *testing.T, w world, cookie *http.Cookie, id, number, date string) response {
	t.Helper()
	return call(t, http.MethodPut, w.srv.URL+string(customerDeposits)+"/"+id+"/tax-invoice", map[string]any{"number": number, "date": date}, cookie)
}

func TestOneFakturPajakNumberBelongsToOneSalesInvoiceOrCustomerDeposit(t *testing.T) {
	w := newWorld(t)
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", &w.ppn))
	invoice := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "1000000", &w.ppn))
	const taken = "sudah dicatat pada Faktur Penjualan atau Uang Muka Pelanggan lain"

	if res := recordDepositTaxInvoice(t, w, w.admin, deposit.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusOK {
		t.Fatalf("record on the deposit: status %d body %s", res.status, res.body)
	}
	if got := recordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, taxInvoiceNumber, "2026-03-12").fieldMessage(t, "number"); got != taken {
		t.Errorf("the deposit's number on an invoice: %q", got)
	}
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, invoice.ID, otherTaxInvoiceNumber, "2026-03-12")
	if got := recordDepositTaxInvoice(t, w, w.admin, deposit.ID, otherTaxInvoiceNumber, "2026-03-12").fieldMessage(t, "number"); got != taken {
		t.Errorf("the invoice's number on the deposit: %q", got)
	}
	if got := w.getCustomerDeposit(t, deposit.ID); got.TaxInvoice == nil || got.TaxInvoice.Number != taxInvoiceNumber {
		t.Errorf("tax invoice of the deposit = %+v", got.TaxInvoice)
	}
}

func TestRecordingTheFakturPajakOfACustomerDepositAlsoNeedsItsReadPermission(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pajak@jsm.co.id", map[string][]string{"Staf Pajak": {"sales_invoice.read", "faktur_pajak.update"}})
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", &w.ppn))

	res := recordDepositTaxInvoice(t, w, loginAs(t, w.srv.URL, "pajak@jsm.co.id"), deposit.ID, taxInvoiceNumber, "2026-03-12")

	if res.status != http.StatusForbidden {
		t.Errorf("without customer_deposit.read: status %d body %s, want 403", res.status, res.body)
	}
}

func TestVATReportCountsACustomerDepositByFakturPajakOrByItsFirstMoney(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "12000000", &w.ppn))
	row := *deposit.Number + " 11000000 1320000"

	march := w.vatReportOf(t, "2026-03")
	wantSection(t, "march output before receipt", march.Output, "0", "0")
	wantSection(t, "march not received", march.OutputNotReceived, "11000000", "1320000", row)

	// The first money arrives in April, in two parts.
	w.postedReceipt(t, bank, "2026-04-05", "1000000", depositReceipt(deposit, "1000000"))
	w.postedReceipt(t, bank, "2026-05-05", "1000000", depositReceipt(deposit, "1000000"))

	march = w.vatReportOf(t, "2026-03")
	wantSection(t, "march not received after receipt", march.OutputNotReceived, "0", "0")
	wantSection(t, "march output after receipt", march.Output, "0", "0")
	april := w.vatReportOf(t, "2026-04")
	wantSection(t, "april output", april.Output, "11000000", "1320000", row)
	if got := april.Output.Rows[0]; got.Kind != "CUSTOMER_DEPOSIT" || got.TaxInvoiceNumber != nil {
		t.Errorf("april row = %+v, want an unfaktured CUSTOMER_DEPOSIT", got)
	}
	wantSection(t, "may output", w.vatReportOf(t, "2026-05").Output, "0", "0")

	// A Faktur Pajak puts it in the month of its date, money or not.
	if res := recordDepositTaxInvoice(t, w, w.admin, deposit.ID, taxInvoiceNumber, "2026-03-12"); res.status != http.StatusOK {
		t.Fatalf("record: status %d body %s", res.status, res.body)
	}
	wantSection(t, "march output by faktur", w.vatReportOf(t, "2026-03").Output, "11000000", "1320000", row)
	wantSection(t, "april output by faktur", w.vatReportOf(t, "2026-04").Output, "0", "0")
}

// A receipt voided within its own month never counted the Uang Muka there: once the deposit is voided
// too, "Dibatalkan sesudah masa ini" lists it in the Masa that had counted it.
func TestVATReportOfAVoidedCustomerDepositLeavesOutAReceiptVoidedInItsOwnMonth(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "12000000", &w.ppn))
	mistake := w.postedReceipt(t, bank, "2026-03-11", "1000000", depositReceipt(deposit, "1000000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, mistake.ID, mistake.Version, "2026-03-12", "Salah input")
	receipt := w.postedReceipt(t, bank, "2026-04-05", "1000000", depositReceipt(deposit, "1000000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, "2026-06-01", "Batal kontrak")
	current := w.getCustomerDeposit(t, deposit.ID)
	customerDeposits.mustVoid(t, w.srv.URL, w.admin, deposit.ID, current.Version, "2026-06-02", "Batal kontrak")

	if got := voidedLines(w.vatReportOf(t, "2026-03").VoidedLater); len(got) != 0 {
		t.Errorf("march voided later = %q, want none", got)
	}
	if got, want := voidedLines(w.vatReportOf(t, "2026-04").VoidedLater), []string{*deposit.Number + " 1320000 2026-06-02"}; !slices.Equal(got, want) {
		t.Errorf("april voided later = %q, want %q", got, want)
	}
}

func TestReceivablesAgingCountsCustomerDepositsAndEqualsArTrade(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "5000000", nil))
	w.postedPlainInvoice(t, "2026-03-10", "4000000")
	w.postedReceipt(t, bank, "2026-03-20", "2000000", depositReceipt(deposit, "2000000"))

	aging := w.agingOn(t, "2026-03-31")

	if aging.Totals.Balance != "7000000" || !decimal.RequireFromString(aging.Totals.Balance).Equal(w.arTradeBalance(t, "2026-03-31")) {
		t.Errorf("aging balance = %s, ledger %s, want both 7000000", aging.Totals.Balance, w.arTradeBalance(t, "2026-03-31"))
	}
	var kinds []string
	for _, i := range aging.Customers[0].Invoices {
		kinds = append(kinds, i.Kind)
	}
	slices.Sort(kinds)
	if want := []string{"CUSTOMER_DEPOSIT", "SALES_INVOICE"}; !slices.Equal(kinds, want) {
		t.Errorf("aging kinds = %v, want %v", kinds, want)
	}
}

func TestACustomerDepositIsRefusedAtSubmitWithoutItsMappingOrANominal(t *testing.T) {
	t.Run("SALES_DEPOSIT unmapped", func(t *testing.T) {
		w := newWorld(t, apptest.Unmapped(finance.AccountMappingSalesDeposit))
		draft := w.createCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))

		problem := customerDeposits.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)

		if problem.code != "ACCOUNT_MAPPING_MISSING" {
			t.Errorf("submit = %+v, want ACCOUNT_MAPPING_MISSING", problem)
		}
	})
	t.Run("zero Nominal", func(t *testing.T) {
		w := newWorld(t)
		draft := w.createCustomerDeposit(t, w.customerDepositBody("2026-03-10", "0", nil))

		res := customerDeposits.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

		if got := res.postingMessage(t, "amount"); got != "harus lebih dari 0" {
			t.Errorf("submit of 0: %q; body %s", got, res.body)
		}
	})
}

func TestACustomerDepositDraftNamesItsFieldsAsItsFormDoes(t *testing.T) {
	w := newWorld(t)
	body := w.customerDepositBody("2026-03-10", "-1", nil)
	body["due_date"], body["description"] = "2026-03-01", strings.Repeat("a", 501)

	res := customerDeposits.create(t, w.srv.URL, w.admin, body)

	for field, want := range map[string]string{
		"amount": "tidak boleh negatif", "description": "paling banyak 500 karakter", "due_date": "tidak boleh lebih awal dari tanggal uang muka",
	} {
		if got := res.fieldMessage(t, field); got != want {
			t.Errorf("%s = %q, want %q; body %s", field, got, want, res.body)
		}
	}
}

func TestCashLinesCannotPostToTheSalesDepositAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[cashMovement](t, kasMasuk.client.mustCreate(t, w.srv.URL, w.admin,
		kasMasuk.body(bank, "2026-03-15", "PT Sinar Jaya", kasMasuk.line(w.salesDeposit, "1000000", "Uang muka"))))

	res := kasMasuk.client.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	if got := res.postingMessage(t, "lines.0.account_id"); !strings.Contains(got, "Uang Muka Pelanggan") {
		t.Errorf("submit of a Kas Masuk line on 2130: %q, want it to point at Uang Muka Pelanggan; body %s", got, res.body)
	}
}

// An Account can change type before it has journal lines, so a Revenue Account an Item already names
// can come to be the SALES_DEPOSIT one.
func TestASalesInvoiceLineCannotPostToTheSalesDepositAccount(t *testing.T) {
	w := newWorld(t, marchClock(), apptest.Unmapped(finance.AccountMappingSalesDeposit))
	srv, admin := w.srv, w.admin
	later := createAccount(t, srv.URL, admin, map[string]any{"code": "4199", "name": "Titipan", "account_type": "REVENUE", "is_postable": true, "report_line": "REVENUE"})
	body := w.itemBody("TITIP")
	body["revenue_account_id"] = later.ID
	item := createItem(t, srv.URL, admin, body)
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, srv.URL, admin,
		w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(item, "1", "1000000", nil))))
	retyped := changeOf(later)
	retyped["account_type"] = "LIABILITY"
	retyped["report_line"] = "OTHER_CURRENT_LIABILITIES"
	if res := updateAccount(t, srv.URL, admin, later.ID, retyped); res.status != http.StatusOK {
		t.Fatalf("retype 4199: status %d; body %s", res.status, res.body)
	}
	if res := mapAccount(t, srv.URL, admin, "SALES_DEPOSIT", later.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map SALES_DEPOSIT to 4199: status %d; body %s", res.status, res.body)
	}

	res := salesInvoices.transition(t, srv.URL, admin, "submit", draft.ID, draft.Version)

	if got := res.postingMessage(t, "lines.0.revenue_account_id"); !strings.Contains(got, "Uang Muka Pelanggan") {
		t.Errorf("submit of a Faktur line on the deposit account: %q, want it to point at Uang Muka Pelanggan; body %s", got, res.body)
	}
}

func TestAnInvoiceHandoverCarriesSalesInvoicesAndCustomerDeposits(t *testing.T) {
	w := newWorld(t, marchClock())
	invoice := postedServices(t, w.srv.URL, w.admin, w)
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))

	offered := decodeInto[handoverOptions](t, call(t, http.MethodGet, w.srv.URL+handoversURL+"/form-options?customer_id="+w.sinar.ID, nil, w.admin))
	if len(offered.Invoices) != 2 {
		t.Fatalf("offered = %+v, want the Faktur and the Uang Muka", offered.Invoices)
	}
	got := mustCreateHandover(t, w.served, w.handoverBody("2026-03-12", invoice.ID, deposit.ID))
	kinds := map[string]string{}
	for _, i := range got.Invoices {
		kinds[i.ID] = i.Kind
	}
	if kinds[invoice.ID] != "SALES_INVOICE" || kinds[deposit.ID] != "CUSTOMER_DEPOSIT" || got.Total != "14320000" {
		t.Errorf("kinds %v total %s", kinds, got.Total)
	}
	refusedOn(t, createHandover(t, w.served, w.admin, w.handoverBody("2026-03-13", deposit.ID)), "invoice_ids",
		"UMP/2026/03/0001 sudah ada di Tanda Terima TTF/2026/03/0001")
}

func TestAnInvoiceHandoverOffersOnlyTheDocumentsTheUserMayRead(t *testing.T) {
	w := newWorld(t, marchClock())
	invoice := postedServices(t, w.srv.URL, w.admin, w)
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", nil))
	grantUser(t, w.Pool, "faktur@jsm.co.id", map[string][]string{"FAKTUR": {"invoice_handover.create", "sales_invoice.read"}})
	grantUser(t, w.Pool, "muka@jsm.co.id", map[string][]string{"MUKA": {"invoice_handover.create", "customer_deposit.read"}})

	for _, c := range []struct{ email, offered, refused string }{
		{"faktur@jsm.co.id", invoice.ID, deposit.ID},
		{"muka@jsm.co.id", deposit.ID, invoice.ID},
	} {
		user := loginAs(t, w.srv.URL, c.email)
		options := decodeInto[handoverOptions](t, call(t, http.MethodGet, w.srv.URL+handoversURL+"/form-options?customer_id="+w.sinar.ID, nil, user))
		if len(options.Customers) != 1 || len(options.Invoices) != 1 || options.Invoices[0].ID != c.offered {
			t.Errorf("%s: options = %+v", c.email, options)
		}
		refusedOn(t, createHandover(t, w.served, user, w.handoverBody("2026-03-12", c.refused)), "invoice_ids", "terdaftar")
	}

	grantUser(t, w.Pool, "buat@jsm.co.id", map[string][]string{"BUAT": {"invoice_handover.create"}})
	options := decodeInto[handoverOptions](t, call(t, http.MethodGet, w.srv.URL+handoversURL+"/form-options?customer_id="+w.sinar.ID, nil,
		loginAs(t, w.srv.URL, "buat@jsm.co.id")))
	if len(options.Customers) != 0 || len(options.Invoices) != 0 {
		t.Errorf("without a read permission: options = %+v", options)
	}
}
