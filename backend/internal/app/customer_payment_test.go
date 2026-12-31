package app_test

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Penerimaan Pelanggan settles Sales Invoices that are already Posted, so every draft of it here
// brings its own, posted on the day of the draft and worth 1000 (invoiceDraft). Its Cash Account is
// the one cashAccount makes.
var customerPayment = sourceDocument{
	name:         "Penerimaan Pelanggan",
	kind:         sales.JournalSourceCustomerPayment,
	numberPrefix: "PP/BCA",
	notFound:     sales.ErrCustomerPaymentNotFound,
	table:        "sls_customer_payments",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		invoice := inStatusOn(t, in, salesInvoice, "POSTED", date)
		payment, err := in.Sales.CustomerPayments().Create(context.Background(), in.By(), in.paymentDraft(in.cashAccount(t).ID, date, invoice.ID, decimal.NewFromInt(1000)))
		if err != nil {
			t.Fatalf("create customer payment: %v", err)
		}
		return customerPaymentState(payment)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		payment, err := in.Sales.CustomerPayments().Get(context.Background(), id)
		return customerPaymentState(payment), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		payment, err := in.Sales.CustomerPayments().Get(context.Background(), id)
		return payment.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Sales.CustomerPayments().Get(context.Background(), id)
		if err != nil {
			return err
		}
		draft := in.paymentDraft(current.CashAccount.ID, date(time.March, 15), current.Allocations[0].Invoice.ID, decimal.NewFromInt(1000))
		draft.Notes = "Diubah"
		_, err = in.Sales.CustomerPayments().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.CustomerPayments().Update(context.Background(), in.By(), id, sales.CustomerPaymentDraft{DocumentDate: date(time.March, 15)}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		// Not the Customer: a deactivated one still pays what it owes.
		in.setCashAccountActive(t, in.cashAccount(t), false)
		return []string{"cash_account_id "}, func(t *testing.T) { in.setCashAccountActive(t, in.cashAccount(t), true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setCustomerActive(t, in.Customer, false)
		in.setActive(t, in.Cash, false)
		in.setActive(t, in.Revenue, false)
	},
}

func customerPaymentState(p sales.CustomerPayment) documentState {
	return stateOf(p.ID, p.Status, p.Version, p.Number, p.Trail)
}

// paymentDraft is a Penerimaan Pelanggan dated date from the Customer into the Cash Account that
// settles amount of the Sales Invoice invoiceID in cash.
func (in instance) paymentDraft(cashAccountID uuid.UUID, date time.Time, invoiceID uuid.UUID, amount decimal.Decimal) sales.CustomerPaymentDraft {
	return sales.CustomerPaymentDraft{
		CustomerID: in.Customer.ID, CashAccountID: cashAccountID, DocumentDate: date, CashReceived: amount,
		Allocations: []sales.AllocationInput{{InvoiceKind: sales.InvoiceKindSales, InvoiceID: invoiceID, Cash: amount}},
	}
}

// A Sales Invoice that two Penerimaan Pelanggan together would settle beyond what it is worth may
// be settled by only one of them: each checks the remainder at Posting, and the second must
// find what the first took. The race holds the first Posting just before it writes its document,
// the invoice locked and its remainder checked, and starts the second alongside it.
func TestTwoCustomerPaymentsPostedTogetherThatExceedTheRemainderOfAnInvoiceSettleItOnlyOnce(t *testing.T) {
	in := newInstance(t)
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	submitted := func() documentState {
		draft, err := in.Sales.CustomerPayments().Create(context.Background(), in.By(), in.paymentDraft(in.cashAccount(t).ID, date(time.March, 15), invoice.ID, decimal.NewFromInt(600)))
		if err != nil {
			t.Fatalf("create customer payment: %v", err)
		}
		state := customerPaymentState(draft)
		if err := submit(in)(ref(customerPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit customer payment: %v", err)
		}
		return customerPayment.read(t, in, state.ID)
	}
	first, second := submitted(), submitted()

	r := race(t, in, customerPayment.table,
		func() error { return post(in)(ref(customerPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(customerPayment, second.ID, second.Version)) })

	posted := 0
	for _, state := range []documentState{customerPayment.read(t, in, first.ID), customerPayment.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Penerimaan Pelanggan posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"allocations.0.cash "}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
	settled, err := in.Sales.SalesInvoices().Get(context.Background(), invoice.ID)
	if err != nil {
		t.Fatalf("read the invoice: %v", err)
	}
	if got := settled.Settlement; got == nil || !got.Outstanding.Equal(decimal.NewFromInt(400)) || got.Status != finance.SettlementPartial {
		t.Errorf("the invoice's settlement is %+v, want 400 left, partly settled", got)
	}
}

// A Penerimaan Pelanggan dated before the Void of another that settled the same invoice is refused
// however the two run: here the Void is held just before it writes its document, the invoice locked,
// and the Posting starts alongside it, to read the other as voided once the Void commits (#460).
func TestAPostingThatRacesTheVoidOfTheCustomerPaymentBeforeItDoesNotTakeAnInvoiceBelowZero(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	submitted := func(day int) documentState {
		draft, err := in.Sales.CustomerPayments().Create(ctx, in.By(), in.paymentDraft(in.cashAccount(t).ID, date(time.March, day), invoice.ID, decimal.NewFromInt(1000)))
		if err != nil {
			t.Fatalf("create customer payment: %v", err)
		}
		state := customerPaymentState(draft)
		if err := submit(in)(ref(customerPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit customer payment: %v", err)
		}
		return customerPayment.read(t, in, state.ID)
	}
	backdated, first := submitted(12), submitted(15)
	if err := post(in)(ref(customerPayment, first.ID, first.Version)); err != nil {
		t.Fatalf("post customer payment: %v", err)
	}
	first = customerPayment.read(t, in, first.ID)

	r := race(t, in, customerPayment.table,
		func() error { return voidOn(in, date(time.April, 20))(ref(customerPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(customerPayment, backdated.ID, backdated.Version)) })

	if r.action != nil {
		t.Fatalf("void: %v", r.action)
	}
	if got, want := rejectedFields(t, r.contender), []string{"document_date "}; !slices.Equal(got, want) {
		t.Errorf("the Posting named %v, want %v", got, want)
	}
	if got := customerPayment.read(t, in, backdated.ID).Status; got != "SUBMITTED" {
		t.Errorf("the backdated Penerimaan Pelanggan is %s, want SUBMITTED", got)
	}
}

// Customer Credit that two Penerimaan Pelanggan together would use beyond what is available may be
// used by only one of them: each checks the credit at Posting with its sources locked, and the second
// must find what the first drew. The race holds the first Posting just before it writes its document,
// the sources locked and the credit checked, and starts the second alongside it.
func TestTwoCustomerPaymentsPostedTogetherThatUseMoreCreditThanIsAvailableUseItOnlyOnce(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	cash := in.cashAccount(t).ID
	// A payment of 1500 settles an invoice worth 1000, and the 500 over is credit.
	source := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	overpaid := in.paymentDraft(cash, date(time.March, 15), source.ID, decimal.NewFromInt(1000))
	overpaid.CashReceived = decimal.NewFromInt(1500)
	draft, err := in.Sales.CustomerPayments().Create(ctx, in.By(), overpaid)
	if err != nil {
		t.Fatalf("create the overpaid payment: %v", err)
	}
	for _, step := range []func(finance.DocumentRef) error{submit(in), post(in)} {
		if err := step(ref(customerPayment, draft.ID, int(draft.Version))); err != nil {
			t.Fatalf("move the overpaid payment to POSTED: %v", err)
		}
		draft = mustPayment(t, in, draft.ID)
	}
	// Each of two payments draws 300 of the 500 on an invoice of its own.
	submitted := func() documentState {
		invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 12))
		drawing := in.paymentDraft(cash, date(time.March, 20), invoice.ID, decimal.Zero)
		drawing.Allocations[0].CreditUsed = decimal.NewFromInt(300)
		created, err := in.Sales.CustomerPayments().Create(ctx, in.By(), drawing)
		if err != nil {
			t.Fatalf("create the payment that draws credit: %v", err)
		}
		state := customerPaymentState(created)
		if err := submit(in)(ref(customerPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit the payment that draws credit: %v", err)
		}
		return customerPayment.read(t, in, state.ID)
	}
	first, second := submitted(), submitted()

	r := race(t, in, customerPayment.table,
		func() error { return post(in)(ref(customerPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(customerPayment, second.ID, second.Version)) })

	posted := 0
	for _, state := range []documentState{customerPayment.read(t, in, first.ID), customerPayment.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Penerimaan Pelanggan posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"allocations.0.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
	credit, err := in.Sales.CustomerCredit(ctx, in.Customer.ID, nil)
	if err != nil {
		t.Fatalf("read the credit: %v", err)
	}
	if want := decimal.NewFromInt(200); !credit.Available.Equal(want) {
		t.Errorf("the credit available is %s, want %s: 300 of 500 was drawn once", credit.Available, want)
	}
}

func TestPostingAPaymentThatDrawsCreditAndVoidingItsSourceTogetherNeverDeadlockAndOneOfThemWins(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	cash := in.cashAccount(t).ID
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	overpaid := in.paymentDraft(cash, date(time.March, 15), invoice.ID, decimal.NewFromInt(1000))
	overpaid.CashReceived = decimal.NewFromInt(1500)
	source, err := in.Sales.CustomerPayments().Create(ctx, in.By(), overpaid)
	if err != nil {
		t.Fatalf("create the overpaid payment: %v", err)
	}
	for _, step := range []func(finance.DocumentRef) error{submit(in), post(in)} {
		if err := step(ref(customerPayment, source.ID, int(source.Version))); err != nil {
			t.Fatalf("move the overpaid payment to POSTED: %v", err)
		}
		source = mustPayment(t, in, source.ID)
	}
	open := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 12))
	drawing := in.paymentDraft(cash, date(time.March, 20), open.ID, decimal.Zero)
	drawing.Allocations[0].CreditUsed = decimal.NewFromInt(300)
	user, err := in.Sales.CustomerPayments().Create(ctx, in.By(), drawing)
	if err != nil {
		t.Fatalf("create the payment that draws credit: %v", err)
	}
	if err := submit(in)(ref(customerPayment, user.ID, int(user.Version))); err != nil {
		t.Fatalf("submit the payment that draws credit: %v", err)
	}
	submitted := customerPayment.read(t, in, user.ID)

	// Both wait on the Cash Account, held by a connection of its own, so each is stopped wherever its
	// locks put it; when it is let go, the Posting and the Void ask for the account and the source in
	// whichever order they take them, which is a deadlock if the two orders differ.
	racers, release := holdRow(t, in, "SELECT 1 FROM fin_cash_accounts WHERE id = $1 FOR UPDATE", cash)
	posted, voided := make(chan error, 1), make(chan error, 1)
	racers.Go(func() { posted <- post(in)(ref(customerPayment, submitted.ID, submitted.Version)) })
	if done, err := untilWaiting(t, in, 1, posted); done {
		t.Fatalf("the Posting finished while the Cash Account was held: %v", err)
	}
	racers.Go(func() {
		voided <- voidOn(in, date(time.April, 2))(ref(customerPayment, source.ID, int(source.Version)))
	})
	if done, err := untilWaiting(t, in, 2, voided); done {
		t.Fatalf("the Void finished while the Cash Account was held: %v", err)
	}
	release()
	postErr, voidErr := <-posted, <-voided

	if postErr != nil {
		t.Errorf("the Posting answered %v, want it posted: it held the source first, so the Void had to wait", postErr)
	}
	if got, want := rejectedFields(t, voidErr), []string{"customer_credit CUSTOMER_CREDIT_USED"}; !slices.Equal(got, want) {
		t.Errorf("the Void answered %v (%v), want it refused naming %v", voidErr, got, want)
	}
}

// A Void of a Penerimaan Pelanggan and a Posting of another over the same invoice and Cash Account lock in the same
// order, the account before the invoice, so neither waits on the other in a circle. The invoice is held by a
// connection of its own, so each is stopped wherever its locks put it, and both go through once it is let go.
func TestPostingAndVoidingPaymentsOfOneInvoiceTogetherNeverDeadlock(t *testing.T) {
	for _, voidFirst := range []bool{true, false} {
		t.Run(fmt.Sprintf("void first %t", voidFirst), func(t *testing.T) {
			in := newInstance(t)
			ctx := context.Background()
			cash := in.cashAccount(t).ID
			invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
			payment := func(amount int64) documentState {
				created, err := in.Sales.CustomerPayments().Create(ctx, in.By(), in.paymentDraft(cash, date(time.March, 15), invoice.ID, decimal.NewFromInt(amount)))
				if err != nil {
					t.Fatalf("create customer payment: %v", err)
				}
				return customerPaymentState(created)
			}
			first := payment(400)
			voided := mustPosted(t, in, customerPayment, first.ID, first.Version)
			second := payment(300)
			if err := submit(in)(ref(customerPayment, second.ID, second.Version)); err != nil {
				t.Fatalf("submit the second payment: %v", err)
			}
			submitted := customerPayment.read(t, in, second.ID)

			racers, release := holdRow(t, in, "SELECT 1 FROM sls_sales_invoices WHERE id = $1 FOR UPDATE", invoice.ID)
			actions := []func() error{in.voidPayment(voided), in.postPayment(submitted)}
			if !voidFirst {
				slices.Reverse(actions)
			}
			done := []chan error{make(chan error, 1), make(chan error, 1)}
			for i, action := range actions {
				racers.Go(func() { done[i] <- action() })
				if finished, err := untilWaiting(t, in, i+1, done[i]); finished {
					t.Fatalf("action %d finished while the invoice was held: %v", i, err)
				}
			}
			release()

			for i := range done {
				if err := <-done[i]; err != nil {
					t.Errorf("action %d answered %v, want both to go through", i, err)
				}
			}
			in.wantReceivable(t, invoice.ID, 700)
		})
	}
}

func (in instance) postPayment(s documentState) func() error {
	return func() error { return post(in)(ref(customerPayment, s.ID, s.Version)) }
}

func (in instance) voidPayment(s documentState) func() error {
	return func() error { return voidOn(in, date(time.March, 20))(ref(customerPayment, s.ID, s.Version)) }
}

func mustPayment(t *testing.T, in instance, id uuid.UUID) sales.CustomerPayment {
	t.Helper()
	payment, err := in.Sales.CustomerPayments().Get(context.Background(), id)
	if err != nil {
		t.Fatalf("read customer payment: %v", err)
	}
	return payment
}

// A Uang Muka Pelanggan is settled under the same lock as a Faktur Penjualan: of two Penerimaan
// Pelanggan posted together that exceed what is left of it, one is refused.
func TestTwoCustomerPaymentsPostedTogetherThatExceedACustomerDepositSettleItOnlyOnce(t *testing.T) {
	in := newInstance(t)
	deposit := inStatusOn(t, in, customerDeposit, "POSTED", date(time.March, 10))
	submitted := func() documentState {
		draft := in.paymentDraft(in.cashAccount(t).ID, date(time.March, 15), deposit.ID, decimal.NewFromInt(600))
		draft.Allocations[0].InvoiceKind = sales.InvoiceKindDeposit
		payment, err := in.Sales.CustomerPayments().Create(context.Background(), in.By(), draft)
		if err != nil {
			t.Fatalf("create customer payment: %v", err)
		}
		state := customerPaymentState(payment)
		if err := submit(in)(ref(customerPayment, state.ID, state.Version)); err != nil {
			t.Fatalf("submit customer payment: %v", err)
		}
		return customerPayment.read(t, in, state.ID)
	}
	first, second := submitted(), submitted()

	r := race(t, in, customerPayment.table,
		func() error { return post(in)(ref(customerPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(customerPayment, second.ID, second.Version)) })

	if (r.action == nil) == (r.contender == nil) {
		t.Fatalf("the first answered %v, the second %v, want exactly one refused", r.action, r.contender)
	}
	settled, err := in.Sales.CustomerDeposits().Get(context.Background(), deposit.ID)
	if err != nil {
		t.Fatalf("read the deposit: %v", err)
	}
	if got := settled.Settlement; got == nil || !got.Outstanding.Equal(decimal.NewFromInt(400)) || got.Status != finance.SettlementPartial {
		t.Errorf("the deposit's settlement is %+v, want 400 left, partly settled", got)
	}
}
