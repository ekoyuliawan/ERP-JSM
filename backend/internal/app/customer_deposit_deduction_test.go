package app_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// paidCustomerDeposit is a posted Uang Muka Pelanggan of 1.000 and the Penerimaan Pelanggan that
// received it, both on 10 March.
func paidCustomerDeposit(t *testing.T, in instance) (deposit, payment documentState) {
	t.Helper()
	deposit = inStatusOn(t, in, customerDeposit, "POSTED", date(time.March, 10))
	draft := in.paymentDraft(in.cashAccount(t).ID, date(time.March, 10), deposit.ID, decimal.NewFromInt(1000))
	draft.Allocations[0].InvoiceKind = sales.InvoiceKindDeposit
	created, err := in.Sales.CustomerPayments().Create(context.Background(), in.By(), draft)
	if err != nil {
		t.Fatalf("create customer payment: %v", err)
	}
	payment = customerPaymentState(created)
	if err := submit(in)(ref(customerPayment, payment.ID, payment.Version)); err != nil {
		t.Fatalf("submit customer payment: %v", err)
	}
	payment = customerPayment.read(t, in, payment.ID)
	if err := post(in)(ref(customerPayment, payment.ID, payment.Version)); err != nil {
		t.Fatalf("post customer payment: %v", err)
	}
	return deposit, customerPayment.read(t, in, payment.ID)
}

// submittedInvoiceDeducting is a submitted Faktur Penjualan of 15 March that deducts all of the deposit.
func submittedInvoiceDeducting(t *testing.T, in instance, depositID uuid.UUID) documentState {
	t.Helper()
	created, err := in.Sales.SalesInvoices().Create(context.Background(), in.By(), sales.SalesInvoiceDraft{
		CustomerID: in.Customer.ID, InvoiceDate: date(time.March, 15), DueDate: date(time.April, 14),
		Lines: []sales.SalesInvoiceLineInput{{
			ItemID: in.Item.ID, Description: "Jasa", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(5000)),
		}},
		Deposits: []sales.CustomerDepositInput{{CustomerDepositID: depositID, Amount: decimal.NewFromInt(1000)}},
	})
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	state := salesInvoiceState(created)
	if err := submit(in)(ref(salesInvoice, state.ID, state.Version)); err != nil {
		t.Fatalf("submit sales invoice: %v", err)
	}
	return salesInvoice.read(t, in, state.ID)
}

// Two Faktur Penjualan posted together may not both deduct one Uang Muka Pelanggan beyond what is left
// of it: the second must find what the first took.
func TestTwoSalesInvoicesPostedTogetherDeductACustomerDepositOnlyOnce(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	deposit, _ := paidCustomerDeposit(t, in)
	first, second := submittedInvoiceDeducting(t, in, deposit.ID), submittedInvoiceDeducting(t, in, deposit.ID)

	r := race(t, in, salesInvoice.table,
		func() error { return post(in)(ref(salesInvoice, first.ID, first.Version)) },
		func() error { return post(in)(ref(salesInvoice, second.ID, second.Version)) })

	if r.action != nil {
		t.Fatalf("the first Posting: %v", r.action)
	}
	if got, want := rejectedFields(t, r.contender), []string{"deposits.0.amount "}; !slices.Equal(got, want) {
		t.Errorf("the second Posting named %v, want %v", got, want)
	}
	read, err := in.Sales.CustomerDeposits().Get(context.Background(), deposit.ID)
	if err != nil {
		t.Fatalf("read the deposit: %v", err)
	}
	if read.Balance == nil || !read.Balance.Remaining.IsZero() || len(read.Balance.Uses) != 1 {
		t.Errorf("balance = %+v, want nothing left of one use", read.Balance)
	}
}

// A Posting that deducts a deposit and the Void of what paid it run one after the other, whichever
// comes first: a deposit is never deducted while it is not paid.
func TestAPostingThatDeductsACustomerDepositAndTheVoidOfItsPaymentDoNotBothHappen(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		first string
		want  []string
	}{
		{"the Posting first", "post", []string{"customer_deposit CUSTOMER_DEPOSIT_USED"}},
		{"the Void first", "void", []string{"deposits.0.customer_deposit_id "}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			in := newInstance(t)
			deposit, payment := paidCustomerDeposit(t, in)
			invoice := submittedInvoiceDeducting(t, in, deposit.ID)
			posting := func() error { return post(in)(ref(salesInvoice, invoice.ID, invoice.Version)) }
			voiding := func() error {
				return voidOn(in, date(time.March, 31))(ref(customerPayment, payment.ID, payment.Version))
			}

			table, action, contender := salesInvoice.table, posting, voiding
			if tc.first == "void" {
				table, action, contender = customerPayment.table, voiding, posting
			}
			r := race(t, in, table, action, contender)

			if r.action != nil {
				t.Fatalf("the %s: %v", tc.first, r.action)
			}
			if got := rejectedFields(t, r.contender); !slices.Equal(got, tc.want) {
				t.Errorf("the other named %v, want %v", got, tc.want)
			}
		})
	}
}
