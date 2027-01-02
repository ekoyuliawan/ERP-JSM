package httpserver_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const customerPayments documentClient = "/api/v1/customer-payments"

// invoiceRef names the open invoice an allocation settles: a Sales Invoice, or one row (old
// invoice) of a POSTED Opening Receivable.
type invoiceRef struct {
	Kind        string `json:"kind"`
	ID          string `json:"id"`
	Number      string `json:"number"`
	InvoiceDate string `json:"invoice_date"`
	DueDate     string `json:"due_date"`
}

type allocation struct {
	LineNo        int        `json:"line_no"`
	Invoice       invoiceRef `json:"invoice"`
	Cash          string     `json:"cash"`
	Discount      string     `json:"discount"`
	PPh23Withheld string     `json:"pph23_withheld"`
	CreditUsed    string     `json:"credit_used"`
	Settled       string     `json:"settled"`
	// Outstanding and PendingPayments are told only while the payment is not posted.
	Outstanding     *string          `json:"outstanding"`
	PendingPayments []pendingReceipt `json:"pending_payments"`
}

type customerPayment struct {
	ID           string        `json:"id"`
	DraftCode    string        `json:"draft_code"`
	Number       *string       `json:"number"`
	Status       string        `json:"status"`
	Customer     ref           `json:"customer"`
	CashAccount  ref           `json:"cash_account"`
	DocumentDate string        `json:"document_date"`
	CashReceived string        `json:"cash_received"`
	Reference    string        `json:"reference"`
	Notes        string        `json:"notes"`
	Currency     currency      `json:"currency"`
	ExchangeRate string        `json:"exchange_rate"`
	Allocations  []allocation  `json:"allocations"`
	TotalSettled string        `json:"total_settled"`
	Overpayment  string        `json:"overpayment"`
	Version      int           `json:"version"`
	Trail        documentTrail `json:"trail"`
}

// settlement is how much of a POSTED invoice is still open and the Penerimaan Pelanggan that
// settled the rest.
type settlement struct {
	Outstanding string `json:"outstanding"`
	Status      string `json:"status"`
	Payments    []struct {
		CustomerPaymentID string `json:"customer_payment_id"`
		Number            string `json:"number"`
		DocumentDate      string `json:"document_date"`
		Settled           string `json:"settled"`
	} `json:"payments"`
	CreditNotes []struct {
		CreditNoteID string `json:"credit_note_id"`
		Number       string `json:"number"`
		DocumentDate string `json:"document_date"`
		Total        string `json:"total"`
		Reduction    string `json:"reduction"`
	} `json:"credit_notes"`
	PendingPayments []pendingReceipt `json:"pending_payments"`
}

type openInvoice struct {
	Kind        string `json:"kind"`
	ID          string `json:"id"`
	Number      string `json:"number"`
	InvoiceDate string `json:"invoice_date"`
	DueDate     string `json:"due_date"`
	Total       string `json:"total"`
	Outstanding string `json:"outstanding"`
	// EstimatedPPh23 is what is left of the invoice's estimated PPh 23 (Perkiraan PPh 23).
	EstimatedPPh23 string `json:"estimated_pph23"`
	// Discount is the early payment discount (Diskon pelunasan) the invoice's frozen term gives on the date asked.
	Discount        string           `json:"discount"`
	PendingPayments []pendingReceipt `json:"pending_payments"`
}

// pendingReceipt is another Diajukan Penerimaan Pelanggan that names an invoice.
type pendingReceipt struct {
	CustomerPaymentID string `json:"customer_payment_id"`
	DraftCode         string `json:"draft_code"`
	Approved          bool   `json:"approved"`
	Settled           string `json:"settled"`
}

// receipts renders pending receipts as "draft code:settled[ approved],..." so it compares at once;
// "absent" where the list is missing.
func receipts(payments []pendingReceipt) string {
	if payments == nil {
		return "absent"
	}
	parts := make([]string, 0, len(payments))
	for _, p := range payments {
		part := p.DraftCode + ":" + p.Settled
		if p.Approved {
			part += " approved"
		}
		parts = append(parts, part)
	}
	return strings.Join(parts, ",")
}

// summary renders s as "outstanding status number:settled, ..." so it compares at once.
func (s *settlement) summary() string {
	if s == nil {
		return "-"
	}
	parts := make([]string, 0, len(s.Payments))
	for _, p := range s.Payments {
		parts = append(parts, p.Number+":"+p.Settled)
	}
	return s.Outstanding + " " + s.Status + " " + strings.Join(parts, ",")
}

// paymentAllocation settles cash of the invoice id of kind.
func paymentAllocation(kind, id, cash string) map[string]any {
	return map[string]any{"invoice_kind": kind, "invoice_id": id, "cash": cash}
}

func invoiceAllocation(i submittedInvoice, cash string) map[string]any {
	return paymentAllocation("SALES_INVOICE", i.ID, cash)
}

// paymentBody is a Penerimaan Pelanggan of c into bank on date, of cashReceived, settling allocations.
func paymentBody(c customer, bank cashAccount, date, cashReceived string, allocations ...map[string]any) map[string]any {
	if allocations == nil {
		allocations = []map[string]any{}
	}
	return map[string]any{
		"customer_id": c.ID, "cash_account_id": bank.ID, "document_date": date,
		"cash_received": cashReceived, "allocations": allocations,
	}
}

