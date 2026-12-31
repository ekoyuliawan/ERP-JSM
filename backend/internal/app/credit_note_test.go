package app_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// A Nota Kredit cancels part of a Sales Invoice that is already Posted, so every draft of it here
// brings its own, posted on the day of the draft and worth 1000 (invoiceDraft), and cancels 400 of it.
var creditNote = sourceDocument{
	name:         "Nota Kredit",
	kind:         sales.JournalSourceCreditNote,
	numberPrefix: "NK",
	notFound:     sales.ErrCreditNoteNotFound,
	table:        "sls_credit_notes",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		invoice := inStatusOn(t, in, salesInvoice, "POSTED", date)
		note, err := in.Sales.CreditNotes().Create(context.Background(), in.By(), in.creditNoteDraft(invoice.ID, date, decimal.NewFromInt(400)))
		if err != nil {
			t.Fatalf("create credit note: %v", err)
		}
		return creditNoteState(note)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		note, err := in.Sales.CreditNotes().Get(context.Background(), id)
		return creditNoteState(note), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		note, err := in.Sales.CreditNotes().Get(context.Background(), id)
		return note.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		current, err := in.Sales.CreditNotes().Get(context.Background(), id)
		if err != nil {
			return err
		}
		draft := in.creditNoteDraft(current.SalesInvoice.ID, date(time.March, 15), decimal.NewFromInt(300))
		draft.Notes = "Diubah"
		_, err = in.Sales.CreditNotes().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.CreditNotes().Update(context.Background(), in.By(), id, sales.CreditNoteDraft{DocumentDate: date(time.March, 15)}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		revenue := in.setActive(t, in.Revenue, false)
		return []string{"lines.0.revenue_account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) { in.setActive(t, revenue, true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setCustomerActive(t, in.Customer, false)
		in.setItemActive(t, in.Item, false)
		in.setActive(t, in.Revenue, false)
		in.retireCostCenter(t)
	},
}

func creditNoteState(n sales.CreditNote) documentState {
	return stateOf(n.ID, n.Status, n.Version, n.Number, n.Trail)
}

// creditNoteDraft is a Nota Kredit dated date that cancels amount of the first line of the Sales Invoice
// invoiceID, for a reason.
func (in instance) creditNoteDraft(invoiceID uuid.UUID, date time.Time, amount decimal.Decimal) sales.CreditNoteDraft {
	return sales.CreditNoteDraft{
		SalesInvoiceID: invoiceID, DocumentDate: date, Reason: "Jasa dibatalkan",
		Lines: []sales.CreditNoteLineInput{{InvoiceLineNo: 1, Amount: decimal.NewNullDecimal(amount)}},
	}
}

// A line of a Sales Invoice that two Nota Kredit together would cancel beyond what it is worth may be
// cancelled by only one of them: each checks the remainder of the line at Posting with the invoice and
// its lines locked, and the second must find what the first cancelled. The race holds the first
// Posting just before it writes its document and starts the second alongside it.
func TestTwoCreditNotesPostedTogetherThatExceedAnInvoiceLineCancelItOnlyOnce(t *testing.T) {
	in := newInstance(t)
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	submitted := func() documentState {
		draft, err := in.Sales.CreditNotes().Create(context.Background(), in.By(), in.creditNoteDraft(invoice.ID, date(time.March, 15), decimal.NewFromInt(600)))
		if err != nil {
			t.Fatalf("create credit note: %v", err)
		}
		state := creditNoteState(draft)
		if _, err := in.Sales.CreditNotes().Submit(context.Background(), in.By(), state.ID, state.Version); err != nil {
			t.Fatalf("submit credit note: %v", err)
		}
		return creditNote.read(t, in, state.ID)
	}
	// Posted through sales.Service, the seam the ticket names, not through finance's lifecycle.
	post := func(s documentState) func() error {
		return func() error {
			_, err := in.Sales.CreditNotes().Post(context.Background(), in.By(), s.ID, s.Version)
			return err
		}
	}
	first, second := submitted(), submitted()

	r := race(t, in, creditNote.table,
		post(first), post(second))

	posted := 0
	for _, state := range []documentState{creditNote.read(t, in, first.ID), creditNote.read(t, in, second.ID)} {
		if state.Status == "POSTED" {
			posted++
		}
	}
	if posted != 1 || (r.action == nil) == (r.contender == nil) {
		t.Fatalf("%d Nota Kredit posted (the first answered %v, the second %v), want exactly one, the other refused", posted, r.action, r.contender)
	}
	refused := r.action
	if refused == nil {
		refused = r.contender
	}
	if got, want := rejectedFields(t, refused), []string{"lines.0.amount CREDIT_NOTE_LINE_EXCEEDED"}; !slices.Equal(got, want) {
		t.Errorf("the refused Posting named %v, want %v", got, want)
	}
	reduced, err := in.Sales.SalesInvoices().Get(context.Background(), invoice.ID)
	if err != nil {
		t.Fatalf("read the invoice: %v", err)
	}
	if got := reduced.Settlement; got == nil || !got.Outstanding.Equal(decimal.NewFromInt(400)) || got.Status != finance.SettlementPartial {
		t.Errorf("the invoice's settlement is %+v, want 400 left, partly settled", got)
	}
}

// The Faktur Pajak number of an invoice may not be replaced once a Nota Kredit refers to it, and a
// Nota Kredit posting and a replacement running together must end as one ran after the other: the
// replacement either finished first, or waits for the posting and is refused. The race holds the
// Posting just before it writes its document and starts the replacement alongside it.
func TestAFakturPajakNumberReplacedWhileACreditNotePostsIsRefusedOrComesFirst(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	const recorded, replacement = "04002600000012345", "04002600000067890"
	record := func(number string) func() error {
		return func() error {
			_, err := in.Sales.SalesInvoices().RecordTaxInvoice(ctx, in.By(), invoice.ID, finance.TaxInvoiceInput{Number: number, Date: date(time.March, 12)})
			return err
		}
	}
	if err := record(recorded)(); err != nil {
		t.Fatalf("record the Faktur Pajak: %v", err)
	}
	draft, err := in.Sales.CreditNotes().Create(ctx, in.By(), in.creditNoteDraft(invoice.ID, date(time.March, 15), decimal.NewFromInt(400)))
	if err != nil {
		t.Fatalf("create credit note: %v", err)
	}
	if _, err := in.Sales.CreditNotes().Submit(ctx, in.By(), draft.ID, int(draft.Version)); err != nil {
		t.Fatalf("submit credit note: %v", err)
	}
	submitted := creditNote.read(t, in, draft.ID)

	r := race(t, in, creditNote.table,
		func() error {
			_, err := in.Sales.CreditNotes().Post(ctx, in.By(), submitted.ID, submitted.Version)
			return err
		},
		record(replacement))

	if r.action != nil {
		t.Fatalf("the Posting answered %v, want it to go through: replacing a number never refuses it", r.action)
	}
	held, err := in.Sales.SalesInvoices().Get(ctx, invoice.ID)
	if err != nil || held.TaxInvoice == nil {
		t.Fatalf("read the invoice: %v %+v", err, held.TaxInvoice)
	}
	switch {
	case r.contenderFirst && r.contender == nil && held.TaxInvoice.Number == replacement:
		// The replacement ran first, before the Nota Kredit referred to the number.
	case !r.contenderFirst && held.TaxInvoice.Number == recorded:
		if _, refused := errors.AsType[*core.ValidationError](r.contender); !refused {
			t.Errorf("the replacement answered %v, want a validation error on number: the Nota Kredit was posted first", r.contender)
		}
	default:
		t.Errorf("the replacement answered %v (first: %t), yet the invoice holds %s: not an order one after the other", r.contender, r.contenderFirst, held.TaxInvoice.Number)
	}
}

// postedCreditNoteCredit posts a Nota Kredit dated date that cancels credit of a Sales Invoice a payment
// settled in full, so all of it is Kredit Pelanggan of the Customer.
func (in instance) postedCreditNoteCredit(t *testing.T, date time.Time, credit decimal.Decimal) sales.CreditNote {
	t.Helper()
	ctx := context.Background()
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date)
	payment, err := in.Sales.CustomerPayments().Create(ctx, in.By(), in.paymentDraft(in.cashAccount(t).ID, date, invoice.ID, decimal.NewFromInt(1000)))
	if err != nil {
		t.Fatalf("create the payment of the invoice: %v", err)
	}
	for _, step := range []func(finance.DocumentRef) error{submit(in), post(in)} {
		if err := step(ref(customerPayment, payment.ID, int(payment.Version))); err != nil {
			t.Fatalf("move the payment to POSTED: %v", err)
		}
		payment = mustPayment(t, in, payment.ID)
	}
	note, err := in.Sales.CreditNotes().Create(ctx, in.By(), in.creditNoteDraft(invoice.ID, date, credit))
	if err != nil {
		t.Fatalf("create credit note: %v", err)
	}
	if _, err := in.Sales.CreditNotes().Submit(ctx, in.By(), note.ID, int(note.Version)); err != nil {
		t.Fatalf("submit credit note: %v", err)
	}
	submitted := creditNote.read(t, in, note.ID)
	if _, err := in.Sales.CreditNotes().Post(ctx, in.By(), submitted.ID, submitted.Version); err != nil {
		t.Fatalf("post credit note: %v", err)
	}
	note, err = in.Sales.CreditNotes().Get(ctx, note.ID)
	if err != nil {
		t.Fatalf("read the credit note: %v", err)
	}
	return note
}

