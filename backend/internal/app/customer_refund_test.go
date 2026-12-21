package app_test

import (
	"context"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Pengembalian Dana Pelanggan pays back Kredit Pelanggan, so every draft of it here brings its own: a
// Sales Invoice worth 1000 posted on the day of the draft, settled by a Penerimaan Pelanggan of 1500 that
// leaves 500 of credit, of which the draft returns 400. Its Cash Account is the one cashAccount makes.
var customerRefund = sourceDocument{
	name:         "Pengembalian Dana Pelanggan",
	kind:         sales.JournalSourceCustomerRefund,
	numberPrefix: "PDP/BCA",
	notFound:     sales.ErrCustomerRefundNotFound,
	table:        "sls_customer_refunds",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		in.postedOverpayment(t, date, decimal.NewFromInt(500))
		refund, err := in.Sales.CreateCustomerRefund(context.Background(), in.By(), in.refundDraft(in.cashAccount(t).ID, date, decimal.NewFromInt(400)))
		if err != nil {
			t.Fatalf("create customer refund: %v", err)
		}
		return customerRefundState(refund)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		refund, err := in.Sales.CustomerRefund(context.Background(), id)
		return customerRefundState(refund), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		refund, err := in.Sales.CustomerRefund(context.Background(), id)
		return refund.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Sales.CustomerRefund(context.Background(), id)
		if err != nil {
			return err
		}
		draft := in.refundDraft(current.CashAccount.ID, current.DocumentDate, decimal.NewFromInt(300))
		draft.Notes = "Diubah"
		_, err = in.Sales.UpdateCustomerRefund(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.UpdateCustomerRefund(context.Background(), in.By(), id, sales.CustomerRefundDraft{DocumentDate: date(time.March, 15)}, version)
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

func customerRefundState(r sales.CustomerRefund) documentState {
	return stateOf(r.ID, r.Status, r.Version, r.Number, r.Trail)
}

// refundDraft is a Pengembalian Dana Pelanggan dated date of amount to the Customer from the Cash Account.
func (in instance) refundDraft(cashAccountID uuid.UUID, date time.Time, amount decimal.Decimal) sales.CustomerRefundDraft {
	return sales.CustomerRefundDraft{CustomerID: in.Customer.ID, CashAccountID: cashAccountID, DocumentDate: date, Amount: amount}
}

// postedOverpayment posts a Penerimaan Pelanggan dated date that pays an invoice of 1000, posted the same
// day, and overpays it by credit, which is Kredit Pelanggan of the Customer from then on.
func (in instance) postedOverpayment(t *testing.T, date time.Time, credit decimal.Decimal) sales.CustomerPayment {
	t.Helper()
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date)
	overpaid := in.paymentDraft(in.cashAccount(t).ID, date, invoice.ID, decimal.NewFromInt(1000))
	overpaid.CashReceived = overpaid.CashReceived.Add(credit)
	payment, err := in.Sales.CreateCustomerPayment(context.Background(), in.By(), overpaid)
	if err != nil {
		t.Fatalf("create the overpaid payment: %v", err)
	}
	for _, step := range []func(finance.DocumentRef) error{submit(in), post(in)} {
		if err := step(ref(customerPayment, payment.ID, int(payment.Version))); err != nil {
			t.Fatalf("move the overpaid payment to POSTED: %v", err)
		}
		payment = mustPayment(t, in, payment.ID)
	}
	return payment
}

// Customer Credit that two Pengembalian Dana Pelanggan together would pay back beyond what is available
// may be paid back by only one of them: each checks the credit at Posting with its sources locked, and
// the second must find what the first drew. The race holds the first Posting just before it writes its
// document, the sources locked and the credit checked, and starts the second alongside it. Posted
// through sales.Service, the seam spec #154 names.
func TestTwoCustomerRefundsPostedTogetherThatPayBackMoreCreditThanIsAvailablePayItBackOnlyOnce(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	cash := in.cashAccount(t).ID
	in.postedOverpayment(t, date(time.March, 15), decimal.NewFromInt(500))
	// Each of two refunds pays back 300 of the 500.
	submitted := func() documentState {
		draft, err := in.Sales.CreateCustomerRefund(ctx, in.By(), in.refundDraft(cash, date(time.March, 20), decimal.NewFromInt(300)))
		if err != nil {
			t.Fatalf("create customer refund: %v", err)
		}
		state := customerRefundState(draft)
		if _, err := in.Sales.SubmitCustomerRefund(ctx, in.By(), state.ID, state.Version); err != nil {
			t.Fatalf("submit customer refund: %v", err)
		}
		return customerRefund.read(t, in, state.ID)
	}
	post := func(s documentState) func() error {
		return func() error {
			_, err := in.Sales.PostCustomerRefund(ctx, in.By(), s.ID, s.Version)
			return err
		}
	}
	first, second := submitted(), submitted()

	r := race(t, in, customerRefund.table, post(first), post(second))

	posted := 0
	for _, state := range []documentState{customerRefund.read(t, in, first.ID), customerRefund.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Pengembalian Dana Pelanggan posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"amount CUSTOMER_CREDIT_INSUFFICIENT"}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
	credit, err := in.Sales.CustomerCredit(ctx, in.Customer.ID, nil)
	if err != nil {
		t.Fatalf("read the credit: %v", err)
	}
	if want := decimal.NewFromInt(200); !credit.Available.Equal(want) {
		t.Errorf("the credit available is %s, want %s: 300 of 500 was paid back once", credit.Available, want)
	}
}

// A Posting of a refund holds the credit source before the Cash Account and a Void of the source takes
// the source before it, so the two never wait on each other in a circle. Both wait on the Cash Account,
// held by a connection of its own, so each is stopped wherever its locks put it.
func TestPostingARefundAndVoidingTheSourceOfItsCreditTogetherNeverDeadlockAndOneOfThemWins(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	cash := in.cashAccount(t).ID
	source := in.postedOverpayment(t, date(time.March, 15), decimal.NewFromInt(500))
	draft, err := in.Sales.CreateCustomerRefund(ctx, in.By(), in.refundDraft(cash, date(time.March, 20), decimal.NewFromInt(300)))
	if err != nil {
		t.Fatalf("create customer refund: %v", err)
	}
	if _, err := in.Sales.SubmitCustomerRefund(ctx, in.By(), draft.ID, int(draft.Version)); err != nil {
		t.Fatalf("submit customer refund: %v", err)
	}
	submitted := customerRefund.read(t, in, draft.ID)

	conn, err := pgx.ConnectConfig(ctx, in.Pool.Config().ConnConfig.Copy())
	if err != nil {
		t.Fatalf("connect to hold the Cash Account: %v", err)
	}
	defer func() {
		if err := conn.Close(ctx); err != nil {
			t.Errorf("close the hold's connection: %v", err)
		}
	}()
	hold, err := conn.Begin(ctx)
	if err != nil {
		t.Fatalf("begin hold: %v", err)
	}
	var racers sync.WaitGroup
	defer racers.Wait()
	released := false
	release := func() {
		if !released {
			released = true
			if err := hold.Rollback(ctx); err != nil {
				t.Errorf("release the Cash Account: %v", err)
			}
		}
	}
	defer release()
	if _, err := hold.Exec(ctx, "SELECT 1 FROM fin_cash_accounts WHERE id = $1 FOR UPDATE", cash); err != nil {
		t.Fatalf("hold the Cash Account: %v", err)
	}
	posted, voided := make(chan error, 1), make(chan error, 1)
	racers.Go(func() { posted <- post(in)(ref(customerRefund, submitted.ID, submitted.Version)) })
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