// postedReceipt posts a receipt of cashReceived on date into bank over allocations.
func (w world) postedReceipt(t *testing.T, bank cashAccount, date, cashReceived string, allocations ...map[string]any) customerPayment {
	t.Helper()
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, date, cashReceived, allocations...)))
	return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// postedPlainInvoice posts an invoice of c's amount (no PPN) dated date, due 30 days on.
func (w world) postedPlainInvoice(t *testing.T, date, amount string) submittedInvoice {
	t.Helper()
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin,
		w.invoiceBody(date, "2026-12-31", invoiceLine(w.jasa, "1", amount, nil))))
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// postedOldInvoices posts an Opening Receivable of lines dated 1 January 2026.
func (w world) postedOldInvoices(t *testing.T, lines ...map[string]any) openingReceivable {
	t.Helper()
	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, w.srv.URL, w.admin, openingBody("2026-01-01", lines...)))
	return decodeInto[openingReceivable](t, openingReceivables.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func (w world) openInvoices(t *testing.T, c customer, date string) []openInvoice {
	t.Helper()
	query := url.Values{"customer_id": {c.ID}, "date": {date}}
	res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+"/open-invoices?"+query.Encode(), nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("open invoices of %s on %s: status %d, want 200; body %s", c.Code, date, res.status, res.body)
	}
	return decodeInto[struct {
		Items []openInvoice `json:"items"`
	}](t, res).Items
}

func openInvoiceSummary(items []openInvoice) string {
	out := ""
	for _, i := range items {
		out += i.Number + " " + i.Outstanding + "/" + i.Total + "; "
	}
	return out
}

func (w world) invoiceSettlement(t *testing.T, i submittedInvoice) *settlement {
	t.Helper()
	return decodeInto[struct {
		Settlement *settlement `json:"settlement"`
	}](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, i.ID)).Settlement
}

func (w world) oldInvoiceSettlement(t *testing.T, d openingReceivable, lineNo int) *settlement {
	t.Helper()
	return decodeInto[struct {
		Lines []struct {
			Settlement *settlement `json:"settlement"`
		} `json:"lines"`
	}](t, openingReceivables.mustGet(t, w.srv.URL, w.admin, d.ID)).Lines[lineNo-1].Settlement
}

