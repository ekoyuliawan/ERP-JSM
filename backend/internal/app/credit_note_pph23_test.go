package app_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// Two Nota Kredit posted together over an invoice whose Customer withheld less PPh 23 than both would correct
// correct no more than it withheld in all: each reads what is left to correct with the invoice locked, and the
// second must find what the first corrected. The invoice has two services of 5000 at 2% PPh 23, the Customer
// withheld 150 of the 200 it estimates, and each Nota Kredit cancels one service: the one posted first corrects 50 (the
// 100 the other service is still estimated at stays) and the one posted second the 100 left. The race
// holds the first Posting just before it writes its document and starts the second alongside it.
func TestTwoCreditNotesPostedTogetherCorrectNoMorePPh23ThanTheCustomerWithheld(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	services, err := in.Finance.CreateTaxCode(ctx, in.By(), finance.NewTaxCode{
		Code: "JASA23", Name: "Jasa tanpa PPN, PPh 23 2%", DPPNumerator: 1, DPPDenominator: 1, PPNRate: decimal.Zero, PPh23Rate: decimal.New(2, -2),
	})
	if err != nil {
		t.Fatalf("create the tax code: %v", err)
	}
	draft := in.invoiceDraft(date(time.March, 10), decimal.NewFromInt(5))
	draft.Lines[0].TaxCodeID = &services.ID
	draft.Lines = append(draft.Lines, draft.Lines[0])
	created, err := in.Sales.CreateSalesInvoice(ctx, in.By(), draft)
	if err != nil {
		t.Fatalf("create the invoice: %v", err)
	}
	invoice := mustPosted(t, in, salesInvoice, created.ID, int(created.Version))

	payment, err := in.Sales.CreateCustomerPayment(ctx, in.By(), sales.CustomerPaymentDraft{
		CustomerID: in.Customer.ID, CashAccountID: in.cashAccount(t).ID, DocumentDate: date(time.March, 12), CashReceived: decimal.NewFromInt(9850),
		Allocations: []sales.AllocationInput{{InvoiceKind: sales.InvoiceKindSales, InvoiceID: invoice.ID, Cash: decimal.NewFromInt(9850), PPh23Withheld: decimal.NewFromInt(150)}},
	})
	if err != nil {
		t.Fatalf("create the payment: %v", err)
	}
	mustPosted(t, in, customerPayment, payment.ID, int(payment.Version))

	submitted := func(invoiceLineNo int32) documentState {
		note := in.creditNoteDraft(invoice.ID, date(time.March, 15), decimal.NewFromInt(5000))
		note.Lines[0].InvoiceLineNo = invoiceLineNo
		created, err := in.Sales.CreateCreditNote(ctx, in.By(), note)
		if err != nil {
			t.Fatalf("create credit note: %v", err)
		}
		state := creditNoteState(created)
		if _, err := in.Sales.SubmitCreditNote(ctx, in.By(), state.ID, state.Version); err != nil {
			t.Fatalf("submit credit note: %v", err)
		}
		return creditNote.read(t, in, state.ID)
	}
	postNote := func(s documentState) func() error {
		return func() error {
			_, err := in.Sales.PostCreditNote(ctx, in.By(), s.ID, s.Version)
			return err
		}
	}
	first, second := submitted(1), submitted(2)

	r := race(t, in, creditNote.table, postNote(first), postNote(second))

	if r.action != nil || r.contender != nil {
		t.Fatalf("the first Posting answered %v and the second %v, want both to go through: each cancels a service of its own", r.action, r.contender)
	}
	var corrections []string
	for _, s := range []documentState{first, second} {
		note, err := in.Sales.CreditNote(ctx, s.ID)
		if err != nil || note.PPh23Correction == nil {
			t.Fatalf("read credit note %s: %v %+v", s.ID, err, note.PPh23Correction)
		}
		corrections = append(corrections, note.PPh23Correction.String())
	}
	slices.Sort(corrections)
	if want := []string{"100", "50"}; !slices.Equal(corrections, want) {
		t.Errorf("corrections = %v, want %v: 150 withheld, the one posted first corrects 50 and the second the 100 left (whichever posts first, 50 + 100 = 150)", corrections, want)
	}
	page, err := in.Finance.WithholdingCertificates(ctx, finance.WithholdingCertificateFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil || len(page.Items) != 1 || !page.Items[0].Amount.IsZero() {
		t.Errorf("certificates = %+v (%v), want the one of 150 corrected down to 0", page.Items, err)
	}
}

// mustPosted submits and posts the draft id of doc, at version, and answers it as it is then.
func mustPosted(t *testing.T, in instance, doc sourceDocument, id uuid.UUID, version int) documentState {
	t.Helper()
	state := documentState{ID: id, Version: version}
	for _, step := range []func(finance.DocumentRef) error{submit(in), post(in)} {
		if err := step(ref(doc, state.ID, state.Version)); err != nil {
			t.Fatalf("move %s to POSTED: %v", doc.name, err)
		}
		state = doc.read(t, in, id)
	}
	return state
}
