// Potong Uang Muka Pelanggan di Faktur Penjualan (spec #488, #496): a Faktur Penjualan of pelunasan
// deducts what a paid Uang Muka Pelanggan of the same Customer already billed.
package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

type invoiceDeposit struct {
	CustomerDepositID string `json:"customer_deposit_id"`
	Number            string `json:"number"`
	Amount            string `json:"amount"`
	PPNAmount         string `json:"ppn_amount"`
	PPh23Amount       string `json:"pph23_amount"`
}

type deductingInvoice struct {
	submittedInvoice
	Deposits        []invoiceDeposit `json:"deposits"`
	TotalDeposit    string           `json:"total_deposit"`
	TotalDepositPPN string           `json:"total_deposit_ppn"`
	NetTotal        string           `json:"net_total"`
	Settlement      *settlement      `json:"settlement"`
	AfterNotes      *string          `json:"total_after_credit_notes"`
}

type depositWithBalance struct {
	customerDeposit
	Balance *struct {
		Remaining string `json:"remaining"`
		Uses      []struct {
			SalesInvoiceID string `json:"sales_invoice_id"`
			Number         string `json:"number"`
			InvoiceDate    string `json:"invoice_date"`
			Amount         string `json:"amount"`
		} `json:"uses"`
	} `json:"balance"`
}

// postedNoteWithBuyerNote posts a Nota Kredit of amount over invoice, whose PPN needs the buyer's note.
func (w world) postedNoteWithBuyerNote(t *testing.T, invoice submittedInvoice, date, amount string) creditNote {
	t.Helper()
	body := withBuyerNote(creditNoteBody(invoice, date, "Batal", cancelLine(1, amount)), "NP-001")
	draft := decodeInto[creditNote](t, creditNotes.mustCreate(t, w.srv.URL, w.admin, body))
	return decodeInto[creditNote](t, creditNotes.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

type openCustomerDeposit struct {
	ID           string  `json:"id"`
	Number       string  `json:"number"`
	Amount       string  `json:"amount"`
	Remaining    string  `json:"remaining"`
	RemainingPPN string  `json:"remaining_ppn"`
	PaidOn       *string `json:"paid_on"`
}

func fromDeposit(d customerDeposit, amount string) map[string]any {
	return map[string]any{"customer_deposit_id": d.ID, "amount": amount}
}

// deductingBody is a Faktur Penjualan of one service worth price with PPN dated date, deducting deposits.
func (w world) deductingBody(date, price string, deposits ...map[string]any) map[string]any {
	body := w.invoiceBody(date, "2026-12-31", invoiceLine(w.jasa, "1", price, &w.ppn))
	body["deposits"] = deposits
	return body
}

func (w world) createDeducting(t *testing.T, body map[string]any) deductingInvoice {
	t.Helper()
	return decodeInto[deductingInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) postedDeducting(t *testing.T, body map[string]any) deductingInvoice {
	t.Helper()
	draft := w.createDeducting(t, body)
	return decodeInto[deductingInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func (w world) getDeducting(t *testing.T, id string) deductingInvoice {
	t.Helper()
	return decodeInto[deductingInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, id))
}

func (w world) balanceOf(t *testing.T, d customerDeposit) depositWithBalance {
	t.Helper()
	return decodeInto[depositWithBalance](t, customerDeposits.mustGet(t, w.srv.URL, w.admin, d.ID))
}

// paidDeposit is a posted Uang Muka Pelanggan of amount with PPN dated date, received in full that day.
func (w world) paidDeposit(t *testing.T, bank cashAccount, date, amount string) (customerDeposit, customerPayment) {
	t.Helper()
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody(date, amount, &w.ppn))
	receipt := w.postedReceipt(t, bank, date, deposit.Total, depositReceipt(deposit, deposit.Total))
	return deposit, receipt
}

func (w world) refusedDeduction(t *testing.T, body map[string]any) response {
	t.Helper()
	draft := w.createDeducting(t, body)
	return salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
}

// violation asserts a refused Posting and returns what it says of field, or "".
func violation(t *testing.T, res response, field string) string {
	t.Helper()
	res.postingProblem(t)
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	for _, e := range problem.Errors {
		if e.Field == field {
			return e.Message
		}
	}
	return ""
}

func TestASalesInvoiceDeductsACustomerDepositWithItsPPNAndTheCustomerOwesTheRest(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")

	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000")))

	want := []invoiceDeposit{{CustomerDepositID: deposit.ID, Number: *deposit.Number, Amount: "30000000", PPNAmount: "3300000", PPh23Amount: "600000"}}
	if !slices.Equal(invoice.Deposits, want) {
		t.Errorf("deposits = %+v, want %+v", invoice.Deposits, want)
	}
	got := []string{invoice.Total, invoice.TotalDeposit, invoice.TotalDepositPPN, invoice.NetTotal, valueOf(invoice.EstimatedPPh23)}
	if wantTotals := []string{"111000000", "30000000", "3300000", "77700000", "1400000"}; !slices.Equal(got, wantTotals) {
		t.Errorf("total, deducted, PPN deducted, net, PPh 23 = %v, want %v", got, wantTotals)
	}
	wantLines := "1201 DEBIT IDR@1 77700000=77700000 - -; " +
		"2130 DEBIT IDR@1 30000000=30000000 - " + *deposit.Number + "; " +
		"2101 DEBIT IDR@1 3300000=3300000 - -; " +
		"4101 CREDIT IDR@1 100000000=100000000 - " + w.jasa.Name + "; " +
		"2101 CREDIT IDR@1 11000000=11000000 - -; "
	if lines := entryLineSummary(invoice.Trail.JournalEntry.Lines); lines != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", lines, wantLines)
	}
	if got := w.accountBalance(t, w.salesDeposit); got != "0" {
		t.Errorf("Uang Muka Penjualan = %s, want 0", got)
	}
	if invoice.Settlement == nil || invoice.Settlement.summary() != "77700000 UNPAID " || valueOf(invoice.AfterNotes) != "77700000" {
		t.Errorf("settlement = %q after notes %s, want 77700000 UNPAID and 77700000", invoice.Settlement.summary(), valueOf(invoice.AfterNotes))
	}

	read := w.balanceOf(t, deposit)
	if read.Balance == nil || read.Balance.Remaining != "0" || len(read.Balance.Uses) != 1 ||
		read.Balance.Uses[0].Number != *invoice.Number || read.Balance.Uses[0].Amount != "30000000" {
		t.Errorf("deposit balance = %+v, want nothing left, used by %s", read.Balance, *invoice.Number)
	}
}

func TestASalesInvoiceWhollyCoveredByACustomerDepositOwesNothing(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "100000000")

	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "100000000")))

	wantLines := "2130 DEBIT IDR@1 100000000=100000000 - " + *deposit.Number + "; " +
		"2101 DEBIT IDR@1 11000000=11000000 - -; " +
		"4101 CREDIT IDR@1 100000000=100000000 - " + w.jasa.Name + "; " +
		"2101 CREDIT IDR@1 11000000=11000000 - -; "
	if lines := entryLineSummary(invoice.Trail.JournalEntry.Lines); lines != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", lines, wantLines)
	}
	if invoice.NetTotal != "0" || invoice.Settlement == nil || invoice.Settlement.summary() != "0 PAID " {
		t.Errorf("net total = %s, settlement = %+v, want nothing owed", invoice.NetTotal, invoice.Settlement)
	}
	if open := w.openInvoices(t, w.sinar, "2026-04-30"); len(open) != 0 {
		t.Errorf("open invoices = %+v, want none", open)
	}
}

