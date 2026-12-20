package app_test

import (
	"context"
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
		payment, err := in.Sales.CreateCustomerPayment(context.Background(), in.By(), in.paymentDraft(in.cashAccount(t).ID, date, invoice.ID, decimal.NewFromInt(1000)))
		if err != nil {
			t.Fatalf("create customer payment: %v", err)
		}
		return customerPaymentState(payment)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		payment, err := in.Sales.CustomerPayment(context.Background(), id)
		return customerPaymentState(payment), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		payment, err := in.Sales.CustomerPayment(context.Background(), id)
		return payment.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Sales.CustomerPayment(context.Background(), id)
		if err != nil {
			return err
		}
		draft := in.paymentDraft(current.CashAccount.ID, date(time.March, 15), current.Allocations[0].Invoice.ID, decimal.NewFromInt(1000))
		draft.Notes = "Diubah"
		_, err = in.Sales.UpdateCustomerPayment(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.UpdateCustomerPayment(context.Background(), in.By(), id, sales.CustomerPaymentDraft{DocumentDate: date(time.March, 15)}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		customer := in.setCustomerActive(t, in.Customer, false)
		return []string{"customer_id "}, func(t *testing.T) { in.setCustomerActive(t, customer, true) }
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
		draft, err := in.Sales.CreateCustomerPayment(context.Background(), in.By(), in.paymentDraft(in.cashAccount(t).ID, date(time.March, 15), invoice.ID, decimal.NewFromInt(600)))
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
	settled, err := in.Sales.SalesInvoice(context.Background(), invoice.ID)
	if err != nil {
		t.Fatalf("read the invoice: %v", err)
	}
	if got := settled.Settlement; got == nil || !got.Outstanding.Equal(decimal.NewFromInt(400)) || got.Status != sales.SettlementPartial {
		t.Errorf("the invoice's settlement is %+v, want 400 left, partly settled", got)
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
	draft, err := in.Sales.CreateCustomerPayment(ctx, in.By(), overpaid)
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
		created, err := in.Sales.CreateCustomerPayment(ctx, in.By(), drawing)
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
	credit, err := in.Sales.CustomerCredit(ctx, in.Customer.ID)
	if err != nil {
		t.Fatalf("read the credit: %v", err)
	}
	if want := decimal.NewFromInt(200); !credit.Available.Equal(want) {
		t.Errorf("the credit available is %s, want %s: 300 of 500 was drawn once", credit.Available, want)
	}
}

func mustPayment(t *testing.T, in instance, id uuid.UUID) sales.CustomerPayment {
	t.Helper()
	payment, err := in.Sales.CustomerPayment(context.Background(), id)
	if err != nil {
		t.Fatalf("read customer payment: %v", err)
	}
	return payment
}
