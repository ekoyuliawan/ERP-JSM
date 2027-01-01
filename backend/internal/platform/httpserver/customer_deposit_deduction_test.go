// Potong Uang Muka Pelanggan di Faktur Penjualan (spec #488, #496): a Faktur Penjualan of pelunasan
// deducts what a paid Uang Muka Pelanggan of the same Customer already billed.
package httpserver_test

import (
	"encoding/json"
	"net/http"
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

	// Half is cancelled: 50000000 stays, of which 30000000 was already billed as uang muka, so 2% of the
	// other 20000000 stays withheld.
	taxed := w.withTaxInvoice(t, invoice.submittedInvoice)
	// The form previews the correction with the PPh 23 of the uang muka off the estimate.
	options := decodeInto[struct {
		Invoices []struct {
			TotalDepositPPh23 *string `json:"total_deposit_pph23"`
		} `json:"invoices"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(creditNotes)+"/form-options", nil, w.admin))
	if len(options.Invoices) != 1 || valueOf(options.Invoices[0].TotalDepositPPh23) != "600000" {
		t.Errorf("form options = %+v, want the invoice with total_deposit_pph23 600000", options.Invoices)
	}
	note := w.postedNoteWithBuyerNote(t, taxed, "2026-04-20", "50000000")

	if got := valueOf(note.PPh23Correction); got != "1000000" {
		t.Errorf("Koreksi PPh 23 = %s, want 1000000", got)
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