func TestACustomerPaymentSettlesPartAndManyInvoicesAndIsNumberedPerCashAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "3000000", "0"))
	first := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	second := w.postedPlainInvoice(t, "2026-03-12", "4000000")

	if got, want := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-03-31")),
		"FP/2025/0117 3000000/3000000; "+valueOf(first.Number)+" 10000000/10000000; "+valueOf(second.Number)+" 4000000/4000000; "; got != want {
		t.Errorf("open invoices = %q, want %q (old first, then by due date)", got, want)
	}
	if got := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-03-11")); strings.Contains(got, valueOf(second.Number)) {
		t.Errorf("open invoices on 11 Mar 2026 = %q, want none dated after the receipt", got)
	}

	oldLineID := old.Lines[0].ID
	body := paymentBody(w.sinar, bank, "2026-03-31", "6000000",
		invoiceAllocation(first, "4000000"), paymentAllocation("OPENING_RECEIVABLE", oldLineID, "2000000"))
	body["reference"], body["notes"] = "TRF-0042", "Cicilan Maret"
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, body))
	if draft.Status != "DRAFT" || draft.Number != nil || draft.CashReceived != "6000000" || draft.TotalSettled != "6000000" ||
		draft.Customer.Code != "SINAR" || draft.CashAccount.Code != "BCA" || draft.Currency.Code != "IDR" || len(draft.Allocations) != 2 ||
		draft.Reference != "TRF-0042" || draft.Notes != "Cicilan Maret" {
		t.Fatalf("draft = %+v, want a DRAFT of SINAR into BCA, 6000000 settling 2 invoices in IDR", draft)
	}
	if a := draft.Allocations[1]; a.Invoice.Kind != "OPENING_RECEIVABLE" || a.Invoice.Number != "FP/2025/0117" || a.Cash != "2000000" ||
		a.Discount != "0" || a.PPh23Withheld != "0" || a.CreditUsed != "0" || a.Settled != "2000000" || a.LineNo != 2 {
		t.Errorf("second allocation = %+v, want 2000000 cash settling the old invoice FP/2025/0117 with the other components 0", a)
	}

	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != "PP/BCA/2026/03/0001" {
		t.Fatalf("posted = %s %s, want POSTED as PP/BCA/2026/03/0001", posted.Status, valueOf(posted.Number))
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted payment has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "CUSTOMER_PAYMENT" || entry.EntryDate != "2026-03-31" || entry.Description != "Penerimaan Pelanggan PP/BCA/2026/03/0001 dari PT Sinar Jaya" {
		t.Errorf("entry = %s %s %q, want CUSTOMER_PAYMENT on 31 Mar 2026 described by its number and Customer", entry.SourceType, entry.EntryDate, entry.Description)
	}
	if got, want := entryLineSummary(entry.Lines), "1101 DEBIT IDR@1 6000000=6000000 - -; 1201 CREDIT IDR@1 6000000=6000000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}

	if got, want := w.invoiceSettlement(t, first).summary(), "6000000 PARTIAL PP/BCA/2026/03/0001:4000000"; got != want {
		t.Errorf("settlement of the first invoice = %q, want %q", got, want)
	}
	if got, want := w.oldInvoiceSettlement(t, old, 1).summary(), "1000000 PARTIAL PP/BCA/2026/03/0001:2000000"; got != want {
		t.Errorf("settlement of the old invoice = %q, want %q", got, want)
	}
	if got := w.invoiceSettlement(t, second).summary(); got != "4000000 UNPAID " {
		t.Errorf("settlement of the untouched invoice = %q, want it all outstanding and UNPAID", got)
	}

	// A second receipt in April: the Cash Account counts per month again, and an invoice paid to the last rupiah is PAID.
	next := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-04-01", "7000000",
		invoiceAllocation(first, "6000000"), invoiceAllocation(second, "1000000"))))
	nextPosted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, next.ID, next.Version))
	if valueOf(nextPosted.Number) != "PP/BCA/2026/04/0001" {
		t.Errorf("second payment number = %s, want PP/BCA/2026/04/0001", valueOf(nextPosted.Number))
	}
	if got, want := w.invoiceSettlement(t, first).summary(), "0 PAID PP/BCA/2026/03/0001:4000000,PP/BCA/2026/04/0001:6000000"; got != want {
		t.Errorf("settlement of the first invoice = %q, want %q", got, want)
	}
	if got, want := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-04-30")),
		"FP/2025/0117 1000000/3000000; "+valueOf(second.Number)+" 3000000/4000000; "; got != want {
		t.Errorf("open invoices = %q, want %q: a PAID invoice is no longer open", got, want)
	}

	voided := decodeInto[customerPayment](t, customerPayments.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah input"))
	if voided.Status != "VOIDED" || valueOf(voided.Number) != "PP/BCA/2026/03/0001" || voided.Trail.ReversalJournalEntry == nil ||
		voided.Trail.ReversalJournalEntry.EntryDate != "2026-04-02" {
		t.Fatalf("voided = %s %s reversal %+v, want VOIDED keeping its number with a Jurnal Pembalik on 2 Apr 2026", voided.Status, valueOf(voided.Number), voided.Trail.ReversalJournalEntry)
	}
	if got, want := entryLineSummary(voided.Trail.ReversalJournalEntry.Lines), "1101 CREDIT IDR@1 6000000=6000000 - -; 1201 DEBIT IDR@1 6000000=6000000 - -; "; got != want {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, want)
	}
	if got, want := w.invoiceSettlement(t, first).summary(), "4000000 PARTIAL PP/BCA/2026/04/0001:6000000"; got != want {
		t.Errorf("settlement of the first invoice after the void = %q, want %q: the void gives the invoice its balance back", got, want)
	}
	if got, want := w.oldInvoiceSettlement(t, old, 1).summary(), "3000000 UNPAID "; got != want {
		t.Errorf("settlement of the old invoice after the void = %q, want %q", got, want)
	}
}

func TestACustomerPaymentDraftIsRefusedForWhatNoDraftMayHold(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	missing := "01926f1e-0000-7000-8000-000000000000"
	reserved := invoiceAllocation(invoice, "1000")
	reserved["discount"], reserved["pph23_withheld"], reserved["credit_used"] = "1.005", "-2", "-3"

	body := paymentBody(w.sinar, bank, "2026-03-31", "-1",
		invoiceAllocation(invoice, "1000.005"), invoiceAllocation(invoice, "1000"), paymentAllocation("SALES_INVOICE", missing, "1000"),
		reserved, paymentAllocation("SALES_INVOICE", invoice.ID, "-5"))
	body["customer_id"] = missing

	got := customerPayments.create(t, w.srv.URL, w.admin, body).invalidFields(t)

	want := []string{
		"allocations.0.cash", "allocations.1.invoice_id", "allocations.2.invoice_id", "allocations.3.credit_used", "allocations.3.discount",
		"allocations.3.pph23_withheld", "allocations.3.invoice_id", "allocations.4.cash", "allocations.4.invoice_id", "cash_received", "customer_id",
	}
	slices.Sort(want)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields = %q\nwant %q", got, want)
	}
}