// Kredit Pelanggan that two Pengembalian Dana Pelanggan together would pay back beyond what a Nota Kredit
// left of its invoice may be paid back by only one of them: the Nota Kredit is a credit source locked
// like a payment, and the second refund must find what the first drew of it.
func TestTwoCustomerRefundsPostedTogetherThatPayBackMoreOfACreditNotesCreditPayItBackOnlyOnce(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	cash := in.cashAccount(t).ID
	in.postedCreditNoteCredit(t, date(time.March, 15), decimal.NewFromInt(500))
	submitted := func() documentState {
		draft, err := in.Sales.CustomerRefunds().Create(ctx, in.By(), in.refundDraft(cash, date(time.March, 20), decimal.NewFromInt(300)))
		if err != nil {
			t.Fatalf("create customer refund: %v", err)
		}
		if _, err := in.Sales.CustomerRefunds().Submit(ctx, in.By(), draft.ID, int(draft.Version)); err != nil {
			t.Fatalf("submit customer refund: %v", err)
		}
		return customerRefund.read(t, in, draft.ID)
	}
	post := func(s documentState) func() error {
		return func() error {
			_, err := in.Sales.CustomerRefunds().Post(ctx, in.By(), s.ID, s.Version)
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

// A Penerimaan Pelanggan that draws the credit of a Nota Kredit and a Void of that Nota Kredit running
// together must end as one ran after the other: the payment locks its credit sources, this Nota Kredit's
// row among them, before it writes, so the Void waits for it and then finds the credit used.
func TestAPaymentUsingTheCreditOfACreditNoteAndTheVoidOfThatNoteTogetherLeaveThePaymentPostedAndTheVoidRefused(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	note := in.postedCreditNoteCredit(t, date(time.March, 15), decimal.NewFromInt(500))
	open := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 16))
	draft := in.paymentDraft(in.cashAccount(t).ID, date(time.March, 20), open.ID, decimal.NewFromInt(500))
	draft.Allocations[0].CreditUsed = decimal.NewFromInt(500)
	created, err := in.Sales.CustomerPayments().Create(ctx, in.By(), draft)
	if err != nil {
		t.Fatalf("create the payment: %v", err)
	}
	if err := submit(in)(ref(customerPayment, created.ID, int(created.Version))); err != nil {
		t.Fatalf("submit the payment: %v", err)
	}
	submitted := customerPayment.read(t, in, created.ID)

	r := race(t, in, customerPayment.table,
		func() error { return post(in)(ref(customerPayment, submitted.ID, submitted.Version)) },
		func() error { return voidOn(in, date(time.March, 25))(ref(creditNote, note.ID, int(note.Version))) })

	if r.action != nil {
		t.Errorf("the payment answered %v, want it posted: it locked the credit source first, so the Void had to wait", r.action)
	}
	if got, want := rejectedFields(t, r.contender), []string{"customer_credit CUSTOMER_CREDIT_USED"}; !slices.Equal(got, want) {
		t.Errorf("the Void answered %v (%v), want it refused naming %v", r.contender, got, want)
	}
	if got := creditNote.read(t, in, note.ID).Status; got != "POSTED" {
		t.Errorf("the Nota Kredit is %s, want it still POSTED", got)
	}
}
