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
	invoice := in.twoServicesInvoice(t)
	mustPosted(t, in, customerPayment, in.withholdingPayment(t, invoice.ID, 9850, 150).ID, 1)
	first, second := in.submittedServiceNote(t, invoice.ID, 1), in.submittedServiceNote(t, invoice.ID, 2)

	r := race(t, in, creditNote.table, in.postNote(first), in.postNote(second))

	if r.action != nil || r.contender != nil {
		t.Fatalf("the first Posting answered %v and the second %v, want both to go through: each cancels a service of its own", r.action, r.contender)
	}
	var corrections []string
	for _, s := range []documentState{first, second} {
		note, err := in.Sales.CreditNotes().Get(ctx, s.ID)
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

// A Nota Kredit that corrects PPh 23 and the Void of the Penerimaan Pelanggan that withheld it run one after the
// other, never with the Void removing the Bukti Potong the Posting is about to reduce. Posted first, the Nota
// Kredit corrects 50 and the Void is then refused; voided first, the Nota Kredit finds nothing withheld and
// corrects nothing. Each race holds the first of the two just before it writes its document.
func TestACreditNotePostedAlongsideTheVoidOfTheWithholdingPaymentRunsBeforeOrAfterIt(t *testing.T) {
	t.Run("the Nota Kredit first", func(t *testing.T) {
		in := newInstance(t)
		invoice := in.twoServicesInvoice(t)
		payment := mustPosted(t, in, customerPayment, in.withholdingPayment(t, invoice.ID, 9850, 150).ID, 1)
		note := in.submittedServiceNote(t, invoice.ID, 1)

		r := race(t, in, creditNote.table, in.postNote(note), in.voidPayment(payment))

		if r.action != nil {
			t.Fatalf("the Posting answered %v, want the Nota Kredit posted", r.action)
		}
		if got, want := rejectedFields(t, r.contender), []string{"withholding_certificates WITHHOLDING_CERTIFICATE_CORRECTED"}; !slices.Equal(got, want) {
			t.Errorf("the Void answered %v (%v), want it refused naming %v", r.contender, got, want)
		}
		in.wantCorrection(t, note.ID, 50)
		in.wantCertificates(t, 100)
	})
	t.Run("the Void first", func(t *testing.T) {
		in := newInstance(t)
		invoice := in.twoServicesInvoice(t)
		payment := mustPosted(t, in, customerPayment, in.withholdingPayment(t, invoice.ID, 9850, 150).ID, 1)
		note := in.submittedServiceNote(t, invoice.ID, 1)

		// Voided on the Nota Kredit's own date: dated before the Void it would be refused (#460).
		void := func() error {
			return voidOn(in, date(time.March, 15))(ref(customerPayment, payment.ID, payment.Version))
		}
		r := race(t, in, customerPayment.table, void, in.postNote(note))

		if r.action != nil || r.contender != nil {
			t.Fatalf("the Void answered %v and the Posting %v, want both to go through", r.action, r.contender)
		}
		in.wantCorrection(t, note.ID, 0)
		in.wantCertificates(t)
	})
}

// A Nota Kredit and a Penerimaan Pelanggan posted together over one invoice leave the PPh 23 withheld, the Koreksi
// PPh 23 and the Bukti Potong agreeing, whichever goes first, and Umur Piutang equal to the Buku Besar. The payment
// settles 5000 of 10000 with 150 withheld and the Nota Kredit cancels one service of 5000. Each race holds the first
// Posting just before it writes its document.
func TestACreditNoteAndAPaymentPostedTogetherKeepThePPh23AndTheReceivableConsistent(t *testing.T) {
	setup := func(t *testing.T) (in instance, invoiceID uuid.UUID, payment, note documentState) {
		in = newInstance(t)
		invoice := in.twoServicesInvoice(t)
		payment = in.withholdingPayment(t, invoice.ID, 4850, 150)
		if err := submit(in)(ref(customerPayment, payment.ID, payment.Version)); err != nil {
			t.Fatalf("submit the payment: %v", err)
		}
		return in, invoice.ID, customerPayment.read(t, in, payment.ID), in.submittedServiceNote(t, invoice.ID, 1)
	}
	t.Run("the payment first", func(t *testing.T) {
		in, invoiceID, payment, note := setup(t)

		r := race(t, in, customerPayment.table, in.postPayment(payment), in.postNote(note))

		if r.action != nil || r.contender != nil {
			t.Fatalf("the payment answered %v and the Nota Kredit %v, want both posted", r.action, r.contender)
		}
		// The Nota Kredit finds 150 withheld and 100 still estimated on the service that stays.
		in.wantCorrection(t, note.ID, 50)
		in.wantCertificates(t, 100)
		in.wantReceivable(t, invoiceID, 50)
	})
	t.Run("the Nota Kredit first", func(t *testing.T) {
		in, invoiceID, payment, note := setup(t)

		r := race(t, in, creditNote.table, in.postNote(note), in.postPayment(payment))

		if r.action != nil || r.contender != nil {
			t.Fatalf("the Nota Kredit answered %v and the payment %v, want both posted", r.action, r.contender)
		}
		// Nothing was withheld yet, so nothing is corrected; the payment settles what the Nota Kredit left.
		in.wantCorrection(t, note.ID, 0)
		in.wantCertificates(t, 150)
		in.wantReceivable(t, invoiceID, 0)
	})
}

// wantReceivable says what is left of the invoice is want, and that Umur Piutang and the Buku Besar both say so.
func (in instance) wantReceivable(t *testing.T, invoiceID uuid.UUID, want int64) {
	t.Helper()
	ctx := context.Background()
	invoice, err := in.Sales.SalesInvoices().Get(ctx, invoiceID)
	if err != nil || invoice.Settlement == nil || !invoice.Settlement.Outstanding.Equal(decimal.NewFromInt(want)) {
		t.Errorf("the invoice's settlement is %+v (%v), want %d left", invoice.Settlement, err, want)
	}
	aging, err := in.Sales.ReceivablesAging(ctx, date(time.March, 31))
	if err != nil {
		t.Fatalf("read receivables aging: %v", err)
	}
	mappings, err := in.Finance.AccountMappings(ctx)
	if err != nil {
		t.Fatalf("read the account mappings: %v", err)
	}
	trial, err := in.Finance.TrialBalance(ctx, finance.ReportRange{From: date(time.March, 1), To: date(time.March, 31)})
	if err != nil {
		t.Fatalf("read the trial balance: %v", err)
	}
	ledger := decimal.Zero
	for _, m := range mappings {
		if m.Code != finance.AccountMappingARTrade || m.Account == nil {
			continue
		}
		for _, row := range trial.Rows {
			if row.Account.ID == m.Account.ID {
				ledger = row.ClosingDebit.Sub(row.ClosingCredit)
			}
		}
	}
	if !aging.Totals.Balance.Equal(decimal.NewFromInt(want)) || !ledger.Equal(decimal.NewFromInt(want)) {
		t.Errorf("Umur Piutang says %s and the Buku Besar %s, want %d", aging.Totals.Balance, ledger, want)
	}
}

// twoServicesInvoice is a POSTED Sales Invoice dated March 10 of two services of 5000 each at 2% PPh 23 and no
// PPN: 10000, of which the Customer is estimated to withhold 200.
func (in instance) twoServicesInvoice(t *testing.T) documentState {
	t.Helper()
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
	created, err := in.Sales.SalesInvoices().Create(ctx, in.By(), draft)
	if err != nil {
		t.Fatalf("create the invoice: %v", err)
	}
	return mustPosted(t, in, salesInvoice, created.ID, int(created.Version))
}

// withholdingPayment is a DRAFT Penerimaan Pelanggan dated March 12 that settles invoiceID with cash received and
// pph23 withheld.
func (in instance) withholdingPayment(t *testing.T, invoiceID uuid.UUID, cash, pph23 int64) documentState {
	t.Helper()
	payment, err := in.Sales.CustomerPayments().Create(context.Background(), in.By(), sales.CustomerPaymentDraft{
		CustomerID: in.Customer.ID, CashAccountID: in.cashAccount(t).ID, DocumentDate: date(time.March, 12), CashReceived: decimal.NewFromInt(cash),
		Allocations: []sales.AllocationInput{{InvoiceKind: sales.InvoiceKindSales, InvoiceID: invoiceID, Cash: decimal.NewFromInt(cash), PPh23Withheld: decimal.NewFromInt(pph23)}},
	})
	if err != nil {
		t.Fatalf("create the payment: %v", err)
	}
	return customerPaymentState(payment)
}

// submittedServiceNote is a SUBMITTED Nota Kredit dated March 15 that cancels the service of line lineNo of invoiceID.
func (in instance) submittedServiceNote(t *testing.T, invoiceID uuid.UUID, lineNo int32) documentState {
	t.Helper()
	ctx := context.Background()
	note := in.creditNoteDraft(invoiceID, date(time.March, 15), decimal.NewFromInt(5000))
	note.Lines[0].InvoiceLineNo = lineNo
	created, err := in.Sales.CreditNotes().Create(ctx, in.By(), note)
	if err != nil {
		t.Fatalf("create credit note: %v", err)
	}
	state := creditNoteState(created)
	if _, err := in.Sales.CreditNotes().Submit(ctx, in.By(), state.ID, state.Version); err != nil {
		t.Fatalf("submit credit note: %v", err)
	}
	return creditNote.read(t, in, state.ID)
}

func (in instance) postNote(s documentState) func() error {
	return func() error {
		_, err := in.Sales.CreditNotes().Post(context.Background(), in.By(), s.ID, s.Version)
		return err
	}
}

func (in instance) wantCorrection(t *testing.T, noteID uuid.UUID, want int64) {
	t.Helper()
	note, err := in.Sales.CreditNotes().Get(context.Background(), noteID)
	if err != nil || note.PPh23Correction == nil || !note.PPh23Correction.Equal(decimal.NewFromInt(want)) {
		t.Errorf("the Nota Kredit corrected %v (%v), want %d", note.PPh23Correction, err, want)
	}
}

// wantCertificates says the Instance holds exactly the Bukti Potong of these amounts.
func (in instance) wantCertificates(t *testing.T, amounts ...int64) {
	t.Helper()
	page, err := in.Finance.WithholdingCertificates(context.Background(), finance.WithholdingCertificateFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list the certificates: %v", err)
	}
	got, want := []string{}, []string{}
	for _, c := range page.Items {
		got = append(got, c.Amount.String())
	}
	for _, a := range amounts {
		want = append(want, decimal.NewFromInt(a).String())
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("certificates of %v, want %v", got, want)
	}
}

// Two Nota Kredit over two invoices that deducted one Uang Muka Pelanggan do not share an invoice lock: each reads what
// its Bukti Potong still hold with them locked, and the second must find what the first took. The Customer withheld 15
// of the 20 estimated on the deposit of 1000, of which each invoice took 500 and so 10.
func TestTwoCreditNotesOfInvoicesSharingACustomerDepositPostedTogetherTakeItsBuktiPotongOnlyOnce(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	services, err := in.Finance.CreateTaxCode(ctx, in.By(), finance.NewTaxCode{
		Code: "JASA23", Name: "Jasa tanpa PPN, PPh 23 2%", DPPNumerator: 1, DPPDenominator: 1, PPNRate: decimal.Zero, PPh23Rate: decimal.New(2, -2),
	})
	if err != nil {
		t.Fatalf("create the tax code: %v", err)
	}
	depositDraft := in.depositDraft(date(time.March, 10), decimal.NewFromInt(1000))
	depositDraft.Lines[0].TaxCodeID = &services.ID
	deposit, err := in.Sales.CustomerDeposits().Create(ctx, in.By(), depositDraft)
	if err != nil {
		t.Fatalf("create the deposit: %v", err)
	}
	posted := mustPosted(t, in, customerDeposit, deposit.ID, int(deposit.Version))
	receipt := in.paymentDraft(in.cashAccount(t).ID, date(time.March, 10), posted.ID, decimal.NewFromInt(985))
	receipt.Allocations[0].InvoiceKind, receipt.Allocations[0].PPh23Withheld = sales.InvoiceKindDeposit, decimal.NewFromInt(15)
	payment, err := in.Sales.CustomerPayments().Create(ctx, in.By(), receipt)
	if err != nil {
		t.Fatalf("create the deposit's receipt: %v", err)
	}
	mustPosted(t, in, customerPayment, payment.ID, int(payment.Version))

	var notes []documentState
	for range 2 {
		draft := in.invoiceDraft(date(time.March, 12), decimal.NewFromInt(5))
		draft.Lines[0].TaxCodeID = &services.ID
		draft.Deposits = []sales.CustomerDepositInput{{CustomerDepositID: posted.ID, Amount: decimal.NewFromInt(500)}}
		invoice, err := in.Sales.SalesInvoices().Create(ctx, in.By(), draft)
		if err != nil {
			t.Fatalf("create the invoice: %v", err)
		}
		mustPosted(t, in, salesInvoice, invoice.ID, int(invoice.Version))
		note, err := in.Sales.CreditNotes().Create(ctx, in.By(), in.creditNoteDraft(invoice.ID, date(time.March, 15), decimal.NewFromInt(5000)))
		if err != nil {
			t.Fatalf("create credit note: %v", err)
		}
		state := creditNoteState(note)
		if _, err := in.Sales.CreditNotes().Submit(ctx, in.By(), state.ID, state.Version); err != nil {
			t.Fatalf("submit credit note: %v", err)
		}
		notes = append(notes, creditNote.read(t, in, state.ID))
	}

	r := race(t, in, creditNote.table, in.postNote(notes[0]), in.postNote(notes[1]))

	if r.action != nil || r.contender != nil {
		t.Fatalf("the first Posting answered %v and the second %v, want both to go through", r.action, r.contender)
	}
	in.wantCorrection(t, notes[0].ID, 10)
	in.wantCorrection(t, notes[1].ID, 5)
	in.wantCertificates(t, 0)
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

// Voiding a Nota Kredit while another of the same invoice posts never ends with the newer one's Koreksi PPh 23 too
// large without the voided one: the Void reads what stays with the invoice locked. The Customer withheld 150 of the
// 200 its two services are estimated at, the first Nota Kredit corrected 50, and the second is being posted: after it,
// its 100 leaves 50 for the first service, so the Void is refused; before it, the second corrects only 50.
func TestTheVoidOfACreditNoteAlongsideThePostingOfAnotherLeavesNoCorrectionTooLarge(t *testing.T) {
	setup := func(t *testing.T) (in instance, first, second documentState) {
		in = newInstance(t)
		invoice := in.twoServicesInvoice(t)
		mustPosted(t, in, customerPayment, in.withholdingPayment(t, invoice.ID, 9850, 150).ID, 1)
		draft := in.submittedServiceNote(t, invoice.ID, 1)
		if err := post(in)(ref(creditNote, draft.ID, draft.Version)); err != nil {
			t.Fatalf("post the first Nota Kredit: %v", err)
		}
		return in, creditNote.read(t, in, draft.ID), in.submittedServiceNote(t, invoice.ID, 2)
	}
	t.Run("the Posting first", func(t *testing.T) {
		in, first, second := setup(t)

		r := race(t, in, creditNote.table, in.postNote(second), in.voidNote(first))

		if r.action != nil {
			t.Fatalf("the Posting answered %v, want the second Nota Kredit posted", r.action)
		}
		if got, want := rejectedFields(t, r.contender), []string{"withholding_certificates WITHHOLDING_CERTIFICATE_CORRECTED"}; !slices.Equal(got, want) {
			t.Errorf("the Void answered %v (%v), want it refused naming %v", r.contender, got, want)
		}
		in.wantCorrection(t, second.ID, 100)
		in.wantCertificates(t, 0)
	})
	t.Run("the Void first", func(t *testing.T) {
		in, first, second := setup(t)

		r := race(t, in, creditNote.table, in.voidNote(first), in.postNote(second))

		if r.action != nil || r.contender != nil {
			t.Fatalf("the Void answered %v and the Posting %v, want both to go through", r.action, r.contender)
		}
		in.wantCorrection(t, second.ID, 50)
		in.wantCertificates(t, 100)
	})
}

// The Void of a Nota Kredit and the Posting of a Penerimaan Pelanggan that draws its credit on the same invoice lock
// the two in one order, the Nota Kredit before the invoice, so neither waits on the other in a circle. The invoice,
// paid in full and then cancelled by half, is open again since that payment was voided.
func TestTheVoidOfACreditNoteAlongsideAPaymentDrawingItsCreditDoesNotDeadlock(t *testing.T) {
	setup := func(t *testing.T) (in instance, invoiceID uuid.UUID, note, drawing documentState) {
		t.Helper()
		in = newInstance(t)
		ctx := context.Background()
		invoice := in.twoServicesInvoice(t)
		paid := mustPosted(t, in, customerPayment, in.withholdingPayment(t, invoice.ID, 10000, 0).ID, 1)
		note = in.submittedServiceNote(t, invoice.ID, 1)
		if err := post(in)(ref(creditNote, note.ID, note.Version)); err != nil {
			t.Fatalf("post the Nota Kredit: %v", err)
		}
		note = creditNote.read(t, in, note.ID)
		if err := voidOn(in, date(time.March, 16))(ref(customerPayment, paid.ID, paid.Version)); err != nil {
			t.Fatalf("void the payment: %v", err)
		}
		created, err := in.Sales.CustomerPayments().Create(ctx, in.By(), sales.CustomerPaymentDraft{
			CustomerID: in.Customer.ID, CashAccountID: in.cashAccount(t).ID, DocumentDate: date(time.March, 18),
			Allocations: []sales.AllocationInput{{InvoiceKind: sales.InvoiceKindSales, InvoiceID: invoice.ID, CreditUsed: decimal.NewFromInt(5000)}},
		})
		if err != nil {
			t.Fatalf("create the payment drawing the credit: %v", err)
		}
		drawing = customerPaymentState(created)
		if err := submit(in)(ref(customerPayment, drawing.ID, drawing.Version)); err != nil {
			t.Fatalf("submit the payment: %v", err)
		}
		return in, invoice.ID, note, customerPayment.read(t, in, drawing.ID)
	}
	// A connection of its own holds the invoice until both wait, the payment first.
	t.Run("the payment first", func(t *testing.T) {
		in, invoiceID, note, drawing := setup(t)
		racers, release := holdRow(t, in, "SELECT id FROM sls_sales_invoices WHERE id = $1 FOR UPDATE", invoiceID)

		posted, voided := make(chan error, 1), make(chan error, 1)
		racers.Go(func() { posted <- in.postPayment(drawing)() })
		if done, err := untilWaiting(t, in, 1, posted); done {
			t.Fatalf("the payment answered %v before the invoice was let go", err)
		}
		racers.Go(func() { voided <- in.voidNote(note)() })
		if done, err := untilWaiting(t, in, 2, voided); done {
			t.Fatalf("the Void answered %v before the invoice was let go", err)
		}
		release()

		if err := <-posted; err != nil {
			t.Errorf("the payment answered %v, want it posted", err)
		}
		if got, want := rejectedFields(t, <-voided), []string{"customer_credit CUSTOMER_CREDIT_USED"}; !slices.Equal(got, want) {
			t.Errorf("the Void was refused with %v, want %v", got, want)
		}
	})
	t.Run("the Void first", func(t *testing.T) {
		in, _, note, drawing := setup(t)

		r := race(t, in, creditNote.table, in.voidNote(note), in.postPayment(drawing))

		if r.action != nil {
			t.Fatalf("the Void answered %v, want the Nota Kredit voided", r.action)
		}
		if got, want := rejectedFields(t, r.contender), []string{"allocations.0.credit_used CUSTOMER_CREDIT_INSUFFICIENT"}; !slices.Equal(got, want) {
			t.Errorf("the payment answered %v (%v), want it refused naming %v", r.contender, got, want)
		}
	})
}

func (in instance) voidNote(s documentState) func() error {
	return func() error { return voidOn(in, date(time.March, 20))(ref(creditNote, s.ID, s.Version)) }
}
