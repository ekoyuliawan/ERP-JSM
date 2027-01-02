// Pengembalian Dana Pelanggan (Customer Refund) pays a Customer's Kredit Pelanggan back in cash from
// one Cash Account: Debit AR_TRADE, Credit the account's Account. It draws the credit oldest source
// first and records what it drew of each, so a Void gives it back and a Void of a source can name it.
package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/shopspring/decimal"
)

const customerRefunds documentClient = "/api/v1/customer-refunds"

type customerRefund struct {
	ID           string   `json:"id"`
	DraftCode    string   `json:"draft_code"`
	Number       *string  `json:"number"`
	Status       string   `json:"status"`
	Customer     ref      `json:"customer"`
	CashAccount  ref      `json:"cash_account"`
	DocumentDate string   `json:"document_date"`
	Amount       string   `json:"amount"`
	Reference    string   `json:"reference"`
	Notes        string   `json:"notes"`
	Currency     currency `json:"currency"`
	ExchangeRate string   `json:"exchange_rate"`
	// CreditSources are the sources of credit a POSTED refund drew, oldest first.
	CreditSources []struct {
		Kind       string `json:"kind"`
		DocumentID string `json:"document_id"`
		Number     string `json:"number"`
		Amount     string `json:"amount"`
	} `json:"credit_sources"`
	// AvailableCredit and PendingRefunds are told only while the refund is not posted.
	AvailableCredit *string         `json:"available_credit"`
	PendingRefunds  []pendingRefund `json:"pending_refunds"`
	Version         int             `json:"version"`
	Trail           documentTrail   `json:"trail"`
}

// pendingRefund is another Diajukan Pengembalian Dana Pelanggan of the same Customer.
type pendingRefund struct {
	CustomerRefundID string `json:"customer_refund_id"`
	DraftCode        string `json:"draft_code"`
	Approved         bool   `json:"approved"`
	Amount           string `json:"amount"`
}

// refunds renders pending refunds as "draft code:amount,..." so it compares at once; "absent"
// where the list is missing.
func refunds(pending []pendingRefund) string {
	if pending == nil {
		return "absent"
	}
	parts := make([]string, 0, len(pending))
	for _, p := range pending {
		part := p.DraftCode + ":" + p.Amount
		if p.Approved {
			part += " approved"
		}
		parts = append(parts, part)
	}
	return strings.Join(parts, ",")
}

// refundBody is a Pengembalian Dana Pelanggan of amount to c from bank on date.
func refundBody(c customer, bank cashAccount, date, amount string) map[string]any {
	return map[string]any{
		"customer_id": c.ID, "cash_account_id": bank.ID, "document_date": date, "amount": amount,
		"reference": "TRF-001", "notes": "Pengembalian lebih bayar",
	}
}