func TestEveryReportOfAReceivableUsesTheNetTotalOfAnInvoiceDeductingADeposit(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000")))

	aging := w.agingOn(t, "2026-04-30")
	if aging.Totals.Balance != "77700000" || !decimal.RequireFromString(aging.Totals.Balance).Equal(w.arTradeBalance(t, "2026-04-30")) {
		t.Errorf("aging balance = %s, ledger %s, want both 77700000", aging.Totals.Balance, w.arTradeBalance(t, "2026-04-30"))
	}
	open := w.openInvoices(t, w.sinar, "2026-04-30")
	if got, want := openInvoiceSummary(open), *invoice.Number+" 77700000/77700000; "; got != want {
		t.Fatalf("open invoices = %q, want %q", got, want)
	}
	if open[0].EstimatedPPh23 != "1400000" {
		t.Errorf("estimated PPh 23 of the open invoice = %s, want 1400000", open[0].EstimatedPPh23)
	}
	over := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-20", "77700001", invoiceAllocation(invoice.submittedInvoice, "77700001"))))
	refused := customerPayments.transition(t, w.srv.URL, w.admin, "submit", over.ID, over.Version)
	if got := violation(t, refused, "allocations.0.cash"); !strings.Contains(got, "77.700.000,00") {
		t.Errorf("paying more than the net total: %q", got)
	}
	w.postedReceipt(t, bank, "2026-04-20", "77700000", invoiceAllocation(invoice.submittedInvoice, "77700000"))
	if paid := w.getDeducting(t, invoice.ID); paid.Settlement.Status != "PAID" || paid.Settlement.Outstanding != "0" {
		t.Errorf("after paying the net: %q, want 0 PAID", paid.Settlement.summary())
	}
	listed := listSalesInvoices(t, w.srv.URL, w.admin, "?settlement_status=PAID")
	if listed.Total != 1 || listed.Items[0].ID != invoice.ID {
		t.Errorf("PAID invoices = %+v, want the deducting one", listed.Items)
	}
}