// An allocation that no longer holds is refused at submit and again at post, all at once, and the
// payment stays as it was.
func TestACustomerPaymentIsRefusedAtSubmitForWhatItsRulesDemandAllAtOnce(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	later := w.postedPlainInvoice(t, "2026-04-10", "1000000")
	otherDraft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, map[string]any{
		"customer_id": other.ID, "invoice_date": "2026-03-10", "due_date": "2026-04-09",
		"ppn_collected_by_customer": false,
		"lines":                     []map[string]any{invoiceLine(w.jasa, "1", "500000", nil)},
	}))
	otherInvoice := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, otherDraft.ID, otherDraft.Version))
	unposted := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09", invoiceLine(w.jasa, "1", "1000", nil))))

	cases := []struct {
		name   string
		body   map[string]any
		fields []string
		note   string
	}{
		{"no allocation", paymentBody(w.sinar, bank, "2026-03-31", "0"), []string{"allocations "}, "Uang Muka Pelanggan"},
		{"more than the invoice owes", paymentBody(w.sinar, bank, "2026-03-31", "10000001", invoiceAllocation(invoice, "10000001")), []string{"allocations.0.cash "}, "Dilunasi 10.000.001,00 melebihi sisa"},
		{"an invoice of another Customer", paymentBody(w.sinar, bank, "2026-03-31", "500000", invoiceAllocation(otherInvoice, "500000")), []string{"allocations.0.invoice_id "}, "Pelanggan"},
		{"an invoice dated after the receipt", paymentBody(w.sinar, bank, "2026-03-31", "1000", invoiceAllocation(later, "1000")), []string{"allocations.0.invoice_id "}, "tanggal"},
		{"an invoice not posted", paymentBody(w.sinar, bank, "2026-03-31", "1000", paymentAllocation("SALES_INVOICE", unposted.ID, "1000")), []string{"allocations.0.invoice_id "}, "belum diposting atau sudah dibatalkan"},
		{"cash received that is not the cash allocated", paymentBody(w.sinar, bank, "2026-03-31", "900", invoiceAllocation(invoice, "1000")), []string{"cash_received "}, "Tunai diterima 900,00 kurang dari jumlah Tunai alokasi 1.000,00"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, tc.body))
			res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
			if got := res.postingProblem(t).fields; !slices.Equal(got, tc.fields) {
				t.Errorf("fields = %v, want %v; body %s", got, tc.fields, res.body)
			}
			if message := res.postingMessage(t, strings.TrimSpace(tc.fields[0])); !strings.Contains(message, tc.note) {
				t.Errorf("message of %s = %q, want it to name %q", tc.fields[0], message, tc.note)
			}
		})
	}

	t.Run("a Cash Account switched off and a Customer deactivated while it waits", func(t *testing.T) {
		draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "1000", invoiceAllocation(invoice, "1000"))))
		submitted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
		setCashAccountActive(t, w.served, bank, false)
		w.deactivateCustomer(t, w.sinar)

		problem := customerPayments.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version).postingProblem(t)

		if want := []string{"cash_account_id "}; !slices.Equal(problem.fields, want) {
			t.Errorf("fields = %v, want %v", problem.fields, want)
		}
		after := decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, draft.ID))
		if after.Status != "SUBMITTED" || after.Number != nil {
			t.Errorf("after the refused post: %s %v, want it SUBMITTED without a number", after.Status, after.Number)
		}
	})
}

// deactivateCustomer switches c off, as an Administrator does once nothing more is sold to it.
func (w world) deactivateCustomer(t *testing.T, c customer) {
	t.Helper()
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+c.ID, customerChange(c, map[string]any{"is_active": false}))
}

// offeredPaymentCustomers are the ids of the Customers the form of a new Penerimaan Pelanggan offers.
func (w world) offeredPaymentCustomers(t *testing.T) []string {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+"/form-options", nil, w.admin)
	offered := decodeInto[struct {
		Customers []ref `json:"customers"`
	}](t, res).Customers
	ids := make([]string, 0, len(offered))
	for _, c := range offered {
		ids = append(ids, c.ID)
	}
	return ids
}

func TestAnInactiveCustomerStillOwingAnInvoiceIsOfferedAndItsReceiptPosted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-31", "400000", invoiceAllocation(invoice, "400000"))))
	submitted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	w.deactivateCustomer(t, w.sinar)

	if offered := w.offeredPaymentCustomers(t); !slices.Contains(offered, w.sinar.ID) {
		t.Errorf("customers offered = %v, want the deactivated one still owing", offered)
	}
	// The one waiting when it was deactivated posts, and a new one is submitted and posted after.
	customerPayments.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)
	// What it pays beyond the invoice is Lebih bayar, as of any Customer.
	posted := w.postedReceipt(t, bank, "2026-03-31", "700000", invoiceAllocation(invoice, "600000"))
	if posted.Status != "POSTED" || posted.Overpayment != "100000" {
		t.Errorf("receipt = %s with Lebih bayar %s, want POSTED with 100000", posted.Status, posted.Overpayment)
	}
}

func TestADeactivatedCustomerOwingOnlyAnOldInvoiceIsStillOfferedAndPaid(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-OLD", "2025-12-10", "2026-01-09", "1000", "0"))
	w.deactivateCustomer(t, w.sinar)

	if offered := w.offeredPaymentCustomers(t); !slices.Contains(offered, w.sinar.ID) {
		t.Errorf("customers offered = %v, want the deactivated one still owing an old invoice", offered)
	}
	posted := w.postedReceipt(t, bank, "2026-03-15", "1000", paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "1000"))
	if posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED", posted.Status)
	}
}

