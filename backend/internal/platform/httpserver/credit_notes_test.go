package httpserver_test

import (
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

const creditNotes documentClient = "/api/v1/credit-notes"

type creditNoteLine struct {
	LineNo         int    `json:"line_no"`
	InvoiceLineNo  int    `json:"invoice_line_no"`
	Item           ref    `json:"item"`
	Description    string `json:"description"`
	InvoiceLineSum string `json:"invoice_line_amount"`
	TaxCode        *ref   `json:"tax_code"`
	Amount         string `json:"amount"`
	DPPAmount      string `json:"dpp_amount"`
	PPNAmount      string `json:"ppn_amount"`
	RevenueAccount ref    `json:"revenue_account"`
	CostCenter     *ref   `json:"cost_center"`
}

type creditNote struct {
	ID           string  `json:"id"`
	DraftCode    string  `json:"draft_code"`
	Number       *string `json:"number"`
	Status       string  `json:"status"`
	Customer     ref     `json:"customer"`
	SalesInvoice struct {
		ID          string `json:"id"`
		Number      string `json:"number"`
		InvoiceDate string `json:"invoice_date"`
	} `json:"sales_invoice"`
	DocumentDate    string           `json:"document_date"`
	Reason          string           `json:"reason"`
	BuyerNoteNumber string           `json:"buyer_note_number"`
	BuyerNoteDate   *string          `json:"buyer_note_date"`
	Notes           string           `json:"notes"`
	Currency        currency         `json:"currency"`
	Lines           []creditNoteLine `json:"lines"`
	Subtotal        string           `json:"subtotal"`
	TotalDPP        string           `json:"total_dpp"`
	TotalPPN        string           `json:"total_ppn"`
	Total           string           `json:"total"`
	// InvoiceReduction and CreditAmount are what a POSTED Nota Kredit took off its invoice and made Kredit Pelanggan.
	InvoiceReduction *string       `json:"invoice_reduction"`
	CreditAmount     *string       `json:"credit_amount"`
	PPh23Correction  *string       `json:"pph23_correction"`
	Version          int           `json:"version"`
	Trail            documentTrail `json:"trail"`
}

// cancelLine cancels amount of line lineNo of the invoice.
func cancelLine(lineNo int, amount string) map[string]any {
	return map[string]any{"invoice_line_no": lineNo, "amount": amount}
}

// creditNoteBody is a Nota Kredit of invoice dated date, for reason, cancelling lines.
func creditNoteBody(invoice submittedInvoice, date, reason string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"sales_invoice_id": invoice.ID, "document_date": date, "reason": reason, "lines": lines}
}

// creditNoteSummary renders lines as "1 JASA PPN12 5000000 4583333 550000 4101 BPO; ..." so they compare at once.
func creditNoteSummary(lines []creditNoteLine) string {
	out := ""
	for _, l := range lines {
		tax, cc := "-", "-"
		if l.TaxCode != nil {
			tax = l.TaxCode.Code
		}
		if l.CostCenter != nil {
			cc = l.CostCenter.Code
		}
		out += l.Item.Code + " #" + strconv.Itoa(l.InvoiceLineNo) + " " + tax + " " + l.Amount + " " + l.DPPAmount + " " + l.PPNAmount + " " + l.RevenueAccount.Code + " " + cc + "; "
	}
	return out
}

