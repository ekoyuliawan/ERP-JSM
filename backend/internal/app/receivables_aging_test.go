package app_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// Umur Piutang is read in one snapshot: while a Penerimaan Pelanggan is posted and voided over and over,
// every reading shows the invoice owing all of its 1000, or settled with the 500 it was overpaid as
// Kredit Pelanggan, never the invoice settled without the credit or the credit without the settlement.
func TestReceivablesAgingIsReadWholeWhilePaymentsArePostedAndVoided(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	asOf := date(time.March, 31)
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	bank := in.cashAccount(t)
	before, err := in.Sales.ReceivablesAging(ctx, asOf)
	if err != nil {
		t.Fatalf("read receivables aging: %v", err)
	}
	owing := before.Totals.Balance
	// 1500 received settle the invoice (1000) and leave 500 of credit.
	settled := owing.Sub(decimal.NewFromInt(1000)).Sub(decimal.NewFromInt(500))
	if owing.IsZero() {
		t.Fatalf("balance before any payment = %s, want the posted invoice owing", owing)
	}

	var wg sync.WaitGroup
	done := make(chan struct{})
	wg.Go(func() {
		defer close(done)
		for range 25 {
			draft := in.paymentDraft(bank.ID, date(time.March, 15), invoice.ID, decimal.NewFromInt(1000))
			draft.CashReceived = decimal.NewFromInt(1500)
			created, err := in.Sales.CreateCustomerPayment(ctx, in.By(), draft)
			if err != nil {
				t.Errorf("create customer payment: %v", err)
				return
			}
			for _, step := range []func(state documentState) error{
				func(s documentState) error { return submit(in)(ref(customerPayment, s.ID, s.Version)) },
				func(s documentState) error { return post(in)(ref(customerPayment, s.ID, s.Version)) },
				func(s documentState) error {
					return voidOn(in, date(time.March, 20))(ref(customerPayment, s.ID, s.Version))
				},
			} {
				if err := step(customerPayment.read(t, in, created.ID)); err != nil {
					t.Errorf("move the payment along: %v", err)
					return
				}
			}
		}
	})
	readings := 0
	for stop := false; !stop; {
		select {
		case <-done:
			stop = true
		default:
		}
		report, err := in.Sales.ReceivablesAging(ctx, asOf)
		if err != nil {
			t.Fatalf("read receivables aging: %v", err)
		}
		readings++
		if got := report.Totals.Balance; !got.Equal(owing) && !got.Equal(settled) {
			t.Fatalf("balance = %s after %d readings, want %s (not yet paid) or %s (paid, with credit): torn read", got, readings, owing, settled)
		}
	}
	wg.Wait()
}

func TestReceivablesAgingNeedsADate(t *testing.T) {
	in := newInstance(t)

	_, err := in.Sales.ReceivablesAging(context.Background(), time.Time{})

	if _, ok := errors.AsType[*core.ValidationError](err); !ok {
		t.Errorf("err = %v, want a *core.ValidationError on as_of", err)
	}
}