func TestADeactivatedCustomerOwingNothingIsNotOfferedToPay(t *testing.T) {
	cases := []struct {
		name   string
		settle func(t *testing.T, w world, bank cashAccount)
	}{
		{"its invoice paid", func(t *testing.T, w world, bank cashAccount) {
			w.paidInvoice(t, bank, "2026-03-10", "1000000", "2026-03-15", "1000000")
		}},
		{"its invoice cancelled by a Nota Kredit", func(t *testing.T, w world, _ cashAccount) {
			w.postedCreditNote(t, w.postedPlainInvoice(t, "2026-03-10", "1000000"), "2026-03-15", "1000000")
		}},
		{"its old invoice paid", func(t *testing.T, w world, bank cashAccount) {
			old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-OLD", "2025-12-10", "2026-01-09", "1000", "0"))
			w.postedReceipt(t, bank, "2026-03-15", "1000", paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "1000"))
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t)
			bank := createCashAccount(t, w.served, bca("BCA", w.cash))
			tc.settle(t, w, bank)
			w.deactivateCustomer(t, w.sinar)

			if offered := w.offeredPaymentCustomers(t); slices.Contains(offered, w.sinar.ID) {
				t.Errorf("customers offered = %v, want the deactivated one owing nothing left out", offered)
			}
		})
	}
}

func TestPostingCannotSettleMoreThanWhatIsLeftOfAnInvoiceAfterAnotherPaymentPosted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	submit := func(cash string) customerPayment {
		draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", cash, invoiceAllocation(invoice, cash))))
		return decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	}
	first, second := submit("700000"), submit("700000")

	customerPayments.mustTransition(t, w.srv.URL, w.admin, "post", first.ID, first.Version)
	problem := customerPayments.transition(t, w.srv.URL, w.admin, "post", second.ID, second.Version).postingProblem(t)

	if want := []string{"allocations.0.cash "}; !slices.Equal(problem.fields, want) {
		t.Errorf("fields = %v, want %v: only 300000 is left of the invoice", problem.fields, want)
	}
}

func TestVoidingAnInvoiceThatAPaymentSettledIsRefusedNamingThePayment(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-1", "2025-12-01", "2025-12-31", "500000", "0"))
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "600000",
		invoiceAllocation(invoice, "100000"), paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "500000"))))
	payment := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	number := valueOf(payment.Number)

	for name, void := range map[string]func() response{
		"a Faktur Penjualan": func() response {
			return salesInvoices.void(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-02", "Salah harga")
		},
		"a Saldo Awal Piutang": func() response {
			return openingReceivables.void(t, w.srv.URL, w.admin, old.ID, old.Version, "2026-04-02", "Salah input")
		},
	} {
		t.Run(name, func(t *testing.T) {
			res := void()
			if problem := res.postingProblem(t); problem.code != "DOCUMENT_SETTLED" || !slices.Equal(problem.fields, []string{"customer_payment DOCUMENT_SETTLED"}) {
				t.Errorf("void refusal = %s %v, want DOCUMENT_SETTLED on customer_payment; body %s", problem.code, problem.fields, res.body)
			}
			if message := res.postingMessage(t, "customer_payment"); !strings.Contains(message, number) {
				t.Errorf("message = %q, want it to name %s", message, number)
			}
		})
	}

	customerPayments.mustVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-04-02", "Salah input")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-03", "Salah harga")
	openingReceivables.mustVoid(t, w.srv.URL, w.admin, old.ID, old.Version, "2026-04-03", "Salah input")
}

func TestTheRefusedVoidOfAnOpeningReceivableNamesAPaymentOfTwoOfItsRowsOnce(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	old := w.postedOldInvoices(t,
		openingLine(w.sinar, "FP-1", "2025-12-01", "2025-12-31", "600000", "0"),
		openingLine(w.sinar, "FP-2", "2025-12-02", "2026-01-01", "400000", "0"))
	paid := w.postedReceipt(t, bank, "2026-03-15", "1000000",
		paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "600000"),
		paymentAllocation("OPENING_RECEIVABLE", old.Lines[1].ID, "400000"))

	wantOnlyRefusals(t, openingReceivables.void(t, w.srv.URL, w.admin, old.ID, old.Version, "2026-03-31", "Salah input"),
		"customer_payment: Saldo Awal Piutang sudah dilunasi Penerimaan Pelanggan "+valueOf(paid.Number)+"; void penerimaannya lebih dulu")

	customerPayments.mustVoid(t, w.srv.URL, w.admin, paid.ID, paid.Version, "2026-03-25", "Salah terima")
	wantOnlyRefusals(t, openingReceivables.void(t, w.srv.URL, w.admin, old.ID, old.Version, "2026-03-20", "Salah input"),
		"void_date: tanggal void Saldo Awal Piutang 20 Mar 2026 lebih awal daripada void Penerimaan Pelanggan yang melunasinya ("+
			valueOf(paid.Number)+" dibatalkan 25 Mar 2026); pakai tanggal yang sama atau sesudahnya")
}