// postedInvoice posts an invoice of c's lines dated date.
func (w world) postedInvoice(t *testing.T, date string, lines ...map[string]any) submittedInvoice {
	t.Helper()
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody(date, "2026-12-31", lines...)))
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestACreditNoteCancelsPartOfAPostedInvoiceAndGivesBackWhatItReducedOnVoid(t *testing.T) {
	w := newWorld(t)
	taxed := invoiceLine(w.jasa, "1", "10000000", &w.ppn)
	taxed["cost_center_id"] = w.bpo.ID
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", taxed, invoiceLine(w.jasa, "1", "2000000", nil)))
	if invoice.Total != "13100000" {
		t.Fatalf("invoice total = %s, want 13100000 (10000000 + 1100000 PPN + 2000000)", invoice.Total)
	}

	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin,
		withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Jasa dibatalkan sebagian", cancelLine(1, "5000000"), cancelLine(2, "2000000")), "NP-1")))
	if draft.Status != "DRAFT" || draft.Number != nil || draft.Customer.Code != "SINAR" || draft.SalesInvoice.ID != invoice.ID ||
		draft.SalesInvoice.Number != valueOf(invoice.Number) || draft.Reason != "Jasa dibatalkan sebagian" || draft.Currency.Code != "IDR" {
		t.Fatalf("draft = %+v, want a DRAFT of SINAR over the invoice, with its reason, in IDR", draft)
	}
	if got, want := creditNoteSummary(draft.Lines), "JASA #1 PPN12 5000000 4583333 550000 4101 BPO; JASA #2 - 2000000 0 0 4101 -; "; got != want {
		t.Errorf("lines = %q, want %q (PPN priced with the Tax Code of the invoice's line, Revenue Account and Cost Center copied)", got, want)
	}
	if draft.Subtotal != "7000000" || draft.TotalDPP != "4583333" || draft.TotalPPN != "550000" || draft.Total != "7550000" {
		t.Errorf("totals = %s %s %s %s, want subtotal 7000000, DPP 4583333, PPN 550000, total 7550000", draft.Subtotal, draft.TotalDPP, draft.TotalPPN, draft.Total)
	}

	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != "NK/2026/03/0001" {
		t.Fatalf("posted = %s %s, want POSTED as NK/2026/03/0001", posted.Status, valueOf(posted.Number))
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted credit note has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "CREDIT_NOTE" || entry.EntryDate != "2026-03-20" ||
		entry.Description != "Nota Kredit NK/2026/03/0001 atas "+valueOf(invoice.Number)+" - PT Sinar Jaya" {
		t.Errorf("entry = %s %s %q, want CREDIT_NOTE on 2026-03-20 described by its number, the invoice and the Customer", entry.SourceType, entry.EntryDate, entry.Description)
	}
	want := "4101 DEBIT IDR@1 5000000=5000000 BPO " + w.jasa.Name + "; 4101 DEBIT IDR@1 2000000=2000000 - " + w.jasa.Name + "; " +
		"2101 DEBIT IDR@1 550000=550000 - -; 1201 CREDIT IDR@1 7550000=7550000 - -; "
	if got := entryLineSummary(entry.Lines); got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}

	if got, want := w.invoiceSettlement(t, invoice).summary(), "5550000 PARTIAL "; got != want {
		t.Errorf("settlement = %q, want %q: the credit note reduces what the invoice leaves owed", got, want)
	}
	if got, want := openInvoiceSummary(w.openInvoices(t, w.sinar, "2026-03-31")), valueOf(invoice.Number)+" 5550000/13100000; "; got != want {
		t.Errorf("open invoices = %q, want %q", got, want)
	}

	voided := decodeInto[creditNote](t, creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-25", "Salah faktur"))
	if voided.Status != "VOIDED" || valueOf(voided.Number) != "NK/2026/03/0001" || voided.Trail.ReversalJournalEntry == nil || voided.Trail.ReversalJournalEntry.EntryDate != "2026-03-25" {
		t.Fatalf("voided = %s %s reversal %+v, want VOIDED keeping its number with a Jurnal Pembalik on 2026-03-25", voided.Status, valueOf(voided.Number), voided.Trail.ReversalJournalEntry)
	}
	if got, want := w.invoiceSettlement(t, invoice).summary(), "13100000 UNPAID "; got != want {
		t.Errorf("settlement after the void = %q, want %q: the void gives the invoice its balance back", got, want)
	}

	// The void also frees the cancelled value of the lines for a credit note again.
	again := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, withBuyerNote(creditNoteBody(invoice, "2026-03-26", "Ulang", cancelLine(1, "10000000")), "NP-2")))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, again.ID, again.Version)
}