func TestAnInvoiceHandoverStatesTheNetTotalOfAnInvoiceDeductingADeposit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "1000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "3000000", fromDeposit(deposit, "1000000")))

	handover := mustCreateHandover(t, w.served, w.handoverBody("2026-04-11", invoice.ID))

	if handover.Total != "2220000" || handover.Invoices[0].Total != "2220000" {
		t.Errorf("handover total %s, invoice %s, want both 2220000", handover.Total, handover.Invoices[0].Total)
	}
}

func TestPartialCustomerDepositDeductionsLeaveNoRoundingBehind(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "10000000")

	var got []string
	for _, amount := range []string{"3333333", "3333333", "3333334"} {
		invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "20000000", fromDeposit(deposit, amount)))
		got = append(got, invoice.TotalDepositPPN)
	}

	// The deposit's PPN is 1100000: the last deduction takes what the first two left of it.
	if want := []string{"366667", "366667", "366666"}; !slices.Equal(got, want) {
		t.Errorf("PPN of each deduction = %v, want %v", got, want)
	}
	if read := w.balanceOf(t, deposit); read.Balance.Remaining != "0" || w.accountBalance(t, w.salesDeposit) != "0" {
		t.Errorf("left %s, Uang Muka Penjualan %s, want both 0", read.Balance.Remaining, w.accountBalance(t, w.salesDeposit))
	}
}

func TestACustomerDepositIsDeductedOnlyWhenPaidByThenOfTheSameCustomerAndWithEnoughLeft(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid, _ := w.paidDeposit(t, bank, "2026-04-10", "1000000")
	unpaid := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", &w.ppn))
	lateMoney := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", &w.ppn))
	w.postedReceipt(t, bank, "2026-05-10", "1110000", depositReceipt(lateMoney, "1110000"))
	draftDeposit := w.createCustomerDeposit(t, w.customerDepositBody("2026-03-10", "1000000", &w.ppn))
	other := createCustomer(t, w.srv.URL, w.admin, customerBody("DUA"))
	othersBody := w.customerDepositBody("2026-03-10", "1000000", &w.ppn)
	othersBody["customer_id"] = other.ID
	others := w.postedCustomerDeposit(t, othersBody)

	for name, tc := range map[string]struct {
		date    string
		deposit customerDeposit
		field   string
		message string
	}{
		"unpaid":              {"2026-04-15", unpaid, "deposits.0.customer_deposit_id", "belum lunas"},
		"paid after the date": {"2026-04-15", lateMoney, "deposits.0.customer_deposit_id", "baru lunas 10 Mei 2026"},
		"dated after":         {"2026-04-09", paid, "deposits.0.customer_deposit_id", "sesudah tanggal faktur"},
	} {
		t.Run(name, func(t *testing.T) {
			res := w.refusedDeduction(t, w.deductingBody(tc.date, "5000000", fromDeposit(tc.deposit, "1000000")))
			if got := violation(t, res, tc.field); !strings.Contains(got, tc.message) {
				t.Errorf("%s = %q, want it to mention %q", tc.field, got, tc.message)
			}
		})
	}
	for name, tc := range map[string]struct {
		deposit customerDeposit
		message string
	}{
		"not posted":       {draftDeposit, "harus Uang Muka Pelanggan yang sudah diposting"},
		"another customer": {others, "harus Uang Muka Pelanggan dari Pelanggan ini"},
	} {
		t.Run(name, func(t *testing.T) {
			res := salesInvoices.create(t, w.srv.URL, w.admin, w.deductingBody("2026-04-15", "5000000", fromDeposit(tc.deposit, "1000000")))
			if got := res.fieldMessage(t, "deposits.0.customer_deposit_id"); !strings.Contains(got, tc.message) {
				t.Errorf("save = %q, want it to mention %q", got, tc.message)
			}
		})
	}
	t.Run("twice", func(t *testing.T) {
		res := salesInvoices.create(t, w.srv.URL, w.admin, w.deductingBody("2026-04-15", "5000000", fromDeposit(paid, "1"), fromDeposit(paid, "1")))
		if got := res.fieldMessage(t, "deposits.1.customer_deposit_id"); !strings.Contains(got, "sudah dipotong di baris lain") {
			t.Errorf("save = %q", got)
		}
	})
	t.Run("more than left", func(t *testing.T) {
		res := w.refusedDeduction(t, w.deductingBody("2026-04-15", "5000000", fromDeposit(paid, "1000001")))
		if got := violation(t, res, "deposits.0.amount"); !strings.Contains(got, "melebihi sisa uang muka") || !strings.HasSuffix(got, ",00") {
			t.Errorf("deposits.0.amount = %q", got)
		}
	})
	t.Run("more than the invoice", func(t *testing.T) {
		res := w.refusedDeduction(t, w.deductingBody("2026-04-15", "900000", fromDeposit(paid, "1000000")))
		if violation(t, res, "total_deposit") == "" || violation(t, res, "total_ppn") == "" {
			t.Errorf("problem = %s, want the value and the PPN both refused", res.body)
		}
	})
}