// An old invoice enters the books on the date of its Opening Receivable, not on its own old date, so a
// payment dated between the two would credit AR_TRADE before the debit it settles.
func TestACustomerPaymentCannotSettleAnOldInvoiceBeforeTheDateOfItsOpeningReceivable(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[openingReceivable](t, openingReceivables.mustCreate(t, w.srv.URL, w.admin,
		openingBody("2026-02-01", openingLine(w.sinar, "FP-1", "2026-01-10", "2026-01-31", "500000", "0"))))
	old := decodeInto[openingReceivable](t, openingReceivables.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	line := paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "500000")

	if got := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-01-20")); got != "" {
		t.Errorf("open invoices on 20 Jan 2026 = %q, want none: the old invoice enters the books on 1 Feb 2026", got)
	}
	if got, want := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-02-01")), "FP-1 500000/500000; "; got != want {
		t.Errorf("open invoices on 1 Feb 2026 = %q, want %q", got, want)
	}
	early := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-01-20", "500000", line)))
	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", early.ID, early.Version)
	if got, want := res.postingProblem(t).fields, []string{"allocations.0.invoice_id "}; !slices.Equal(got, want) {
		t.Fatalf("fields = %v, want %v; body %s", got, want, res.body)
	}
	if message := res.postingMessage(t, "allocations.0.invoice_id"); !strings.Contains(message, "Saldo Awal Piutang") || !strings.Contains(message, "1 Feb 2026") {
		t.Errorf("message = %q, want it to name the Saldo Awal Piutang and its date 1 Feb 2026", message)
	}

	onTheDate := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-02-01", "500000", line)))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, onTheDate.ID, onTheDate.Version)
	w.requireAgingEqualsLedger(t, "2026-01-25", "2026-02-01")
}

// Voiding the invoice before the payment that settled it is voided leaves the ledger, on the days between,
// with the payment's credit and no invoice for it to settle.
func TestVoidingAnInvoiceDatedBeforeTheVoidOfThePaymentThatSettledItIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP-1", "2025-12-01", "2025-12-31", "500000", "0"))
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "600000",
		invoiceAllocation(invoice, "100000"), paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "500000"))))
	payment := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, "2026-04-10", "Salah input")

	for name, void := range map[string]func(date string) response{
		"a Faktur Penjualan": func(date string) response {
			return salesInvoices.void(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, date, "Salah harga")
		},
		"a Saldo Awal Piutang": func(date string) response {
			return openingReceivables.void(t, w.srv.URL, w.admin, old.ID, old.Version, date, "Salah input")
		},
	} {
		t.Run(name, func(t *testing.T) {
			res := void("2026-04-05")
			if problem := res.postingProblem(t); problem.code != "DOCUMENT_SETTLED" || !slices.Equal(problem.fields, []string{"void_date DOCUMENT_SETTLED"}) {
				t.Errorf("void refusal = %s %v, want DOCUMENT_SETTLED on void_date; body %s", problem.code, problem.fields, res.body)
			}
			if message := res.postingMessage(t, "void_date"); !strings.Contains(message, valueOf(payment.Number)+" dibatalkan 10 Apr 2026") {
				t.Errorf("message = %q, want it to say %s was dibatalkan 10 Apr 2026", message, valueOf(payment.Number))
			}
		})
	}

	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-10", "Salah harga")
	openingReceivables.mustVoid(t, w.srv.URL, w.admin, old.ID, old.Version, "2026-04-10", "Salah input")
	w.requireAgingEqualsLedger(t, "2026-04-07", "2026-04-09", "2026-04-10")
}

func TestVoidingAPaymentThatWouldLeaveTheCashAccountBelowZeroIsRefused(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "1000000", invoiceAllocation(invoice, "1000000"))))
	payment := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	w.spendAndPost(t, bank, "2026-04-01", "400000")

	customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, payment.ID, payment.Version, voidRefusal{
		date: "2026-04-02", reason: "Salah input", code: "CASH_BALANCE_NEGATIVE", fields: []string{"cash_account_id CASH_BALANCE_NEGATIVE"},
	})
}