func TestACreditNoteDraftIsRefusedForWhatNoDraftMayHold(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	unposted := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-12-31", invoiceLine(w.jasa, "1", "1000", nil))))
	missing := "01926f1e-0000-7000-8000-000000000000"

	for name, c := range map[string]struct {
		body   map[string]any
		fields []string
	}{
		"before the invoice": {
			creditNoteBody(invoice, "2026-03-09", "Batal", cancelLine(1, "1000")), []string{"document_date"},
		},
		"an invoice that is not POSTED": {
			map[string]any{"sales_invoice_id": unposted.ID, "document_date": "2026-03-20", "reason": "Batal", "lines": []map[string]any{cancelLine(1, "1000")}},
			[]string{"sales_invoice_id"},
		},
		"no such invoice": {
			map[string]any{"sales_invoice_id": missing, "document_date": "2026-03-20", "reason": "Batal", "lines": []map[string]any{cancelLine(1, "1000")}},
			[]string{"sales_invoice_id"},
		},
		"amounts no line may have": {
			creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "0")), []string{"lines.0.amount"},
		},
		"a negative amount":  {creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "-5")), []string{"lines.0.amount"}},
		"too fine an amount": {creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "10.555")), []string{"lines.0.amount"}},
		"an invoice line twice": {
			creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000"), cancelLine(1, "2000")), []string{"lines.1.invoice_line_no"},
		},
		"an invoice line the invoice lacks": {creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(7, "1000")), []string{"lines.0.invoice_line_no"}},
		"more than the line is worth":       {creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "10000001")), []string{"lines.0.amount"}},
	} {
		t.Run(name, func(t *testing.T) {
			res := creditNotes.create(t, w.srv.URL, w.admin, c.body)
			if got := res.invalidFields(t); !slices.Equal(got, c.fields) {
				t.Errorf("fields = %v, want %v", got, c.fields)
			}
		})
	}
}

func TestACreditNoteMayNotCancelMoreOfALineThanOtherPostedCreditNotesLeft(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	first := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal sebagian", cancelLine(1, "6000000"))))
	second := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-21", "Batal lagi", cancelLine(1, "6000000"))))
	// Both fit while neither is POSTED, so both reach SUBMITTED.
	firstSubmitted := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", first.ID, first.Version))
	secondSubmitted := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version))
	creditNotes.mustTransition(t, w.srv.URL, w.admin, "post", first.ID, firstSubmitted.Version)

	problem := creditNotes.transition(t, w.srv.URL, w.admin, "post", second.ID, secondSubmitted.Version).postingProblem(t)
	if problem.code != "CREDIT_NOTE_LINE_EXCEEDED" || !slices.Equal(problem.fields, []string{"lines.0.amount CREDIT_NOTE_LINE_EXCEEDED"}) {
		t.Errorf("post refusal = %s %v, want CREDIT_NOTE_LINE_EXCEEDED on lines.0.amount alone", problem.code, problem.fields)
	}
	refused := creditNotes.transition(t, w.srv.URL, w.admin, "post", second.ID, secondSubmitted.Version)
	if message := refused.postingMessage(t, "lines.0.amount"); !strings.Contains(message, "Nilai dibatalkan 6.000.000,00 ") || !strings.HasSuffix(message, "yaitu 4.000.000,00") {
		t.Errorf("message = %q, want 6.000.000,00 against the 4.000.000,00 left", message)
	}
	if after := decodeInto[creditNote](t, creditNotes.mustGet(t, w.srv.URL, w.admin, second.ID)); after.Status != "SUBMITTED" || after.Number != nil {
		t.Errorf("after the refused post: %s %v, want it SUBMITTED without a number", after.Status, after.Number)
	}

	// What is left of the line is what a new draft may cancel: 4000000.
	over := creditNotes.create(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-22", "Lagi", cancelLine(1, "4000001")))
	if message := over.fieldMessage(t, "lines.0.amount"); !strings.HasSuffix(message, ",00") {
		t.Errorf("message = %q, want the value left written as money", message)
	}
	if got := over.invalidFields(t); !slices.Equal(got, []string{"lines.0.amount"}) {
		t.Errorf("draft over what is left = %v, want lines.0.amount", got)
	}
	creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-22", "Lagi", cancelLine(1, "4000000")))
}