func TestADepositAlreadyDeductedLaterCannotBeDeductedBackdatedBeyondWhatIsLeft(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "1000000")
	voided := w.postedDeducting(t, w.deductingBody("2026-03-20", "5000000", fromDeposit(deposit, "1000000")))
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, voided.ID, voided.Version, "2026-05-01", "Salah nilai")

	res := w.refusedDeduction(t, w.deductingBody("2026-04-10", "5000000", fromDeposit(deposit, "1000000")))

	if violation(t, res, "invoice_date") == "" {
		t.Errorf("problem = %s, want the date refused: the voided invoice deducted the deposit until May", res.body)
	}
	w.postedDeducting(t, w.deductingBody("2026-05-01", "5000000", fromDeposit(deposit, "1000000")))
}

func TestVoidingAnInvoiceGivesItsDepositBackAndAPaymentOfADeductedDepositCannotBeVoided(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, receipt := w.paidDeposit(t, bank, "2026-03-10", "1000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "5000000", fromDeposit(deposit, "1000000")))

	res := customerPayments.void(t, w.srv.URL, w.admin, receipt.ID, receipt.Version, "2026-04-20", "Salah")

	if res.postingProblem(t).code != "CUSTOMER_DEPOSIT_USED" || !strings.Contains(violation(t, res, "customer_deposit"), *invoice.Number) {
		t.Fatalf("void of the payment = %s, want CUSTOMER_DEPOSIT_USED naming %s", res.body, *invoice.Number)
	}
	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-04-25", "Salah nilai")
	if read := w.balanceOf(t, deposit); read.Balance.Remaining != "1000000" || len(read.Balance.Uses) != 0 {
		t.Errorf("balance after the void = %+v, want 1000000 left and no use", read.Balance)
	}
	if got := w.accountBalance(t, w.salesDeposit); got != "1000000 CREDIT" {
		t.Errorf("Uang Muka Penjualan = %s, want 1000000 CREDIT", got)
	}
	current := decodeInto[customerPayment](t, customerPayments.mustGet(t, w.srv.URL, w.admin, receipt.ID))
	early := customerPayments.void(t, w.srv.URL, w.admin, receipt.ID, current.Version, "2026-04-20", "Salah")
	if early.postingProblem(t).code != "CUSTOMER_DEPOSIT_USED" || violation(t, early, "void_date") == "" {
		t.Errorf("void dated before the invoice's void = %s, want it refused on void_date", early.body)
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, receipt.ID, current.Version, "2026-04-25", "Salah")
}

func TestAFullCreditNoteOnAnInvoiceDeductingADepositTurnsWhatExceedsItsBalanceIntoCustomerCredit(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000")))

	note := w.postedNoteWithBuyerNote(t, w.withTaxInvoice(t, invoice.submittedInvoice), "2026-04-20", "100000000")

	if note.Total != "111000000" || valueOf(note.InvoiceReduction) != "77700000" || valueOf(note.CreditAmount) != "33300000" {
		t.Errorf("note total %s, reduction %s, credit %s; want 111000000, 77700000 and 33300000",
			note.Total, valueOf(note.InvoiceReduction), valueOf(note.CreditAmount))
	}
	after := w.getDeducting(t, invoice.ID)
	if after.Settlement.Outstanding != "0" || valueOf(after.AfterNotes) != "0" {
		t.Errorf("outstanding %s, Kuitansi %s, want both 0", after.Settlement.Outstanding, valueOf(after.AfterNotes))
	}
	if read := w.balanceOf(t, deposit); read.Balance.Remaining != "0" {
		t.Errorf("the deposit came back: %s left", read.Balance.Remaining)
	}
}

func TestACreditNoteCorrectsOnlyThePPh23AboveWhatStaysAfterTheDeposit(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000")))
	w.postedPayment(t, bank, invoice.submittedInvoice, "2026-04-15", "76300000", "1400000")

	// Half is cancelled: 50000000 stays, on which 1000000 is estimated, of the 1400000 withheld on the invoice.
	taxed := w.withTaxInvoice(t, invoice.submittedInvoice)
	// The uang muka was received with nothing withheld, so it adds nothing to correct.
	options := decodeInto[struct {
		Invoices []struct {
			DepositPPh23Left *string `json:"deposit_pph23_withheld_left"`
		} `json:"invoices"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
	if len(options.Invoices) != 1 || valueOf(options.Invoices[0].DepositPPh23Left) != "0" {
		t.Errorf("form options = %+v, want the invoice with deposit_pph23_withheld_left 0", options.Invoices)
	}
	note := w.postedNoteWithBuyerNote(t, taxed, "2026-04-20", "50000000")

	if got := valueOf(note.PPh23Correction); got != "400000" {
		t.Errorf("Koreksi PPh 23 = %s, want 400000", got)
	}
}

// withheldDeposit is a posted Uang Muka Pelanggan of amount with PPN dated 2026-03-10, received in full that day
// with pph23 of PPh 23 withheld and the rest in cash. pph23 "" withholds nothing.
func (w world) withheldDeposit(t *testing.T, bank cashAccount, amount, cash, pph23 string) customerDeposit {
	t.Helper()
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-10", amount, &w.ppn))
	allocation := depositReceipt(deposit, cash)
	if pph23 != "" {
		allocation = withPPh23(allocation, pph23)
	}
	w.postedReceipt(t, bank, "2026-03-10", cash, allocation)
	return deposit
}

// depositedInvoice is the invoice of #772: a service of 51000000 with PPN (total 56610000, Faktur Pajak recorded)
// deducting a Uang Muka Pelanggan of 20000000 received with depositPPh23 withheld, so 34410000 is billed. The
// Customer pays it on 2026-04-15 with 600000 of PPh 23 withheld, unless unpaid. Estimated PPh 23 of the whole
// service is 1020000.
func (w world) depositedInvoice(t *testing.T, depositPPh23 string, paid bool) (submittedInvoice, customerDeposit) {
	t.Helper()
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	cash := "22200000"
	if depositPPh23 != "" {
		cash = "21800000"
	}
	deposit := w.withheldDeposit(t, bank, "20000000", cash, depositPPh23)
	invoice := w.withTaxInvoice(t, w.postedDeducting(t, w.deductingBody("2026-04-10", "51000000", fromDeposit(deposit, "20000000"))).submittedInvoice)
	if paid {
		w.postedPayment(t, bank, invoice, "2026-04-15", "33810000", "600000")
	}
	return invoice, deposit
}

// certificatesByInvoice renders each Bukti Potong as "amount status" under the number of what it was withheld on.
func (w world) certificatesByInvoice(t *testing.T) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, c := range w.certificates(t, url.Values{}) {
		out[c.Invoice.Number] += c.Amount + " " + c.Status + "; "
	}
	return out
}

func (w world) receiveAllCertificates(t *testing.T) {
	t.Helper()
	for i, c := range w.certificates(t, url.Values{}) {
		w.mustOK(t, w.receiveCertificates(t, w.admin, fmt.Sprintf("BP-%d", i+1), "2026-04-16", c))
	}
}

func (w world) depositPPh23Left(t *testing.T) string {
	t.Helper()
	options := decodeInto[struct {
		Invoices []struct {
			Withheld string `json:"pph23_withheld_left"`
			Deposit  string `json:"deposit_pph23_withheld_left"`
		} `json:"invoices"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
	if len(options.Invoices) != 1 {
		t.Fatalf("form options = %+v, want one invoice", options)
	}
	return options.Invoices[0].Withheld + " + " + options.Invoices[0].Deposit
}

func TestACreditNoteAlsoCorrectsThePPh23WithheldOnTheUangMukaTheInvoiceDeducted(t *testing.T) {
	for _, tc := range []struct {
		name         string
		depositPPh23 string
		unpaid       bool
		cancelled    string
		offered      string
		correction   string
		reduction    string
		credit       string
		onInvoice    string
		onDeposit    string
	}{
		{
			name: "every service cancelled", depositPPh23: "400000", cancelled: "51000000", offered: "600000 + 400000",
			correction: "1000000", reduction: "0", credit: "55610000", onInvoice: "0 CORRECTION_PENDING; ", onDeposit: "0 CORRECTION_PENDING; ",
		},
		{
			name: "10000000 of services stay", depositPPh23: "400000", cancelled: "41000000", offered: "600000 + 400000",
			correction: "800000", reduction: "0", credit: "44710000", onInvoice: "0 CORRECTION_PENDING; ", onDeposit: "200000 CORRECTION_PENDING; ",
		},
		{
			name: "10000000 of services stay, nothing withheld on the uang muka", cancelled: "41000000", offered: "600000 + 0",
			correction: "400000", reduction: "0", credit: "45110000", onInvoice: "200000 CORRECTION_PENDING; ",
		},
		{
			name: "every service cancelled of an unpaid invoice", depositPPh23: "400000", unpaid: true, cancelled: "51000000", offered: "0 + 400000",
			correction: "400000", reduction: "34410000", credit: "21800000", onDeposit: "0 CORRECTION_PENDING; ",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t)
			invoice, deposit := w.depositedInvoice(t, tc.depositPPh23, !tc.unpaid)
			w.receiveAllCertificates(t)
			if got := w.depositPPh23Left(t); got != tc.offered {
				t.Errorf("form options offer %s of PPh 23 withheld, want %s", got, tc.offered)
			}

			note := w.postedPPh23CreditNote(t, invoice, "2026-04-20", tc.cancelled)

			if valueOf(note.PPh23Correction) != tc.correction || valueOf(note.InvoiceReduction) != tc.reduction || valueOf(note.CreditAmount) != tc.credit {
				t.Errorf("correction %s, reduction %s, credit %s; want %s, %s and %s",
					valueOf(note.PPh23Correction), valueOf(note.InvoiceReduction), valueOf(note.CreditAmount), tc.correction, tc.reduction, tc.credit)
			}
			wantTail := "1201 DEBIT IDR@1 " + tc.correction + "=" + tc.correction + " - -; 1301 CREDIT IDR@1 " + tc.correction + "=" + tc.correction + " - -; "
			if got := entryLineSummary(note.Trail.JournalEntry.Lines); !strings.HasSuffix(got, wantTail) {
				t.Errorf("entry lines = %s, want them to end with %s", got, wantTail)
			}
			got := w.certificatesByInvoice(t)
			if got[valueOf(invoice.Number)] != tc.onInvoice || got[valueOf(deposit.Number)] != tc.onDeposit {
				t.Errorf("certificates = %v, want the invoice's %q and the uang muka's %q", got, tc.onInvoice, tc.onDeposit)
			}
		})
	}
}

func TestTwoPartialCreditNotesCorrectExactlyAllThePPh23WithheldOnTheInvoiceAndItsUangMuka(t *testing.T) {
	w := newWorld(t)
	invoice, _ := w.depositedInvoice(t, "400000", true)

	first := w.postedPPh23CreditNote(t, invoice, "2026-04-20", "41000000")
	if got := w.depositPPh23Left(t); got != "0 + 200000" {
		t.Errorf("form options offer %s after the first, want 0 + 200000", got)
	}
	second := w.postedPPh23CreditNote(t, invoice, "2026-04-21", "10000000")

	if valueOf(first.PPh23Correction) != "800000" || valueOf(second.PPh23Correction) != "200000" {
		t.Errorf("corrections %s and %s, want 800000 and 200000", valueOf(first.PPh23Correction), valueOf(second.PPh23Correction))
	}

	// Without the first, 41000000 of services stand again and only 800000 of the 1000000 would be left for their 820000.
	code := "WITHHOLDING_CERTIFICATE_CORRECTED"
	res := creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, first.ID, first.Version, voidRefusal{
		date: "2026-04-25", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, valueOf(second.Number)) {
		t.Errorf("message = %q, want it to name %s", message, valueOf(second.Number))
	}
}

func TestVoidingACreditNoteGivesBackTheBuktiPotongOfTheUangMukaUnlessItsCorrectionIsRecorded(t *testing.T) {
	w := newWorld(t)
	invoice, deposit := w.depositedInvoice(t, "400000", true)
	w.receiveAllCertificates(t)
	note := w.postedPPh23CreditNote(t, invoice, "2026-04-20", "51000000")

	creditNotes.mustVoid(t, w.srv.URL, w.admin, note.ID, note.Version, "2026-04-25", "Salah")
	got := w.certificatesByInvoice(t)
	if got[valueOf(invoice.Number)] != "600000 RECEIVED; " || got[valueOf(deposit.Number)] != "400000 RECEIVED; " {
		t.Errorf("certificates after the void = %v, want 600000 and 400000 RECEIVED again", got)
	}

	again := w.postedPPh23CreditNote(t, invoice, "2026-04-26", "51000000")
	for _, c := range w.certificates(t, url.Values{}) {
		if c.Invoice.Number == valueOf(deposit.Number) {
			w.mustOK(t, w.receiveCorrection(t, "BP-NEW", "2026-04-27", c))
		}
	}
	code := "WITHHOLDING_CORRECTION_RECEIVED"
	res := creditNotes.mustRefuseVoid(t, w.srv.URL, w.admin, again.ID, again.Version, voidRefusal{
		date: "2026-04-28", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, "BP-NEW") {
		t.Errorf("message = %q, want it to name BP-NEW", message)
	}
}

// One Uang Muka Pelanggan of 30000000 deducted by two invoices, 15000000 each: each takes at most its own 300000 of
// the PPh 23 estimated on it, and no more than its Bukti Potong still holds. What was withheld short of the estimate
// goes to the invoice posted first, whichever Nota Kredit comes first.
func TestACreditNoteTakesNoMoreOfAUangMukaBuktiPotongThanItsOwnInvoiceDeducted(t *testing.T) {
	for _, tc := range []struct {
		name, cash, pph23 string
		secondNotedFirst  bool
		first, second     string
	}{
		{name: "withheld as estimated", cash: "32700000", pph23: "600000", first: "300000", second: "300000"},
		{name: "withheld less than estimated", cash: "32900000", pph23: "400000", first: "300000", second: "100000"},
		{name: "the second invoice noted first", cash: "32900000", pph23: "400000", secondNotedFirst: true, first: "300000", second: "100000"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t)
			markWithholder(t, w, true)
			bank := createCashAccount(t, w.served, bca("BCA", w.cash))
			one, two := w.twoInvoicesSharingAWithheldDeposit(t, bank, tc.cash, tc.pph23)

			var a, b creditNote
			if tc.secondNotedFirst {
				b = w.postedPPh23CreditNote(t, two, "2026-04-20", "50000000")
				a = w.postedPPh23CreditNote(t, one, "2026-04-21", "50000000")
			} else {
				a = w.postedPPh23CreditNote(t, one, "2026-04-20", "50000000")
				b = w.postedPPh23CreditNote(t, two, "2026-04-21", "50000000")
			}

			if valueOf(a.PPh23Correction) != tc.first || valueOf(b.PPh23Correction) != tc.second {
				t.Errorf("corrections %s and %s, want %s and %s", valueOf(a.PPh23Correction), valueOf(b.PPh23Correction), tc.first, tc.second)
			}
		})
	}
}