// A Customer Payment of its own is a cash document: the Account of its Cash Account may no longer be exchanged.
func TestACashAccountKeepsItsAccountOnceACustomerPaymentPostedToIt(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "1000000", invoiceAllocation(invoice, "1000000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)
	spare := w.createBankAsset(t, "1109", "Bank Cadangan")

	res := updateCashAccount(t, w.served, w.admin, bank.ID, map[string]any{
		"name": bank.Name, "kind": bank.Kind, "account_id": spare.ID, "bank_name": bank.BankName,
		"account_number": bank.AccountNumber, "account_holder": bank.AccountHolder, "is_active": true, "version": bank.Version,
	})

	if fields := res.invalidFields(t); !slices.Equal(fields, []string{"account_id"}) {
		t.Errorf("invalid fields = %v, want account_id", fields)
	}
}

func TestAPeriodHeldOpenBySubmittedCustomerPaymentsIsRefusedNamingThem(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-01-10", "1000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-01-20", "1000", invoiceAllocation(invoice, "1000"))))
	customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	res := transitionPeriod(t, w.srv.URL, w.admin, "close", w.year.Periods[0])

	if res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_HAS_PENDING_DOCUMENTS" {
		t.Fatalf("close January: status %d body %s, want 409 FISCAL_PERIOD_HAS_PENDING_DOCUMENTS", res.status, res.body)
	}
	var problem struct {
		Detail           string            `json:"detail"`
		PendingDocuments []pendingDocument `json:"pending_documents"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(problem.PendingDocuments, []pendingDocument{{"CUSTOMER_PAYMENT", 1}}) || !strings.Contains(problem.Detail, "1 Penerimaan Pelanggan") {
		t.Errorf("pending = %+v detail %q, want the Penerimaan Pelanggan counted", problem.PendingDocuments, problem.Detail)
	}
}

func TestCustomerPaymentsNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	p := func(action string) string { return "customer_payment." + action }
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {p("read")}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {p("read"), p("create"), p("submit")}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {p("read"), p("post")}})
	grantUser(t, w.Pool, "penghapus@jsm.co.id", map[string][]string{"Penghapus": {p("read"), p("void")}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000")
	reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
	reviewer, remover, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "penghapus@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	body := paymentBody(w.sinar, bank, "2026-03-15", "1000", invoiceAllocation(invoice, "1000"))

	if res := customerPayments.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
		t.Errorf("create with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerPayments), nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+"/form-options", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("form options with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+"/open-invoices?customer_id="+w.sinar.ID+"&date=2026-03-15", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("open invoices with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerPayments), nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
	draft := decodeInto[customerPayment](t, customerPayments.must(t, http.StatusCreated, "create", customerPayments.create(t, w.srv.URL, cashier, body)))
	if res := customerPayments.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
		t.Errorf("submit with only %s: status %d, want 403", p("post"), res.status)
	}
	submitted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
	if res := customerPayments.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only %s: status %d, want 403", p("submit"), res.status)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
	if res := customerPayments.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusForbidden {
		t.Errorf("void with only %s: status %d, want 403", p("post"), res.status)
	}
	if res := customerPayments.void(t, w.srv.URL, remover, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusOK {
		t.Errorf("void with %s: status %d body %s, want 200", p("void"), res.status, res.body)
	}
	if res := customerPayments.create(t, w.srv.URL, w.admin, body); res.status != http.StatusCreated {
		t.Errorf("create by the administrator: status %d body %s, want 201", res.status, res.body)
	}
}

func TestCustomerPaymentsAreListedPerCustomerCashAccountStatusAndDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	invoice := w.postedPlainInvoice(t, "2026-03-01", "9000")
	mk := func(c cashAccount, date, amount string) customerPayment {
		return decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, c, date, amount, invoiceAllocation(invoice, amount))))
	}
	march := mk(bank, "2026-03-05", "1000")
	mk(bank, "2026-04-05", "2000")
	mk(kas, "2026-03-20", "3000")
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)
	names := func(query string) string {
		res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []struct {
				CashReceived string `json:"cash_received"`
				CashAccount  ref    `json:"cash_account"`
			} `json:"items"`
			Total int `json:"total"`
		}](t, res)
		out := ""
		for _, i := range page.Items {
			out += i.CashReceived + "@" + i.CashAccount.Code + ","
		}
		return out + "=" + strconv.Itoa(page.Total)
	}
	for query, want := range map[string]string{
		"":                            "2000@BCA,3000@KAS,1000@BCA,=3",
		"?cash_account_id=" + bank.ID: "2000@BCA,1000@BCA,=2",
		"?cash_account_id=" + kas.ID:  "3000@KAS,=1",
		"?customer_id=" + w.sinar.ID:  "2000@BCA,3000@KAS,1000@BCA,=3",
		"?customer_id=" + "00000000-0000-0000-0000-000000000000": "=0",
		"?status=POSTED": "1000@BCA,=1",
		"?status=DRAFT&cash_account_id=" + bank.ID: "2000@BCA,=1",
		"?date_from=2026-03-10&date_to=2026-04-30": "2000@BCA,3000@KAS,=2",
	} {
		if got := names(query); got != want {
			t.Errorf("list%s = %s, want %s", query, got, want)
		}
	}
}

func TestCustomerPaymentFormAndFilterOptionsOfferWhatEachReaderMayChoose(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"customer_payment.read"}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {"customer_payment.create"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	closed := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	setCashAccountActive(t, w.served, closed, false)
	codes := func(user, path string) (status int, customers, cashAccounts string) {
		res := call(t, http.MethodGet, w.srv.URL+string(customerPayments)+path, nil, loginAs(t, w.srv.URL, user))
		if res.status != http.StatusOK {
			return res.status, "", ""
		}
		options := decodeInto[struct {
			Customers []struct {
				Code string `json:"code"`
			} `json:"customers"`
			CashAccounts []struct {
				Code     string `json:"code"`
				IsActive bool   `json:"is_active"`
			} `json:"cash_accounts"`
		}](t, res)
		for _, c := range options.Customers {
			customers += c.Code + ","
		}
		for _, c := range options.CashAccounts {
			cashAccounts += c.Code + strconv.FormatBool(c.IsActive) + ","
		}
		return res.status, customers, cashAccounts
	}

	if status, _, cashAccounts := codes("kasir@jsm.co.id", "/form-options"); status != http.StatusOK || cashAccounts != bank.Code+"true," {
		t.Errorf("form options = %d %s, want the active %s only", status, cashAccounts, bank.Code)
	}
	if status, _, cashAccounts := codes("pembaca@jsm.co.id", "/filter-options"); status != http.StatusOK || cashAccounts != "BCAtrue,KASfalse," {
		t.Errorf("filter options = %d %s, want every Cash Account with its state, by code", status, cashAccounts)
	}
	if status, _, _ := codes("gudang@jsm.co.id", "/filter-options"); status != http.StatusForbidden {
		t.Errorf("filter options without customer_payment.read: status %d, want 403", status)
	}
}

// receiptStandings renders what is left of each invoice a payment names and who else is about to settle it.
func (w world) receiptStandings(t *testing.T, id string) string {
	t.Helper()
	parts := []string{}
	for _, a := range decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, id)).Allocations {
		outstanding := "-"
		if a.Outstanding != nil {
			outstanding = *a.Outstanding
		}
		parts = append(parts, outstanding+" ["+receipts(a.PendingPayments)+"]")
	}
	return strings.Join(parts, "; ")
}

func TestACustomerPaymentIsToldOfTheOtherDiajukanPaymentsOfItsInvoices(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	grantUser(t, w.Pool, "pimpinan@jsm.co.id", map[string][]string{"Pimpinan uji": {"customer_payment.read", "customer_payment.approve"}})
	head := loginAs(t, w.srv.URL, "pimpinan@jsm.co.id")
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "500000", "0"))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	partly := w.postedPlainInvoice(t, "2026-03-11", "2000000")
	w.postedReceipt(t, bank, "2026-03-12", "300000", invoiceAllocation(partly, "300000"))
	voided := w.postedReceipt(t, bank, "2026-03-13", "100000", invoiceAllocation(partly, "100000"))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-03-14", "Salah input")
	requireApproval(t, w.srv.URL, w.admin, "CUSTOMER_PAYMENT")
	create := func(cashReceived string, allocations ...map[string]any) customerPayment {
		return decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
			paymentBody(w.sinar, bank, "2026-03-31", cashReceived, allocations...)))
	}
	oldAllocation := paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "500000")
	create("900000", invoiceAllocation(invoice, "900000"))
	first := create("3200000", invoiceAllocation(invoice, "1000000"), oldAllocation, invoiceAllocation(partly, "1700000"))
	if got, want := w.receiptStandings(t, first.ID), "1000000 []; 500000 []; 1700000 []"; got != want {
		t.Errorf("standings of the only payment = %q, want %q (a Draf, a POSTED and a VOIDED payment are not told)", got, want)
	}
	first = decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", first.ID, first.Version))
	second := create("750000", invoiceAllocation(invoice, "250000"), oldAllocation)

	open := func() string {
		out := ""
		for _, i := range w.openInvoices(t, w.sinar, "2026-03-31") {
			out += i.Outstanding + " [" + receipts(i.PendingPayments) + "]; "
		}
		return out
	}
	one := func(amount string) string { return " [" + first.DraftCode + ":" + amount + "]; " }
	if got, want := open(), "500000"+one("500000")+"1000000"+one("1000000")+"1700000"+one("1700000"); got != want {
		t.Errorf("open invoices = %q, want %q", got, want)
	}
	told := "1000000 [" + first.DraftCode + ":1000000]; 500000 [" + first.DraftCode + ":500000]"
	if got := w.receiptStandings(t, second.ID); got != told {
		t.Errorf("standings of the second = %q, want %q", got, told)
	}

	// Approving the first and submitting the second are told, never refused.
	first = decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, head, "approve", first.ID, first.Version))
	second = decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version))
	told = "1000000 [" + first.DraftCode + ":1000000 approved]; 500000 [" + first.DraftCode + ":500000 approved]"
	if got := w.receiptStandings(t, second.ID); got != told {
		t.Errorf("standings of the submitted second = %q, want %q", got, told)
	}

	// The invoice's own page tells both, and what is left of it does not move.
	both := first.DraftCode + ":1000000 approved," + second.DraftCode + ":250000"
	standing := w.invoiceSettlement(t, invoice)
	if got := standing.summary() + "| " + receipts(standing.PendingPayments); got != "1000000 UNPAID | "+both {
		t.Errorf("invoice settlement = %q, want %q", got, "1000000 UNPAID | "+both)
	}
	both = first.DraftCode + ":500000 approved," + second.DraftCode + ":500000"
	if got := receipts(w.oldInvoiceSettlement(t, old, 1).PendingPayments); got != both {
		t.Errorf("old invoice pending = %q, want %q", got, both)
	}

	customerPayments.mustTransition(t, w.srv.URL, w.admin, "post", first.ID, first.Version)
	if got, want := w.receiptStandings(t, first.ID), "- []; - []; - []"; got != want {
		t.Errorf("standings of a POSTED payment = %q, want %q", got, want)
	}
	if got, want := receipts(w.invoiceSettlement(t, invoice).PendingPayments), second.DraftCode+":250000"; got != want {
		t.Errorf("invoice pending after posting the first = %q, want %q", got, want)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, first.ID))
	customerPayments.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-31", "Salah input")
	if got, want := w.receiptStandings(t, first.ID), "- []; - []; - []"; got != want {
		t.Errorf("standings of a VOIDED payment = %q, want %q", got, want)
	}
}