// postedRefund posts a refund of amount of w.sinar's credit from bank on date.
func (w world) postedRefund(t *testing.T, bank cashAccount, date, amount string) customerRefund {
	t.Helper()
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, date, amount)))
	return decodeInto[customerRefund](t, customerRefunds.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// fundedBank is a Cash Account BCA over w.cash holding enough to refund from.
func (w world) fundedBank(t *testing.T) cashAccount {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-01-01", enough)
	return bank
}

func TestACustomerRefundPaysBackCreditOldestSourceFirstJournalsArTradeAgainstTheCashAccountAndIsNumberedPerAccount(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	first := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	second := w.postedPlainInvoice(t, "2026-03-11", "1000000")
	older := w.postedOverpayment(t, bank, "2026-03-31", first, "1400000", "1000000")
	newer := w.postedOverpayment(t, bank, "2026-04-02", second, "1300000", "1000000")

	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-04-05", "500000")))
	if draft.Status != "DRAFT" || draft.Number != nil || draft.Amount != "500000" || draft.Customer.Code != w.sinar.Code || draft.CashAccount.Code != "BCA" {
		t.Fatalf("draft = %+v, want a DRAFT of 500000 for %s from BCA without a number", draft, w.sinar.Code)
	}
	if got, want := w.customerCredit(t, w.sinar).Available, "700000"; got != want {
		t.Errorf("credit with the refund still a draft = %s, want %s: only POSTED refunds draw credit", got, want)
	}

	posted := decodeInto[customerRefund](t, customerRefunds.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if posted.Status != "POSTED" || valueOf(posted.Number) != "PDP/BCA/2026/04/0001" {
		t.Errorf("posted = %s %q, want POSTED PDP/BCA/2026/04/0001", posted.Status, valueOf(posted.Number))
	}
	// By name, as the bank statement says it (#775).
	if got, want := posted.Trail.JournalEntry.Description, "Pengembalian Dana Pelanggan PDP/BCA/2026/04/0001 kepada PT Sinar Jaya"; got != want {
		t.Errorf("description = %q, want %q", got, want)
	}
	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1201 DEBIT IDR@1 500000=500000 - -; 1101 CREDIT IDR@1 500000=500000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	// 400000 of the older source, then 100000 of the newer one.
	want := "available 200000: " +
		valueOf(older.Number) + " 400000/400000/0 <-" + valueOf(posted.Number) + ":400000; " +
		valueOf(newer.Number) + " 300000/100000/200000 <-" + valueOf(posted.Number) + ":100000; "
	if got := w.customerCredit(t, w.sinar).summary(); got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}
	if len(posted.CreditSources) != 2 || posted.CreditSources[0].Number != valueOf(older.Number) || posted.CreditSources[0].Amount != "400000" ||
		posted.CreditSources[1].Number != valueOf(newer.Number) || posted.CreditSources[1].Amount != "100000" {
		t.Errorf("credit sources = %+v, want 400000 of %s then 100000 of %s", posted.CreditSources, valueOf(older.Number), valueOf(newer.Number))
	}

	another := w.postedRefund(t, bank, "2026-04-06", "100000")
	if valueOf(another.Number) != "PDP/BCA/2026/04/0002" {
		t.Errorf("second number = %q, want PDP/BCA/2026/04/0002", valueOf(another.Number))
	}
}

func TestVoidingACustomerRefundGivesItsCreditBackAndVoidingTheSourceOfSpentCreditIsRefusedNamingTheRefund(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	source := w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	refund := w.postedRefund(t, bank, "2026-04-05", "300000")

	res := customerPayments.void(t, w.srv.URL, w.admin, source.ID, source.Version, "2026-04-06", "Salah input")

	if problem := res.postingProblem(t); problem.code != "CUSTOMER_CREDIT_USED" || !slices.Equal(problem.fields, []string{"customer_credit CUSTOMER_CREDIT_USED"}) {
		t.Fatalf("void refusal = %s %v, want CUSTOMER_CREDIT_USED on customer_credit; body %s", problem.code, problem.fields, res.body)
	}
	if message := res.postingMessage(t, "customer_credit"); !strings.Contains(message, valueOf(refund.Number)) {
		t.Errorf("message = %q, want it to name the refund %s", message, valueOf(refund.Number))
	}

	voided := decodeInto[customerRefund](t, customerRefunds.mustVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version, "2026-04-06", "Salah input"))
	if voided.Status != "VOIDED" {
		t.Errorf("status = %s, want VOIDED", voided.Status)
	}
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 400000: "+valueOf(source.Number)+" 400000/0/400000; "; got != want {
		t.Errorf("credit after the void = %q, want %q: the credit is given back", got, want)
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, source.ID, source.Version, "2026-04-07", "Salah input")
}

// aprilStatement is the balance of BCA on 30 April after tickedRefund: the funding of enough, 1400000
// received on 31 March and 300000 refunded on 5 April.
const aprilStatement = "1001100000"

// tickedRefund posts a refund of 300000 of the 400000 w.sinar overpaid through source, and starts the
// Bank Reconciliation of April of its Cash Account with every line ticked.
func (w world) tickedRefund(t *testing.T) (source customerPayment, refund customerRefund, ticked bankReconciliation) {
	t.Helper()
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	source = w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	refund = w.postedRefund(t, bank, "2026-04-05", "300000")
	draft := mustCreateReconciliation(t, w.served, bank.ID, "2026-04-30", aprilStatement)
	ticked = mustChangeReconciliation(t, w.served, draft, "2026-04-30", aprilStatement, []string{
		lineIDOf(t, draft, "2026-01-01", "DEBIT", enough),
		lineIDOf(t, draft, "2026-03-31", "DEBIT", "1400000"),
		lineIDOf(t, draft, "2026-04-05", "CREDIT", "300000"),
	})
	return source, refund, ticked
}

