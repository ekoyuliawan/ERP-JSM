package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// creditSource is one POSTED Penerimaan Pelanggan whose overpayment (lebih bayar), or one POSTED Nota Kredit whose excess over its invoice, is Kredit Pelanggan,
// and what later payments drew of it.
type creditSource struct {
	Kind         string `json:"kind"`
	DocumentID   string `json:"document_id"`
	Number       string `json:"number"`
	DocumentDate string `json:"document_date"`
	Amount       string `json:"amount"`
	Used         string `json:"used"`
	Available    string `json:"available"`
	Uses         []struct {
		Kind       string `json:"kind"`
		DocumentID string `json:"document_id"`
		Number     string `json:"number"`
		Amount     string `json:"amount"`
	} `json:"uses"`
}

type customerCredit struct {
	Currency  currency       `json:"currency"`
	Available string         `json:"available"`
	Sources   []creditSource `json:"sources"`
}

func (w world) customerCredit(t *testing.T, c customer) customerCredit {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/customers/"+c.ID+"/credit", nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("credit of %s: status %d, want 200; body %s", c.Code, res.status, res.body)
	}
	return decodeInto[customerCredit](t, res)
}

// summary renders the sources as "number amount/used/available; " so they compare at once.
func (c customerCredit) summary() string {
	out := "available " + c.Available + ": "
	for _, s := range c.Sources {
		out += s.Number + " " + s.Amount + "/" + s.Used + "/" + s.Available
		for _, u := range s.Uses {
			out += " <-" + u.Number + ":" + u.Amount
		}
		out += "; "
	}
	return out
}

func TestAnOverpaymentBecomesCustomerCreditOfItsCustomerStayingInArTrade(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 0: "; got != want {
		t.Fatalf("credit before any payment = %q, want %q", got, want)
	}

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-31", "1500000", invoiceAllocation(invoice, "1000000"))))
	if draft.Overpayment != "500000" {
		t.Errorf("overpayment of the draft = %s, want 500000", draft.Overpayment)
	}
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 0: "; got != want {
		t.Errorf("credit with the payment still a draft = %q, want none: only POSTED payments make credit", got)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1101 DEBIT IDR@1 1500000=1500000 - -; 1201 CREDIT IDR@1 1500000=1500000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s: the overpayment is credited to AR_TRADE beside what the payment settled", got, want)
	}
	if got, want := w.invoiceSettlement(t, invoice).summary(), "0 PAID "+valueOf(posted.Number)+":1000000"; got != want {
		t.Errorf("settlement = %q, want %q: the overpayment settles nothing", got, want)
	}
	credit := w.customerCredit(t, w.sinar)
	if got, want := credit.summary(), "available 500000: "+valueOf(posted.Number)+" 500000/0/500000; "; got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}
	if credit.Currency.Code != "IDR" {
		t.Errorf("credit currency = %+v, want IDR, the currency its amounts are in", credit.Currency)
	}
}

// withCredit is allocation a with credit used besides its cash.
func withCredit(a map[string]any, credit string) map[string]any {
	a["credit_used"] = credit
	return a
}

// postedOverpayment posts a payment of cash received on date that settles invoice with cash only, so
// the rest is credit.
func (w world) postedOverpayment(t *testing.T, bank cashAccount, date string, invoice submittedInvoice, cashReceived, cash string) customerPayment {
	t.Helper()
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, date, cashReceived, invoiceAllocation(invoice, cash))))
	return decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestCreditIsUsedFromTheOldestSourceFirstAndAPaymentOfNoCashJournalsGrossLines(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	first := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	second := w.postedPlainInvoice(t, "2026-03-11", "1000000")
	older := w.postedOverpayment(t, bank, "2026-03-31", first, "1500000", "1000000")
	newer := w.postedOverpayment(t, bank, "2026-04-05", second, "1300000", "1000000")
	later := w.postedPlainInvoice(t, "2026-04-06", "600000")

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-10", "0", withCredit(invoiceAllocation(later, "0"), "600000"))))
	if a := draft.Allocations[0]; a.Cash != "0" || a.CreditUsed != "600000" || a.Settled != "600000" || draft.Overpayment != "0" {
		t.Fatalf("draft allocation = %+v overpayment %s, want 600000 credit settling 600000 with no cash", a, draft.Overpayment)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1201 DEBIT IDR@1 600000=600000 - -; 1201 CREDIT IDR@1 600000=600000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s: gross, the credit used debited and what was settled credited", got, want)
	}
	if got, want := w.invoiceSettlement(t, later).summary(), "0 PAID "+valueOf(posted.Number)+":600000"; got != want {
		t.Errorf("settlement = %q, want %q", got, want)
	}
	// 500000 of the older overpayment, then 100000 of the newer one.
	want := "available 200000: " +
		valueOf(older.Number) + " 500000/500000/0 <-" + valueOf(posted.Number) + ":500000; " +
		valueOf(newer.Number) + " 300000/100000/200000 <-" + valueOf(posted.Number) + ":100000; "
	if got := w.customerCredit(t, w.sinar).summary(); got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}
}

func TestACustomerPaymentMayUseCreditBesideCashAndOverpayAgain(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	source := w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	open := w.postedPlainInvoice(t, "2026-04-06", "1000000")

	// 300000 of the 400000 credit and 700000 of cash settle the invoice, and 50000 more is paid on top.
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-10", "750000", withCredit(invoiceAllocation(open, "700000"), "300000"))))
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1101 DEBIT IDR@1 750000=750000 - -; 1201 DEBIT IDR@1 300000=300000 - -; 1201 CREDIT IDR@1 1050000=1050000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	want := "available 150000: " + valueOf(source.Number) + " 400000/300000/100000 <-" + valueOf(posted.Number) + ":300000; " +
		valueOf(posted.Number) + " 50000/0/50000; "
	if got := w.customerCredit(t, w.sinar).summary(); got != want {
		t.Errorf("credit = %q, want %q", got, want)
	}
}

