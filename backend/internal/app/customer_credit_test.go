package app_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

// Kredit Pelanggan may not go below zero on any date (#462): a document that drew it and was voided
// still takes it in the ledger until its void date. These race the Void of such a document against a
// Posting, and the Voids of two sources against each other.

// submittedDrawing is a submitted Penerimaan Pelanggan dated d that settles a new invoice of amount with
// credit alone.
func (in instance) submittedDrawing(t *testing.T, d time.Time, amount int64) documentState {
	t.Helper()
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	drawing := in.paymentDraft(in.cashAccount(t).ID, d, invoice.ID, decimal.Zero)
	drawing.Allocations[0].CreditUsed = decimal.NewFromInt(amount)
	draft, err := in.Sales.CreateCustomerPayment(context.Background(), in.By(), drawing)
	if err != nil {
		t.Fatalf("create the payment that draws credit: %v", err)
	}
	if err := submit(in)(ref(customerPayment, draft.ID, int(draft.Version))); err != nil {
		t.Fatalf("submit the payment that draws credit: %v", err)
	}
	return customerPayment.read(t, in, draft.ID)
}

// postedDrawing is submittedDrawing posted.
func (in instance) postedDrawing(t *testing.T, d time.Time, amount int64) documentState {
	t.Helper()
	s := in.submittedDrawing(t, d, amount)
	if err := post(in)(ref(customerPayment, s.ID, s.Version)); err != nil {
		t.Fatalf("post the payment that draws credit: %v", err)
	}
	return customerPayment.read(t, in, s.ID)
}

func TestAPostingThatDrawsCreditAlongsideTheVoidOfItsUserIsNeverDatedInsideTheDaysTheUserStands(t *testing.T) {
	in := newInstance(t)
	in.postedOverpayment(t, date(time.March, 15), decimal.NewFromInt(500))
	// Submitted while the credit is still there.
	backdated := in.submittedDrawing(t, date(time.April, 1), 500)
	first := in.postedDrawing(t, date(time.March, 16), 500)

	r := race(t, in, customerPayment.table,
		func() error { return voidOn(in, date(time.April, 20))(ref(customerPayment, first.ID, first.Version)) },
		func() error { return post(in)(ref(customerPayment, backdated.ID, backdated.Version)) })

	if r.action != nil {
		t.Fatalf("void: %v", r.action)
	}
	if r.contender == nil {
		t.Errorf("the Posting went through, want it refused: it is dated inside the days the voided payment stands")
	}
	if got := customerPayment.read(t, in, backdated.ID).Status; got != "SUBMITTED" {
		t.Errorf("the backdated Penerimaan Pelanggan is %s, want SUBMITTED", got)
	}
}

// Two sources of 500, and 500 drawn that was voided on 20 April: either source may be voided on 1 April,
// not both. Their rows and Rekening do not make them queue, so only the Customer does.
func TestTwoVoidsOfCreditSourcesTogetherThatWouldLeaveTheCreditBelowZeroLetOnlyOneThrough(t *testing.T) {
	in := newInstance(t)
	receipt := in.postedOverpayment(t, date(time.March, 11), decimal.NewFromInt(500))
	note := in.postedCreditNoteCredit(t, date(time.March, 12), decimal.NewFromInt(500))
	drawing := in.postedDrawing(t, date(time.March, 16), 500)
	if err := voidOn(in, date(time.April, 20))(ref(customerPayment, drawing.ID, drawing.Version)); err != nil {
		t.Fatalf("void the drawing: %v", err)
	}

	r := race(t, in, customerPayment.table,
		func() error {
			return voidOn(in, date(time.April, 1))(ref(customerPayment, receipt.ID, int(receipt.Version)))
		},
		func() error { return voidOn(in, date(time.April, 1))(ref(creditNote, note.ID, int(note.Version))) })

	if r.action != nil {
		t.Errorf("void of the receipt: %v, want it voided: it locked the Customer first", r.action)
	}
	if got, want := rejectedFields(t, r.contender), []string{"void_date CUSTOMER_CREDIT_USED"}; !slices.Equal(got, want) {
		t.Errorf("the Void of the Nota Kredit answered %v (%v), want it refused naming %v", r.contender, got, want)
	}
}

// A source that had nothing left when the Posting picked what to lock is not drawn, even if a Void of
// its user has given its credit back by the second read: it is not locked, and another payment could
// draw it at the same time.
func TestAPostingDrawsOnlyTheCreditSourcesItLocked(t *testing.T) {
	in := newInstance(t)
	in.postedOverpayment(t, date(time.March, 11), decimal.NewFromInt(500))
	// Submitted while the older source still holds it all.
	drawing := in.submittedDrawing(t, date(time.April, 25), 500)
	// Draws all of the older source, and the second payment 200 of the newer one.
	first := in.postedDrawing(t, date(time.March, 12), 500)
	newer := in.postedOverpayment(t, date(time.March, 13), decimal.NewFromInt(500))
	in.postedDrawing(t, date(time.March, 14), 200)

	racers, release := holdRow(t, in, "SELECT 1 FROM sls_customer_payments WHERE id = $1 FOR UPDATE", newer.ID)
	posted := make(chan error, 1)
	racers.Go(func() { posted <- post(in)(ref(customerPayment, drawing.ID, drawing.Version)) })
	if done, err := untilWaiting(t, in, 1, posted); done {
		t.Fatalf("the Posting finished while the newer source was held: %v", err)
	}
	// Dated before the drawing, so only the lock is under test.
	if err := voidOn(in, date(time.April, 20))(ref(customerPayment, first.ID, first.Version)); err != nil {
		t.Fatalf("void the first drawing: %v", err)
	}
	release()

	if got, want := rejectedFields(t, <-posted), []string{"allocations.0.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}; !slices.Equal(got, want) {
		t.Errorf("the Posting named %v, want %v: the older source was not locked", got, want)
	}
}
