// Uang Muka Pelanggan of a VAT Collector (spec #547, #549): it bills only its Nominal, and the invoice
// that deducts it must have its PPN collected by the same one.
package httpserver_test

import (
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

// collectedDeposit is a Uang Muka Pelanggan with what it says of the PPN its Customer collects.
type collectedDeposit struct {
	customerDeposit
	VATCollector           string `json:"vat_collector"`
	PPNCollectedByCustomer bool   `json:"ppn_collected_by_customer"`
	PPNCollected           string `json:"ppn_collected"`
	NetTotal               string `json:"net_total"`
}

// collectedDepositBody is a Uang Muka Pelanggan of amount with PPN, of which the Customer collects the
// PPN or not.
func (w world) collectedDepositBody(date, amount string, collected bool) map[string]any {
	body := w.customerDepositBody(date, amount, &w.ppn)
	body["ppn_collected_by_customer"] = collected
	return body
}

func (w world) postedCollectedDeposit(t *testing.T, body map[string]any) collectedDeposit {
	t.Helper()
	draft := decodeInto[collectedDeposit](t, customerDeposits.mustCreate(t, w.srv.URL, w.admin, body))
	return decodeInto[collectedDeposit](t, customerDeposits.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// receivedDeposit is a posted Uang Muka Pelanggan whose Tagihan bersih the Customer paid on date.
func (w world) receivedDeposit(t *testing.T, bank cashAccount, date, amount string, collected bool) collectedDeposit {
	t.Helper()
	deposit := w.postedCollectedDeposit(t, w.collectedDepositBody(date, amount, collected))
	w.postedReceipt(t, bank, date, deposit.NetTotal, depositReceipt(deposit.customerDeposit, deposit.NetTotal))
	return deposit
}

// deductingCollected is a Faktur Penjualan of one service of price with PPN that deducts deposits.
func (w world) deductingCollected(date, price string, collected bool, deposits ...map[string]any) map[string]any {
	body := w.deductingBody(date, price, deposits...)
	body["ppn_collected_by_customer"] = collected
	return body
}

// requireZeroed fails unless Piutang Usaha, Uang Muka Penjualan and PPN Keluaran each balance to 0.
func (w world) requireZeroed(t *testing.T) {
	t.Helper()
	for _, a := range []account{w.receivables, w.salesDeposit, w.outputVAT} {
		if balance := w.accountBalance(t, a); balance != "0" {
			t.Errorf("balance of %s = %s, want 0", a.Code, balance)
		}
	}
}

func TestAVATCollectorsDepositBillsItsNominalAndTheInvoiceDeductingItLeavesNothingOwing(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")

	deposit := w.postedCollectedDeposit(t, w.collectedDepositBody("2026-03-01", "30000000", true))

	if deposit.Total != "33300000" || deposit.PPNCollected != "3300000" || deposit.NetTotal != "30000000" ||
		!deposit.PPNCollectedByCustomer || deposit.VATCollector != "OTHER" {
		t.Fatalf("deposit total %s collected %s net %s flag %v collector %s, want 33300000 3300000 30000000 true OTHER",
			deposit.Total, deposit.PPNCollected, deposit.NetTotal, deposit.PPNCollectedByCustomer, deposit.VATCollector)
	}
	wantEntry := []string{
		"1201 DEBIT IDR@1 30000000=30000000", "2101 DEBIT IDR@1 3300000=3300000",
		"2130 CREDIT IDR@1 30000000=30000000", "2101 CREDIT IDR@1 3300000=3300000",
	}
	requireEntry(t, deposit.Trail.JournalEntry.Lines, wantEntry)
	w.postedReceipt(t, bank, "2026-03-01", "30000000", depositReceipt(deposit.customerDeposit, "30000000"))

	invoice := w.postedCollected(t, w.deductingCollected("2026-03-10", "100000000", true, fromDeposit(deposit.customerDeposit, "30000000")))

	if invoice.PPNCollected != "7700000" || invoice.NetTotal != "70000000" {
		t.Errorf("invoice collected %s net %s, want 7700000 70000000", invoice.PPNCollected, invoice.NetTotal)
	}
	requireEntry(t, invoice.Trail.JournalEntry.Lines, []string{
		"1201 DEBIT IDR@1 70000000=70000000",
		"2130 DEBIT IDR@1 30000000=30000000", "2101 DEBIT IDR@1 3300000=3300000", "2101 DEBIT IDR@1 7700000=7700000",
		"4101 CREDIT IDR@1 100000000=100000000", "2101 CREDIT IDR@1 11000000=11000000",
	})
	w.requireAgingEqualsLedger(t, "2026-03-31")

	w.postedReceipt(t, bank, "2026-03-31", "70000000", invoiceAllocation(invoice.submittedInvoice, "70000000"))

	w.requireZeroed(t)
	if report := w.agingOn(t, "2026-03-31"); len(report.Customers) != 0 {
		t.Errorf("aging = %s, want empty", report.summary())
	}
}

// requireEntry fails unless lines are exactly want, in order.
func requireEntry(t *testing.T, lines []journalEntryLine, want []string) {
	t.Helper()
	got := strings.Split(strings.TrimSuffix(entryLineSummary(lines), "; "), "; ")
	if len(got) != len(want) {
		t.Fatalf("entry = %q, want %d lines like %q", got, len(want), want)
	}
	for i := range want {
		if !strings.HasPrefix(got[i], want[i]) {
			t.Errorf("entry line %d = %q, want %q", i+1, got[i], want[i])
		}
	}
}

func TestThreePartialDeductionsOfAVATCollectorsDepositLeaveNothingBehind(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	deposit := w.receivedDeposit(t, bank, "2026-03-01", "10000001", true)

	// Each part's PPN rounds down on its own, so the last must take what the first two left.
	deductedPPN := decimal.Zero
	for _, part := range []string{"3333332", "3333332", "3333337"} {
		invoice := w.postedCollected(t, w.deductingCollected("2026-03-10", "20000000", true, fromDeposit(deposit.customerDeposit, part)))
		w.postedReceipt(t, bank, "2026-03-31", invoice.NetTotal, invoiceAllocation(invoice.submittedInvoice, invoice.NetTotal))
		deductedPPN = deductedPPN.Add(decimal.RequireFromString(invoice.Deposits[0].PPNAmount))
	}

	if deductedPPN.String() != "1100000" {
		t.Errorf("deducted PPN = %s in all, want the deposit's 1100000", deductedPPN)
	}
	w.requireZeroed(t)
	if balance := w.balanceOf(t, deposit.customerDeposit); balance.Balance == nil || balance.Balance.Remaining != "0" {
		t.Errorf("balance = %+v, want nothing remaining", balance.Balance)
	}
}

func TestAnInvoiceDeductsOnlyADepositWhosePPNIsCollectedAsItsOwn(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	collected := w.receivedDeposit(t, bank, "2026-03-01", "20000000", true)
	ourOwn := w.receivedDeposit(t, bank, "2026-03-01", "5000000", false)

	for _, tc := range []struct {
		deposit   collectedDeposit
		collected bool
		saying    string
	}{
		{collected, false, "dipungut Pelanggan, sedangkan PPN faktur ini dipungut JSM"},
		{ourOwn, true, "dipungut JSM, sedangkan PPN faktur ini dipungut Pelanggan"},
	} {
		res := w.refusedDeduction(t, w.deductingCollected("2026-03-10", "100000000", tc.collected,
			fromDeposit(tc.deposit.customerDeposit, tc.deposit.Amount)))

		if got := violation(t, res, "deposits.0.customer_deposit_id"); !strings.Contains(got, valueOf(tc.deposit.Number)) || !strings.Contains(got, tc.saying) {
			t.Errorf("violation = %q, want one naming %s and saying %q; body %s", got, valueOf(tc.deposit.Number), tc.saying, res.body)
		}
	}
}

func TestADepositWithoutPPNIsDeductedFromAnInvoiceWhosePPNIsCollected(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	deposit := w.postedCustomerDeposit(t, w.customerDepositBody("2026-03-01", "20000000", nil))
	w.postedReceipt(t, bank, "2026-03-01", "20000000", depositReceipt(deposit, "20000000"))

	invoice := w.postedCollected(t, w.deductingCollected("2026-03-10", "100000000", true, fromDeposit(deposit, "20000000")))

	if invoice.PPNCollected != "11000000" || invoice.NetTotal != "80000000" {
		t.Errorf("invoice collected %s net %s, want 11000000 80000000", invoice.PPNCollected, invoice.NetTotal)
	}
}

func TestADepositFreezesItsVATCollectorAndIsRefusedForACustomerThatCollectsNone(t *testing.T) {
	w := newWorld(t)
	draft := decodeInto[collectedDeposit](t, customerDeposits.mustCreate(t, w.srv.URL, w.admin, w.collectedDepositBody("2026-03-01", "30000000", true)))

	res := customerDeposits.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	if got := violation(t, res, "ppn_collected_by_customer"); got == "" {
		t.Fatalf("submit answered %s, want a violation on ppn_collected_by_customer", res.body)
	}
	markCollector(t, w, "GOVERNMENT")
	submitted := decodeInto[collectedDeposit](t, customerDeposits.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	markCollector(t, w, "NONE")
	posted := decodeInto[collectedDeposit](t, customerDeposits.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if posted.VATCollector != "GOVERNMENT" || posted.PPNCollected != "3300000" {
		t.Errorf("posted = collector %s collected %s, want GOVERNMENT 3300000", posted.VATCollector, posted.PPNCollected)
	}
}

func TestADepositWithoutPPNIsNeverCollectedAndSavingSaysWhetherItIs(t *testing.T) {
	w := newWorld(t)
	markCollector(t, w, "OTHER")
	body := w.customerDepositBody("2026-03-01", "100000000", nil)
	body["ppn_collected_by_customer"] = true

	draft := decodeInto[collectedDeposit](t, customerDeposits.mustCreate(t, w.srv.URL, w.admin, body))

	if draft.PPNCollectedByCustomer || draft.PPNCollected != "0" || draft.NetTotal != "100000000" {
		t.Errorf("draft = flag %v collected %s net %s, want false 0 100000000", draft.PPNCollectedByCustomer, draft.PPNCollected, draft.NetTotal)
	}
	delete(body, "ppn_collected_by_customer")
	res := customerDeposits.create(t, w.srv.URL, w.admin, body)
	if got := res.invalidFields(t); len(got) != 1 || got[0] != "ppn_collected_by_customer" {
		t.Errorf("invalid fields = %v, want ppn_collected_by_customer; body %s", got, res.body)
	}
}

func TestVoidingAnInvoiceOfAVATCollectorGivesItsDepositBack(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markCollector(t, w, "OTHER")
	deposit := w.receivedDeposit(t, bank, "2026-03-01", "30000000", true)
	invoice := w.postedCollected(t, w.deductingCollected("2026-03-10", "100000000", true, fromDeposit(deposit.customerDeposit, "30000000")))

	salesInvoices.mustVoid(t, w.srv.URL, w.admin, invoice.ID, invoice.Version, "2026-03-31", "Batal")

	if balance := w.balanceOf(t, deposit.customerDeposit); balance.Balance == nil || balance.Balance.Remaining != "30000000" {
		t.Errorf("balance = %+v, want 30000000 remaining", balance.Balance)
	}
	if got := w.accountBalance(t, w.outputVAT); got != "0" {
		t.Errorf("PPN Keluaran = %s, want 0", got)
	}
	w.requireAgingEqualsLedger(t, "2026-03-31")
}