func TestACreditNoteOfWhatTheInvoiceStillOwesTakesTheLastOfItOffTheOpenInvoices(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-15", "9000000", invoiceAllocation(invoice, "9000000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	fits := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000000"))))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, fits.ID, fits.Version)
	if got, want := w.invoiceSettlement(t, invoice).summary(), "0 PAID "+valueOf(decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, payment.ID)).Number)+":9000000"; got != want {
		t.Errorf("settlement = %q, want %q: the credit note took the last of what the invoice owed", got, want)
	}
	if got := w.openInvoices(t, w.sinar, "2026-03-31"); len(got) != 0 {
		t.Errorf("open invoices = %v, want none: the invoice owes nothing now", got)
	}
}

func TestACreditNoteOverAnUnpostedInvoiceIsRefusedWhenTheInvoiceIsVoidedBeforePosting(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000"))))
	submitted := decodeInto[creditNote](t, creditNotes.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-03-21", "Salah")

	res := creditNotes.transition(t, w.srv.URL, w.admin, "post", draft.ID, submitted.Version)
	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"sales_invoice_id "}) {
		t.Errorf("post refusal fields = %v, want sales_invoice_id: the invoice is no longer POSTED", problem.fields)
	}
	if message := res.postingMessage(t, "sales_invoice_id"); !strings.Contains(message, "belum diposting atau sudah dibatalkan") {
		t.Errorf("message = %q, want it to say the invoice was dibatalkan", message)
	}
}

func TestAnInvoiceWithAPostedCreditNoteIsNotVoided(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000"))))
	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	res := salesInvoices.mustRefuseVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, voidRefusal{
		date: "2026-03-25", reason: "Salah", code: "DOCUMENT_SETTLED", fields: []string{"credit_note DOCUMENT_SETTLED"},
	})
	if !strings.Contains(string(res.body), valueOf(posted.Number)) {
		t.Errorf("void refusal %s, want it to name the Nota Kredit %s", res.body, valueOf(posted.Number))
	}
	creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-25", "Salah")
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-03-26", "Salah")
}

func TestAReceivablesAgingCountsTheCreditNoteFromItsDateUntilItsVoidAndEqualsTheLedger(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "4000000"))))
	posted := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	creditNotes.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-10", "Salah")

	for date, want := range map[string]string{"2026-03-15": "10000000", "2026-03-31": "6000000", "2026-04-10": "10000000"} {
		balance := w.agingOn(t, date).Totals.Balance
		if balance != want {
			t.Errorf("aging balance on %s = %s, want %s", date, balance, want)
		}
		if ledger := w.arTradeBalance(t, date); !decimal.RequireFromString(balance).Equal(ledger) {
			t.Errorf("aging balance on %s = %s, want the balance of AR_TRADE %s", date, balance, ledger)
		}
	}
}

func TestCreditNotePermissionsAreSeparateForEveryAction(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"credit_note.read"}})
	grantUser(t, w.Pool, "penagih@jsm.co.id", map[string][]string{"Penagih": {"sales_invoice.read"}})
	reader := loginAs(t, w.srv.URL, "pembaca@jsm.co.id")
	noReader := loginAs(t, w.srv.URL, "penagih@jsm.co.id")

	if res := call(t, http.MethodGet, w.srv.URL+string(creditNotes), nil, reader); res.status != http.StatusOK {
		t.Errorf("list with credit_note.read: status %d, want 200", res.status)
	}
	if res := call(t, http.MethodPost, w.srv.URL+string(creditNotes), creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000")), reader); res.status != http.StatusForbidden {
		t.Errorf("create with only credit_note.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(creditNotes), nil, noReader); res.status != http.StatusForbidden {
		t.Errorf("list without credit_note.read: status %d, want 403", res.status)
	}
}