// twoInvoicesSharingAWithheldDeposit are two invoices of 50000000, one posted before two, each deducting 15000000 of
// one Uang Muka Pelanggan of 30000000 paid with cash and pph23 withheld, both with their Faktur Pajak.
func (w world) twoInvoicesSharingAWithheldDeposit(t *testing.T, bank cashAccount, cash, pph23 string) (one, two submittedInvoice) {
	t.Helper()
	deposit := w.withheldDeposit(t, bank, "30000000", cash, pph23)
	body := func() map[string]any {
		return w.deductingBody("2026-04-10", "50000000", fromDeposit(deposit, "15000000"))
	}
	one = w.withTaxInvoice(t, w.postedDeducting(t, body()).submittedInvoice)
	two = w.postedDeducting(t, body()).submittedInvoice
	mustRecordTaxInvoice(t, w.srv.URL, w.admin, two.ID, "04002600000012346", "2026-04-12")
	return one, two
}

// A Nota Kredit of one invoice counts on its part of a Uang Muka Pelanggan withheld short, and the other invoice's note
// must not take that part too: 700000 stays on the Bukti Potong for the 35000000 of services left on the first.
func TestACreditNoteOnTheOtherInvoiceLeavesThePartAnEarlierOneCountedOn(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	one, two := w.twoInvoicesSharingAWithheldDeposit(t, bank, "32900000", "400000")
	w.postedPayment(t, bank, one, "2026-04-15", "1000000", "700000")

	first := w.postedPPh23CreditNote(t, one, "2026-04-20", "15000000")
	other := w.postedPPh23CreditNote(t, two, "2026-04-21", "50000000")

	if valueOf(first.PPh23Correction) != "300000" || valueOf(other.PPh23Correction) != "100000" {
		t.Errorf("corrections %s and %s, want 300000 and 100000", valueOf(first.PPh23Correction), valueOf(other.PPh23Correction))
	}
}