func TestACustomerRefundMatchedInACompletedReconciliationCannotBeVoidedUntilItIsReopened(t *testing.T) {
	w := newWorld(t)
	source, refund, ticked := w.tickedRefund(t)
	april := mustReconciliationAction(t, w.served, "complete", ticked)

	customerRefunds.mustRefuseVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version,
		voidRefusal{"2026-05-02", "Salah input", "DOCUMENT_RECONCILED", []string{"bank_reconciliation DOCUMENT_RECONCILED"}})
	if got, want := w.customerCredit(t, w.sinar).Available, "100000"; got != want {
		t.Errorf("credit after the refused void = %s, want %s: the refund still draws it", got, want)
	}

	mustReconciliationAction(t, w.served, "reopen", april)

	customerRefunds.mustVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version, "2026-05-02", "Salah input")
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 400000: "+valueOf(source.Number)+" 400000/0/400000; "; got != want {
		t.Errorf("credit after the void = %q, want %q: the credit is given back", got, want)
	}
}

func TestATickInADraftReconciliationDoesNotHoldACustomerRefundsVoid(t *testing.T) {
	w := newWorld(t)
	_, refund, _ := w.tickedRefund(t)

	customerRefunds.mustVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version, "2026-05-02", "Salah input")
}

func TestACustomerRefundBeyondTheCreditAvailableOnItsDateIsRefusedAtSubmitAndAtPostingNamingTheAmount(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")

	// 400000 is available from 31 March, so 400001 is too much and so is any amount dated before it.
	tooMuch := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-04-05", "400001")))
	res := customerRefunds.transition(t, w.srv.URL, w.admin, "submit", tooMuch.ID, tooMuch.Version)
	if res.status != http.StatusUnprocessableEntity {
		t.Errorf("status = %d, want 422", res.status)
	}
	if problem := res.postingProblem(t); problem.code != "CUSTOMER_CREDIT_INSUFFICIENT" || !slices.Equal(problem.fields, []string{"amount CUSTOMER_CREDIT_INSUFFICIENT"}) {
		t.Fatalf("submit refusal = %s %v, want CUSTOMER_CREDIT_INSUFFICIENT on amount; body %s", problem.code, problem.fields, res.body)
	}
	if message := res.postingMessage(t, "amount"); !strings.Contains(message, "400.000,00") {
		t.Errorf("message = %q, want it to name the 400000 available", message)
	}

	early := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-03-30", "1000")))
	res = customerRefunds.transition(t, w.srv.URL, w.admin, "submit", early.ID, early.Version)
	if message := res.postingMessage(t, "amount"); !strings.Contains(message, "30 Mar 2026") {
		t.Errorf("message = %q, want it to name the refund date 30 Mar 2026: the source is dated later", message)
	}
}

func TestACustomerRefundIsRefusedForAnInactiveCashAccountAtSubmitAndForABalanceBelowZeroAtPostingUnlessTheAccountMayOverdraw(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	// MDR holds nothing, so the 300000 it would pay back takes it 300000 below zero.
	mandiri := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1102", "Bank Mandiri")))
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, mandiri, "2026-04-05", "300000")))
	submitted := decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	res := customerRefunds.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	w.assertNegativeBalance(t, res, "cash_account_id", "MDR", "5 Apr 2026", "300.000,00")
	if got, want := w.customerCredit(t, w.sinar).Available, "400000"; got != want {
		t.Errorf("credit after the refused post = %s, want %s: nothing was drawn", got, want)
	}
	overdrawing := updateCashAccount(t, w.served, w.admin, mandiri.ID, map[string]any{
		"name": mandiri.Name, "kind": mandiri.Kind, "account_id": mandiri.Account.ID, "allow_overdraft": true, "is_active": true,
		"bank_name": mandiri.BankName, "account_number": mandiri.AccountNumber, "account_holder": mandiri.AccountHolder, "version": mandiri.Version,
	})
	if overdrawing.status != http.StatusOK {
		t.Fatalf("allow overdraft: status %d body %s", overdrawing.status, overdrawing.body)
	}
	if posted := decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)); posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED on a Cash Account that may overdraw", posted.Status)
	}

	closed := createCashAccount(t, w.served, bca("BNI", w.createBankAsset(t, "1103", "Bank BNI")))
	other := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, closed, "2026-04-06", "1000")))
	setCashAccountActive(t, w.served, closed, false)
	res = customerRefunds.transition(t, w.srv.URL, w.admin, "submit", other.ID, other.Version)
	if got, want := res.postingProblem(t).fields, []string{"cash_account_id "}; !slices.Equal(got, want) {
		t.Errorf("inactive cash account refusal fields = %v, want %v; body %s", got, want, res.body)
	}
}