// cancellableLines is what the form of a Nota Kredit offers to cancel on an invoice.
type cancellableLine struct {
	InvoiceLineNo int    `json:"invoice_line_no"`
	Description   string `json:"description"`
	Amount        string `json:"amount"`
	Cancelled     string `json:"cancelled"`
	DPPLeft       string `json:"dpp_left"`
	PPNLeft       string `json:"ppn_left"`
	TaxCode       *struct {
		Code           string `json:"code"`
		DPPNumerator   int    `json:"dpp_numerator"`
		DPPDenominator int    `json:"dpp_denominator"`
		PPNRate        string `json:"ppn_rate"`
	} `json:"tax_code"`
}

func (w world) cancellableLines(t *testing.T, invoice submittedInvoice) []cancellableLine {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/invoice-lines?"+url.Values{"sales_invoice_id": {invoice.ID}}.Encode(), nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("invoice lines of %s: status %d, want 200; body %s", valueOf(invoice.Number), res.status, res.body)
	}
	return decodeInto[struct {
		Items []cancellableLine `json:"items"`
	}](t, res).Items
}

func TestTheFormOfACreditNoteOffersTheInvoicesThatStillOweAndTheirLinesWithWhatIsLeftToCancelAndTheTaxRule(t *testing.T) {
	w := newWorld(t)
	invoice := w.withTaxInvoice(t, w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "10000000", &w.ppn), invoiceLine(w.jasa, "1", "2000000", nil)))

	options := decodeInto[struct {
		Currency currency `json:"currency"`
		Invoices []struct {
			ID          string `json:"id"`
			Number      string `json:"number"`
			Customer    ref    `json:"customer"`
			Total       string `json:"total"`
			Outstanding string `json:"outstanding"`
		} `json:"invoices"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
	if options.Currency.Code != "IDR" || len(options.Invoices) != 1 || options.Invoices[0].ID != invoice.ID ||
		options.Invoices[0].Customer.Code != "SINAR" || options.Invoices[0].Total != "13100000" || options.Invoices[0].Outstanding != "13100000" {
		t.Fatalf("form options = %+v, want IDR and the posted invoice of SINAR owing 13100000", options)
	}

	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, withBuyerNote(creditNoteBody(invoice, "2026-03-20", "Sebagian", cancelLine(1, "4000000")), "NP-1")))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)

	lines := w.cancellableLines(t, invoice)
	if len(lines) != 2 || lines[0].Amount != "10000000" || lines[0].Cancelled != "4000000" || lines[1].Amount != "2000000" || lines[1].Cancelled != "0" {
		t.Fatalf("lines = %+v, want line 1 of 10000000 with 4000000 cancelled and line 2 of 2000000 with none", lines)
	}
	if tax := lines[0].TaxCode; tax == nil || tax.Code != "PPN12" || tax.DPPNumerator != 11 || tax.DPPDenominator != 12 || decimal.RequireFromString(tax.PPNRate).Cmp(decimal.RequireFromString("0.12")) != 0 {
		t.Errorf("line 1 tax = %+v, want PPN12 with DPP 11/12 and PPN 0.12, so the form prices a cancelled value as the server does", lines[0].TaxCode)
	}
	if lines[1].TaxCode != nil {
		t.Errorf("line 2 tax = %+v, want none", lines[1].TaxCode)
	}
}

// invoiceCreditNoteSummary renders the Nota Kredit an invoice shows as "number date total; ".
func invoiceCreditNoteSummary(s *settlement) string {
	out := ""
	for _, n := range s.CreditNotes {
		out += n.Number + " " + n.DocumentDate + " " + n.Total + "; "
	}
	return out
}

// cancelledOf renders what each line of the invoice shows as cancelled, as "6000000:3000000 4000000:500000 ".
func (w world) cancelledOf(t *testing.T, invoice submittedInvoice) string {
	t.Helper()
	read := decodeInto[salesInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, invoice.ID))
	out := ""
	for _, l := range read.Lines {
		out += l.Amount + ":" + l.Cancelled + " "
	}
	return out
}

func TestAnInvoiceShowsThePostedCreditNotesThatCancelledItAndWhatEachLineLost(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "6000000", nil), invoiceLine(w.jasa, "1", "4000000", nil))
	if got, want := w.cancelledOf(t, invoice), "6000000:0 4000000:0 "; got != want {
		t.Fatalf("lines before any Nota Kredit = %q, want %q", got, want)
	}
	if s := w.invoiceSettlement(t, invoice); len(s.CreditNotes) != 0 {
		t.Fatalf("credit notes before any = %+v, want none", s.CreditNotes)
	}

	first := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "1000000"), cancelLine(2, "500000"))))
	second := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-22", "Batal lagi", cancelLine(1, "2000000"))))
	creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-23", "Belum diposting", cancelLine(2, "100000")))
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, first.ID, first.Version)
	postedSecond := decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, second.ID, second.Version))

	if got, want := w.cancelledOf(t, invoice), "6000000:3000000 4000000:500000 "; got != want {
		t.Errorf("lines = %q, want %q: only POSTED Nota Kredit count", got, want)
	}
	want := "NK/2026/03/0001 2026-03-20 1500000; NK/2026/03/0002 2026-03-22 2000000; "
	if got := invoiceCreditNoteSummary(w.invoiceSettlement(t, invoice)); got != want {
		t.Errorf("credit notes = %q, want %q in the order they were posted", got, want)
	}
	if got := w.invoiceSettlement(t, invoice).CreditNotes[0].CreditNoteID; got != first.ID {
		t.Errorf("first credit note id = %s, want %s: the invoice links to it", got, first.ID)
	}

	creditNotes.mustVoid(t, w.srv.URL, w.admin, postedSecond.ID, postedSecond.Version, "2026-03-25", "Salah")
	if got, want := w.cancelledOf(t, invoice), "6000000:1000000 4000000:500000 "; got != want {
		t.Errorf("lines after the void = %q, want %q", got, want)
	}
	if got, want := invoiceCreditNoteSummary(w.invoiceSettlement(t, invoice)), "NK/2026/03/0001 2026-03-20 1500000; "; got != want {
		t.Errorf("credit notes after the void = %q, want %q", got, want)
	}
}

// The nominal of a Kuitansi printed from a Sales Invoice (GLOSSARY: Official Receipt).
func TestASalesInvoiceTellsItsTotalAfterPostedCreditNotes(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedInvoice(t, "2026-03-10", invoiceLine(w.jasa, "1", "6000000", nil), invoiceLine(w.jasa, "1", "4000000", nil))
	totalAfter := func() string {
		read := decodeInto[struct {
			TotalAfterCreditNotes *string `json:"total_after_credit_notes"`
		}](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, invoice.ID))
		return valueOf(read.TotalAfterCreditNotes)
	}
	if got := totalAfter(); got != "10000000" {
		t.Errorf("total after credit notes = %q, want the Total while nothing is cancelled", got)
	}

	note := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, creditNoteBody(invoice, "2026-03-20", "Batal", cancelLine(1, "2500000"))))
	if got := totalAfter(); got != "10000000" {
		t.Errorf("total after a Draf Nota Kredit = %q, want 10000000", got)
	}
	creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, note.ID, note.Version)
	if got := totalAfter(); got != "7500000" {
		t.Errorf("total after credit notes = %q, want 7500000", got)
	}
}