// The other invoice's Nota Kredit does not hide that the Void of a receipt would leave less PPh 23 withheld than the
// services left need.
func TestAReceiptIsNotVoidedWhenOnlyTheOtherInvoicesPartOfAUangMukaWouldCoverIt(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	one, two := w.twoInvoicesSharingAWithheldDeposit(t, bank, "32900000", "400000")
	withheld := w.postedPayment(t, bank, one, "2026-04-15", "1000000", "200000")
	w.postedPayment(t, bank, one, "2026-04-16", "1000000", "500000")
	w.postedPPh23CreditNote(t, two, "2026-04-20", "50000000")
	note := w.postedPPh23CreditNote(t, one, "2026-04-21", "35000000")

	code := "WITHHOLDING_CERTIFICATE_CORRECTED"
	res := customerPayments.mustRefuseVoid(t, w.srv.URL, w.admin, withheld.ID, withheld.Version, voidRefusal{
		date: "2026-04-25", reason: "Salah", code: code, fields: []string{"withholding_certificates " + code},
	})
	if message := res.postingMessage(t, "withholding_certificates"); !strings.Contains(message, valueOf(note.Number)) {
		t.Errorf("message = %q, want it to name %s", message, valueOf(note.Number))
	}
}

// The Uang Muka Pelanggan had 400000 withheld of its 600000, of which 300000 belongs to the other invoice, posted
// first, and 100000 to this one. That invoice's Nota Kredit is no reason to refuse the Void of a receipt that withheld
// nothing.
func TestACreditNoteOnAnotherInvoiceOfTheSameUangMukaDoesNotBlockTheVoidOfAReceipt(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	other, invoice := w.twoInvoicesSharingAWithheldDeposit(t, bank, "32900000", "400000")
	w.postedPayment(t, bank, invoice, "2026-04-15", "1000000", "700000")
	cashOnly := w.postedReceipt(t, bank, "2026-04-16", "1000000", invoiceAllocation(invoice, "1000000"))
	w.postedPPh23CreditNote(t, invoice, "2026-04-20", "15000000")
	w.postedPPh23CreditNote(t, other, "2026-04-21", "50000000")

	customerPayments.mustVoid(t, w.srv.URL, w.admin, cashOnly.ID, cashOnly.Version, "2026-04-25", "Salah")
}