func TestACustomerRefundDraftMustNameAnActiveCustomerAndCashAccountAndAPositiveAmount(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	for name, tc := range map[string]struct {
		body  map[string]any
		field string
	}{
		"no amount":     {refundBody(w.sinar, bank, "2026-04-05", "0"), "amount"},
		"negative":      {refundBody(w.sinar, bank, "2026-04-05", "-5"), "amount"},
		"too many dec.": {refundBody(w.sinar, bank, "2026-04-05", "10.555"), "amount"},
		"no customer":   {map[string]any{"cash_account_id": bank.ID, "document_date": "2026-04-05", "amount": "10"}, "customer_id"},
		"no account":    {map[string]any{"customer_id": w.sinar.ID, "document_date": "2026-04-05", "amount": "10"}, "cash_account_id"},
		"no date":       {map[string]any{"customer_id": w.sinar.ID, "cash_account_id": bank.ID, "amount": "10"}, "document_date"},
	} {
		res := customerRefunds.create(t, w.srv.URL, w.admin, tc.body)
		if res.status != http.StatusUnprocessableEntity || !strings.Contains(string(res.body), `"field":"`+tc.field+`"`) {
			t.Errorf("%s: status %d body %s, want 422 naming %s", name, res.status, res.body, tc.field)
		}
	}
}

func TestReceivablesAgingAndTheBalanceSheetCountARefundFromItsDateUntilItsVoidAndStayEqualToArTrade(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	refund := w.postedRefund(t, bank, "2026-04-05", "300000")
	customerRefunds.mustVoid(t, w.srv.URL, w.admin, refund.ID, refund.Version, "2026-04-10", "Salah input")

	for _, tc := range []struct{ asOf, credit string }{
		{"2026-04-04", "400000"}, {"2026-04-05", "100000"}, {"2026-04-09", "100000"}, {"2026-04-10", "400000"},
	} {
		report := w.agingOn(t, tc.asOf)
		want := "SINAR: | 0/0/0/0/0/0 | credit " + tc.credit + " | balance -" + tc.credit + "\nTOTAL 0/0/0/0/0/0 | credit " + tc.credit + " | balance -" + tc.credit
		if got := report.summary(); got != want {
			t.Errorf("receivables aging on %s =\n%s\nwant\n%s", tc.asOf, got, want)
		}
		if ledger := w.arTradeBalance(t, tc.asOf); !decimal.RequireFromString(report.Totals.Balance).Equal(ledger) {
			t.Errorf("total on %s = %s, want the balance of AR_TRADE %s", tc.asOf, report.Totals.Balance, ledger)
		}
		sheet := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of="+tc.asOf)
		if got := sheet.total(t, "CUSTOMER_CREDIT"); got != tc.credit {
			t.Errorf("Kredit pelanggan on the balance sheet on %s = %s, want %s as on the receivables aging", tc.asOf, got, tc.credit)
		}
		sheet.requireBalanced(t)
	}

	again := w.postedRefund(t, bank, "2026-04-12", "250000")
	report := mustBalanceSheet(t, w.srv.URL, w.admin, "as_of=2026-04-30")
	if got, want := report.total(t, "CUSTOMER_CREDIT"), "150000"; got != want {
		t.Errorf("Kredit pelanggan on the balance sheet = %s, want %s: 400000 less the 250000 of %s", got, want, valueOf(again.Number))
	}
	report.requireBalanced(t)
}

func TestCustomerRefundsNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	p := func(action string) string { return "customer_refund." + action }
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {p("read")}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {p("read"), p("create"), p("submit")}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {p("read"), p("post")}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
	reviewer, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	body := refundBody(w.sinar, bank, "2026-04-05", "300000")

	if res := customerRefunds.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
		t.Errorf("create with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerRefunds), nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerRefunds)+"/form-options", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("form options with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(customerRefunds), nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
	draft := decodeInto[customerRefund](t, customerRefunds.must(t, http.StatusCreated, "create", customerRefunds.create(t, w.srv.URL, cashier, body)))
	if res := customerRefunds.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
		t.Errorf("submit with only %s: status %d, want 403", p("post"), res.status)
	}
	submitted := decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
	if res := customerRefunds.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only %s: status %d, want 403", p("submit"), res.status)
	}
	posted := decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
	if res := customerRefunds.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-04-06", "Salah"); res.status != http.StatusForbidden {
		t.Errorf("void with only %s: status %d, want 403", p("post"), res.status)
	}
	if res := customerRefunds.void(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-06", "Salah"); res.status != http.StatusOK {
		t.Errorf("void by the administrator: status %d body %s, want 200", res.status, res.body)
	}
}

func TestACustomerRefundIsStillRefusedForADeactivatedCustomer(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	draft := decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-04-05", "1000")))
	w.deactivateCustomer(t, w.sinar)

	problem := customerRefunds.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	saved := customerRefunds.create(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-04-05", "1000"))

	if want := []string{"customer_id "}; !slices.Equal(problem.fields, want) {
		t.Errorf("fields = %v, want %v", problem.fields, want)
	}
	if got, want := saved.invalidFields(t), []string{"customer_id"}; !slices.Equal(got, want) {
		t.Errorf("fields of a new draft = %v, want %v", got, want)
	}
}

func (w world) refundStanding(t *testing.T, id string) string {
	t.Helper()
	refund := decodeInto[customerRefund](t, customerRefunds.mustGet(t, w.srv.URL, w.admin, id))
	available := "-"
	if refund.AvailableCredit != nil {
		available = *refund.AvailableCredit
	}
	return available + " [" + refunds(refund.PendingRefunds) + "]"
}

func TestACustomerRefundIsToldOfTheOtherDiajukanRefundsOfItsCustomer(t *testing.T) {
	w := newWorld(t)
	bank := w.fundedBank(t)
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	create := func(amount string) customerRefund {
		return decodeInto[customerRefund](t, customerRefunds.mustCreate(t, w.srv.URL, w.admin, refundBody(w.sinar, bank, "2026-04-05", amount)))
	}
	create("50000")
	first, second := create("300000"), create("250000")
	if got, want := w.refundStanding(t, first.ID), "400000 []"; got != want {
		t.Errorf("standing with only Drafs = %q, want %q", got, want)
	}
	first = decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, w.admin, "submit", first.ID, first.Version))
	told := first.DraftCode + ":300000"
	if got := refunds(w.customerCredit(t, w.sinar).PendingRefunds); got != told {
		t.Errorf("pending of the credit = %q, want %q", got, told)
	}
	// The credit is read with customer.read alone, which shows no refund that is not posted.
	grantUser(t, w.Pool, "pelihat@jsm.co.id", map[string][]string{"Pelihat Pelanggan": {"customer.read"}})
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/customers/"+w.sinar.ID+"/credit", nil, loginAs(t, w.srv.URL, "pelihat@jsm.co.id"))
	if got := refunds(decodeInto[customerCredit](t, res).PendingRefunds); res.status != http.StatusOK || got != "" {
		t.Errorf("pending without a refund permission: status %d, %q, want 200 and none", res.status, got)
	}
	// Together they are more than the credit: told, never refused.
	second = decodeInto[customerRefund](t, customerRefunds.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version))
	if got, want := w.refundStanding(t, second.ID), "400000 ["+told+"]"; got != want {
		t.Errorf("standing of the second = %q, want %q", got, want)
	}
	if got, want := w.refundStanding(t, first.ID), "400000 ["+second.DraftCode+":250000]"; got != want {
		t.Errorf("standing of the first = %q, want %q (itself is not told)", got, want)
	}

	customerRefunds.mustTransition(t, w.srv.URL, w.admin, "post", first.ID, first.Version)
	if got, want := w.refundStanding(t, first.ID), "- []"; got != want {
		t.Errorf("standing of a POSTED refund = %q, want %q", got, want)
	}
	if got, want := w.refundStanding(t, second.ID), "100000 []"; got != want {
		t.Errorf("standing after the first posted = %q, want %q", got, want)
	}
}