func TestCreditUsedBeyondWhatIsAvailableIsRefusedAtSubmitAndAtPostingNamingTheAllocation(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	first := w.postedPlainInvoice(t, "2026-04-06", "300000")
	second := w.postedPlainInvoice(t, "2026-04-07", "300000")

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-10", "0", withCredit(invoiceAllocation(first, "0"), "300000"), withCredit(invoiceAllocation(second, "0"), "300000"))))

	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	problem := res.postingProblem(t)
	if want := []string{"allocations.1.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}; !slices.Equal(problem.fields, want) {
		t.Errorf("fields = %v, want %v: 400000 is available and the second allocation takes it to 600000", problem.fields, want)
	}
	if message := res.postingMessage(t, "allocations.1.credit_used"); !strings.Contains(message, "400000") {
		t.Errorf("message = %q, want it to name the 400000 available", message)
	}
}

func TestVoidingTheSourceOfCreditThatAPaymentUsedIsRefusedNamingItAndVoidingTheUserGivesTheCreditBack(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	source := w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	open := w.postedPlainInvoice(t, "2026-04-06", "300000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-10", "0", withCredit(invoiceAllocation(open, "0"), "300000"))))
	user := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	res := customerPayments.void(t, w.srv.URL, w.admin, source.ID, source.Version, "2026-04-11", "Salah input")

	if problem := res.postingProblem(t); problem.code != "CUSTOMER_CREDIT_USED" || !slices.Equal(problem.fields, []string{"customer_credit CUSTOMER_CREDIT_USED"}) {
		t.Errorf("void refusal = %s %v, want CUSTOMER_CREDIT_USED on customer_credit; body %s", problem.code, problem.fields, res.body)
	}
	if message := res.postingMessage(t, "customer_credit"); !strings.Contains(message, valueOf(user.Number)) {
		t.Errorf("message = %q, want it to name %s", message, valueOf(user.Number))
	}

	customerPayments.mustVoid(t, w.srv.URL, w.admin, user.ID, user.Version, "2026-04-11", "Salah input")
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 400000: "+valueOf(source.Number)+" 400000/0/400000; "; got != want {
		t.Errorf("credit after the user was voided = %q, want %q: the credit is given back", got, want)
	}
	if got, want := w.invoiceSettlement(t, open).summary(), "300000 UNPAID "; got != want {
		t.Errorf("settlement after the user was voided = %q, want %q", got, want)
	}
	customerPayments.mustVoid(t, w.srv.URL, w.admin, source.ID, source.Version, "2026-04-12", "Salah input")
	if got, want := w.customerCredit(t, w.sinar).summary(), "available 0: "; got != want {
		t.Errorf("credit after the source was voided = %q, want none", got)
	}
}

func TestTheSourceOfCreditThatAPaymentOnlySubmittedMeansToUseCanBeVoidedAndThatPaymentIsThenRefusedAtPosting(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	source := w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	open := w.postedPlainInvoice(t, "2026-04-06", "300000")
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-04-10", "0", withCredit(invoiceAllocation(open, "0"), "300000"))))
	submitted := decodeInto[customerPayment](t, customerPayments.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	customerPayments.mustVoid(t, w.srv.URL, w.admin, source.ID, source.Version, "2026-04-11", "Salah input")

	res := customerPayments.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)
	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"allocations.0.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}) {
		t.Errorf("post refusal fields = %v, want the credit used named: the source is gone; body %s", problem.fields, res.body)
	}
}

// customerCreditOn is the credit of c that a payment dated date can draw: its sources dated no later.
func (w world) customerCreditOn(t *testing.T, c customer, date string) customerCredit {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/customers/"+c.ID+"/credit?date="+date, nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("credit of %s on %s: status %d, want 200; body %s", c.Code, date, res.status, res.body)
	}
	return decodeInto[customerCredit](t, res)
}

func TestCreditIsOnlyAvailableFromTheDateOfItsSourceOnward(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := w.postedPlainInvoice(t, "2026-03-10", "1000000")
	w.postedOverpayment(t, bank, "2026-03-31", paid, "1400000", "1000000")
	open := w.postedPlainInvoice(t, "2026-03-12", "300000")

	if got, want := w.customerCreditOn(t, w.sinar, "2026-03-30").Available, "0"; got != want {
		t.Errorf("credit available on 2026-03-30 = %s, want %s: the source is dated 2026-03-31", got, want)
	}
	if got, want := w.customerCreditOn(t, w.sinar, "2026-03-31").Available, "400000"; got != want {
		t.Errorf("credit available on 2026-03-31 = %s, want %s: the day of the source counts", got, want)
	}
	if got, want := w.customerCredit(t, w.sinar).Available, "400000"; got != want {
		t.Errorf("credit available without a date = %s, want %s", got, want)
	}

	earlier := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-25", "0", withCredit(invoiceAllocation(open, "0"), "300000"))))
	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", earlier.ID, earlier.Version)
	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"allocations.0.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}) {
		t.Fatalf("submit refusal fields = %v, want the credit used named; body %s", problem.fields, res.body)
	}
	if message := res.postingMessage(t, "allocations.0.credit_used"); !strings.Contains(message, "2026-03-25") {
		t.Errorf("message = %q, want it to name the receipt date 2026-03-25", message)
	}

	sameDay := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin,
		paymentBody(w.sinar, bank, "2026-03-31", "0", withCredit(invoiceAllocation(open, "0"), "300000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, sameDay.ID, sameDay.Version)
}