// Only what the Customer withheld on the invoice itself comes off its Estimated PPh 23: what a Nota Kredit took off
// the Bukti Potong of the uang muka was never part of it. The line without PPh 23 keeps the invoice open.
func TestAnOpenInvoiceDoesNotCountTheUangMukaPartOfACorrection(t *testing.T) {
	w := newWorld(t)
	markWithholder(t, w, true)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit := w.withheldDeposit(t, bank, "20000000", "21800000", "400000")
	body := w.invoiceBody("2026-04-10", "2026-12-31",
		invoiceLine(w.jasa, "1", "20000000", &w.ppn), invoiceLine(w.jasa, "1", "40000000", nil))
	body["deposits"] = []map[string]any{fromDeposit(deposit, "20000000")}
	invoice := w.withTaxInvoice(t, w.postedDeducting(t, body).submittedInvoice)

	note := w.postedPPh23CreditNote(t, invoice, "2026-04-20", "20000000")

	if got := valueOf(note.PPh23Correction); got != "400000" {
		t.Fatalf("Koreksi PPh 23 = %s, want 400000", got)
	}
	open := w.openInvoices(t, w.sinar, "2026-04-30")
	if len(open) != 1 || open[0].EstimatedPPh23 != "0" {
		t.Errorf("open invoices = %+v, want the one with nothing left to withhold", open)
	}
}

func TestVATReportTakesTheDeductedDepositOffTheInvoiceMonth(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")
	invoice := w.postedDeducting(t, w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000")))

	march, april := w.vatReportOf(t, "2026-03"), w.vatReportOf(t, "2026-04")

	wantSection(t, "march output", march.Output, "27500000", "3300000", *deposit.Number+" 27500000 3300000")
	wantSection(t, "april output", april.Output, "64166667", "7700000", *invoice.Number+" 64166667 7700000")
	wantLedger(t, "march", march.OutputLedger, "3300000", "0")
	wantLedger(t, "april", april.OutputLedger, "7700000", "0")
}

func TestTheSalesInvoiceFormOffersTheCustomersDepositsWithSomethingLeft(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid, _ := w.paidDeposit(t, bank, "2026-03-10", "1000000")
	unpaid := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-11", "2000000", &w.ppn))
	used, _ := w.paidDeposit(t, bank, "2026-03-12", "500000")
	w.postedDeducting(t, w.deductingBody("2026-04-10", "5000000", fromDeposit(used, "500000"), fromDeposit(paid, "400000")))

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices/open-deposits?customer_id="+w.sinar.ID, nil, w.admin)

	if res.status != http.StatusOK {
		t.Fatalf("open deposits: status %d body %s", res.status, res.body)
	}
	got := []string{}
	for _, d := range decodeInto[struct{ Items []openCustomerDeposit }](t, res).Items {
		got = append(got, d.Number+" "+d.Remaining+" "+d.RemainingPPN+" "+valueOf(d.PaidOn))
	}
	want := []string{*paid.Number + " 600000 66000 2026-03-10", *unpaid.Number + " 2000000 220000 -"}
	if !slices.Equal(got, want) {
		t.Errorf("open deposits = %q, want %q", got, want)
	}
}

func TestSavingADraftAgainReplacesItsDeductionsAndAnEmptyListDropsThem(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "1000000")
	draft := w.createDeducting(t, w.deductingBody("2026-04-10", "5000000", fromDeposit(deposit, "400000")))

	body := w.deductingBody("2026-04-10", "5000000")
	body["deposits"], body["version"] = []map[string]any{}, draft.Version
	mustUpdate(t, w.srv.URL, w.admin, string(salesInvoices)+"/"+draft.ID, body)

	after := w.getDeducting(t, draft.ID)
	if len(after.Deposits) != 0 || after.TotalDeposit != "0" || after.NetTotal != after.Total {
		t.Errorf("after = %+v total %s net %s, want no deduction", after.Deposits, after.TotalDeposit, after.NetTotal)
	}
}
