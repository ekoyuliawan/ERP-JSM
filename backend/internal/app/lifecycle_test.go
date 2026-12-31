package app_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// instance is the shared World, assembled by app.New as the server runs it.
type instance struct {
	apptest.World
}

func newInstance(t *testing.T) instance {
	t.Helper()
	return instance{apptest.New(t)}
}

// changeCustomerActive changes whether the Customer may still be invoiced, and answers it changed.
func (in instance) changeCustomerActive(c sales.Customer, active bool) (sales.Customer, error) {
	return in.Sales.UpdateCustomer(context.Background(), in.By(), c.ID, sales.CustomerChange{
		CustomerFields: sales.CustomerFields{
			Name: c.Name, NPWP: textOf(c.NPWP), NITKU: textOf(c.NITKU), BillingAddress: c.BillingAddress, PaymentTermID: c.PaymentTerm.ID,
		},
		IsActive: active, Version: int(c.Version),
	})
}

// setCustomerActive is changeCustomerActive, failing t when it cannot.
func (in instance) setCustomerActive(t *testing.T, c sales.Customer, active bool) sales.Customer {
	t.Helper()
	changed, err := in.changeCustomerActive(c, active)
	if err != nil {
		t.Fatalf("set customer %s active %t: %v", c.Code, active, err)
	}
	return changed
}

func textOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func date(month time.Month, day int) time.Time {
	return time.Date(2026, month, day, 0, 0, 0, 0, time.UTC)
}

// documentState is what the lifecycle changes on a Source Document, as its owner reads it.
type documentState struct {
	ID      uuid.UUID
	Status  string
	Version int
	Number  string
	// JournalEntryID and ReversalID are uuid.Nil until the document posts or voids.
	JournalEntryID uuid.UUID
	ReversalID     uuid.UUID
}

// sourceDocument is how the lifecycle suite drives one registered Source Document through its
// owner's public interface.
type sourceDocument struct {
	name string
	kind finance.JournalSourceType
	// numberPrefix opens every official number of the document, as in "JV" for JV/2026/03/0001.
	numberPrefix string
	// yearly says the document is numbered from 1 again each year, not each month, as in
	// SAP/2026/0001.
	yearly   bool
	notFound error
	// table holds the document's rows. An action writes it only once its checks are done, except
	// the Sales Invoice's submit, which freezes the Customer on it after its own check and before
	// the Posting Engine's.
	table string
	// newDraft saves a DRAFT that passes every check, dated date.
	newDraft func(t *testing.T, in instance, date time.Time) documentState
	// dateField names the document's date in a rejection.
	dateField string
	// find is the document id as its owner reads it.
	find func(in instance, id uuid.UUID) (documentState, error)
	// trail is the Document Trail of id as its owner reads it.
	trail func(in instance, id uuid.UUID) (finance.DocumentTrail, error)
	// edit saves the document again through its owner's Ubah Draf, at version.
	edit func(in instance, id uuid.UUID, version int) error
	// editInvalid saves, at version, what no draft of the document may hold.
	editInvalid func(in instance, id uuid.UUID, version int) error
	// breakChecks changes master data the document names so that its checks fail, and answers
	// the violations its rejection names for that, as "field CODE", and how to undo the change.
	breakChecks func(t *testing.T, in instance) (fields []string, repair func(t *testing.T))
	// retire deactivates every master record the document names: its Accounts, Cost Center,
	// and the owner's own (a Customer, an Item).
	retire func(t *testing.T, in instance)
}

// number is the document's nth official number of month in 2026.
func (doc sourceDocument) number(month time.Month, n int) string {
	if doc.yearly {
		return fmt.Sprintf("%s/2026/%04d", doc.numberPrefix, n)
	}
	return fmt.Sprintf("%s/2026/%02d/%04d", doc.numberPrefix, int(month), n)
}

// read is the document id as its owner reads it.
func (doc sourceDocument) read(t *testing.T, in instance, id uuid.UUID) documentState {
	t.Helper()
	state, err := doc.find(in, id)
	if err != nil {
		t.Fatalf("read %s: %v", doc.name, err)
	}
	return state
}

var sourceDocuments = []sourceDocument{manualJournal, salesInvoice, openingReceivable, cashDisbursement, cashReceipt, cashTransfer, customerPayment, creditNote, customerRefund, apBill, vendorPayment, openingPayable, vendorDeposit, customerDeposit}

var salesInvoice = sourceDocument{
	name:         "Faktur Penjualan",
	kind:         sales.JournalSourceSalesInvoice,
	numberPrefix: "INV",
	notFound:     sales.ErrSalesInvoiceNotFound,
	table:        "sls_sales_invoices",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		draft := in.invoiceDraft(date, decimal.NewFromInt(1))
		draft.Lines[0].CostCenterID = &in.CostCenter.ID
		invoice, err := in.Sales.SalesInvoices().Create(context.Background(), in.By(), draft)
		if err != nil {
			t.Fatalf("create sales invoice: %v", err)
		}
		return salesInvoiceState(invoice)
	},
	dateField: "invoice_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		invoice, err := in.Sales.SalesInvoices().Get(context.Background(), id)
		return salesInvoiceState(invoice), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		invoice, err := in.Sales.SalesInvoices().Get(context.Background(), id)
		return invoice.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.SalesInvoices().Update(context.Background(), in.By(), id, in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(2)), version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.SalesInvoices().Update(context.Background(), in.By(), id, in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(-1)), version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		customer := in.setCustomerActive(t, in.Customer, false)
		revenue := in.setActive(t, in.Revenue, false)
		// The invoice's own violation comes before the Posting Engine's.
		return []string{"customer_id ", "lines.0.revenue_account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) {
			in.setCustomerActive(t, customer, true)
			in.setActive(t, revenue, true)
		}
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setCustomerActive(t, in.Customer, false)
		in.setItemActive(t, in.Item, false)
		in.setActive(t, in.Revenue, false)
		in.retireCostCenter(t)
	},
}

var customerDeposit = sourceDocument{
	name:         "Uang Muka Pelanggan",
	kind:         sales.JournalSourceCustomerDeposit,
	numberPrefix: "UMP",
	notFound:     sales.ErrCustomerDepositNotFound,
	table:        "sls_sales_invoices",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		deposit, err := in.Sales.CustomerDeposits().Create(context.Background(), in.By(), in.depositDraft(date, decimal.NewFromInt(1000)))
		if err != nil {
			t.Fatalf("create customer deposit: %v", err)
		}
		return salesInvoiceState(deposit)
	},
	dateField: "invoice_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		deposit, err := in.Sales.CustomerDeposits().Get(context.Background(), id)
		return salesInvoiceState(deposit), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		deposit, err := in.Sales.CustomerDeposits().Get(context.Background(), id)
		return deposit.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.CustomerDeposits().Update(context.Background(), in.By(), id, in.depositDraft(date(time.March, 15), decimal.NewFromInt(2000)), version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.CustomerDeposits().Update(context.Background(), in.By(), id, in.depositDraft(date(time.March, 15), decimal.NewFromInt(-1)), version)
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
	},
}

// depositDraft is a Uang Muka Pelanggan of amount dated date, without PPN: one line with no Item.
func (in instance) depositDraft(date time.Time, amount decimal.Decimal) sales.SalesInvoiceDraft {
	return sales.SalesInvoiceDraft{
		CustomerID: in.Customer.ID, InvoiceDate: date, DueDate: date.AddDate(0, 0, 30),
		Lines: []sales.SalesInvoiceLineInput{{Description: "Uang muka jasa", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: decimal.NewNullDecimal(amount)}},
	}
}

// invoiceDraft is a Sales Invoice dated date for quantity hours of the Item at 1.000, without PPN.
func (in instance) invoiceDraft(date time.Time, quantity decimal.Decimal) sales.SalesInvoiceDraft {
	return sales.SalesInvoiceDraft{
		CustomerID: in.Customer.ID, InvoiceDate: date, DueDate: date.AddDate(0, 0, 30),
		Lines: []sales.SalesInvoiceLineInput{{ItemID: in.Item.ID, Description: "Konsultasi", Quantity: decimal.NewNullDecimal(quantity), UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(1000))}},
	}
}

func salesInvoiceState(invoice sales.SalesInvoice) documentState {
	return stateOf(invoice.ID, invoice.Status, invoice.Version, invoice.Number, invoice.Trail)
}

// stateOf is what the lifecycle changed on a document with trail.
func stateOf(id uuid.UUID, status finance.DocumentStatus, version int32, number *string, trail finance.DocumentTrail) documentState {
	s := documentState{ID: id, Status: string(status), Version: int(version)}
	if number != nil {
		s.Number = *number
	}
	if trail.JournalEntry != nil {
		s.JournalEntryID = trail.JournalEntry.ID
	}
	if trail.ReversalJournalEntry != nil {
		s.ReversalID = trail.ReversalJournalEntry.ID
	}
	return s
}

var manualJournal = sourceDocument{
	name:         "Jurnal Umum",
	kind:         finance.JournalSourceManualJournal,
	numberPrefix: "JV",
	notFound:     finance.ErrManualJournalNotFound,
	table:        "fin_manual_journals",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		j, err := in.Finance.ManualJournals().Create(context.Background(), in.By(), finance.ManualJournalDraft{
			JournalDate: date, Description: "Gaji",
			Lines: []finance.ManualJournalDraftLine{
				{AccountID: in.Salaries.ID, Side: finance.JournalSideDebit, Amount: decimal.NewNullDecimal(decimal.NewFromInt(1000)), CostCenterID: &in.CostCenter.ID, Memo: "Gaji Maret"},
				{AccountID: in.Cash.ID, Side: finance.JournalSideCredit, Amount: decimal.NewNullDecimal(decimal.NewFromInt(1000))},
			},
		})
		if err != nil {
			t.Fatalf("create manual journal: %v", err)
		}
		return manualJournalState(j)
	},
	dateField: "journal_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		j, err := in.Finance.ManualJournals().Get(context.Background(), id)
		return manualJournalState(j), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		j, err := in.Finance.ManualJournals().Get(context.Background(), id)
		return j.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Finance.ManualJournals().Update(context.Background(), in.By(), id, finance.ManualJournalDraft{
			JournalDate: date(time.March, 15), Description: "Gaji diubah",
			Lines: []finance.ManualJournalDraftLine{
				{AccountID: in.Salaries.ID, Side: finance.JournalSideDebit, Amount: decimal.NewNullDecimal(decimal.NewFromInt(2000))},
				{AccountID: in.Cash.ID, Side: finance.JournalSideCredit, Amount: decimal.NewNullDecimal(decimal.NewFromInt(2000))},
			},
		}, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Finance.ManualJournals().Update(context.Background(), in.By(), id, finance.ManualJournalDraft{
			JournalDate: date(time.March, 15),
			Lines:       []finance.ManualJournalDraftLine{{Side: finance.JournalSideDebit, Amount: decimal.NewNullDecimal(decimal.NewFromInt(-1))}},
		}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		inactive := in.setActive(t, in.Salaries, false)
		return []string{"lines.0.account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) { in.setActive(t, inactive, true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setActive(t, in.Salaries, false)
		in.setActive(t, in.Cash, false)
		in.retireCostCenter(t)
	},
}

// setItemActive changes whether the Item may still be sold.
func (in instance) setItemActive(t *testing.T, i sales.Item, active bool) {
	t.Helper()
	if err := in.changeItemActive(i, active); err != nil {
		t.Fatalf("set item %s active %t: %v", i.Code, active, err)
	}
}

// changeItemActive is setItemActive answering what stopped it.
func (in instance) changeItemActive(i sales.Item, active bool) error {
	settings := sales.ItemSalesSettingsInput{}
	if i.RevenueAccount != nil {
		settings.RevenueAccountID = i.RevenueAccount.ID
	}
	if i.DefaultTaxCode != nil {
		settings.DefaultTaxCodeID = &i.DefaultTaxCode.ID
	}
	_, err := in.Sales.UpdateItem(context.Background(), in.By(), i.ID, sales.ItemChange{
		Name: i.Name, Unit: i.Unit, IsActive: active, Version: int(i.Version), ItemSalesSettingsInput: settings,
	})
	return err
}

// retireCostCenter deactivates BPO.
func (in instance) retireCostCenter(t *testing.T) {
	t.Helper()
	if err := in.deactivateCostCenter(); err != nil {
		t.Fatalf("deactivate cost center %s: %v", in.CostCenter.Code, err)
	}
}

// deactivateCostCenter is retireCostCenter answering what stopped it.
func (in instance) deactivateCostCenter() error {
	cc := in.CostCenter
	_, err := in.Core.UpdateCostCenter(context.Background(), in.By(), cc.ID, core.CostCenterChange{Name: cc.Name, IsActive: false, Version: int(cc.Version)})
	return err
}

func manualJournalState(j finance.ManualJournal) documentState {
	return stateOf(j.ID, j.Status, j.Version, j.Number, j.Trail)
}

// forEachDocument runs test once for every registered Source Document, on a fresh Instance.
func forEachDocument(t *testing.T, test func(t *testing.T, in instance, doc sourceDocument)) {
	t.Helper()
	for _, doc := range sourceDocuments {
		t.Run(doc.name, func(t *testing.T) {
			t.Parallel()
			test(t, newInstance(t), doc)
		})
	}
}

func ref(doc sourceDocument, id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: doc.kind, ID: id, Version: version}
}

func TestADocumentIsSubmittedPostedUnderItsNumberAndVoidedByAReversingEntry(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		ctx := context.Background()
		draft := doc.newDraft(t, in, date(time.March, 15))
		id := draft.ID

		if err := in.Finance.SubmitDocument(ctx, in.By(), ref(doc, id, draft.Version)); err != nil {
			t.Fatalf("submit: %v", err)
		}
		submitted := doc.read(t, in, id)
		if submitted.Status != "SUBMITTED" || submitted.Number != "" {
			t.Fatalf("after submit: %+v, want SUBMITTED without a number", submitted)
		}

		if err := in.Finance.PostDocument(ctx, in.By(), ref(doc, id, submitted.Version)); err != nil {
			t.Fatalf("post: %v", err)
		}
		posted := doc.read(t, in, id)
		if posted.Status != "POSTED" || posted.Number != doc.number(time.March, 1) || posted.JournalEntryID == uuid.Nil {
			t.Fatalf("after post: %+v, want POSTED as %s with a Journal Entry", posted, doc.number(time.March, 1))
		}
		entry, err := in.Finance.JournalEntry(ctx, posted.JournalEntryID)
		if err != nil {
			t.Fatalf("read journal entry: %v", err)
		}
		if entry.Kind != finance.JournalEntryOriginal || entry.SourceType != doc.kind || entry.SourceID != id || entry.SourceNumber != doc.number(time.March, 1) {
			t.Errorf("journal entry %+v, want the ORIGINAL of %s %s", entry, doc.kind, doc.number(time.March, 1))
		}

		voidDate := date(time.April, 2)
		err = in.Finance.VoidDocument(ctx, in.By(), ref(doc, id, posted.Version), finance.DocumentVoid{Date: voidDate, Reason: "  Salah input  "})
		if err != nil {
			t.Fatalf("void: %v", err)
		}
		voided := doc.read(t, in, id)
		if voided.Status != "VOIDED" || voided.ReversalID == uuid.Nil {
			t.Fatalf("after void: %+v, want VOIDED with a Jurnal Pembalik", voided)
		}
		reversal, err := in.Finance.JournalEntry(ctx, voided.ReversalID)
		if err != nil {
			t.Fatalf("read reversal: %v", err)
		}
		if reversal.Kind != finance.JournalEntryReversal || !reversal.EntryDate.Equal(voidDate) || reversal.Description != "Salah input" ||
			reversal.ReversesJournalEntryID == nil || *reversal.ReversesJournalEntryID != entry.ID {
			t.Errorf("reversal %+v, want a REVERSAL of %s on %s for Salah input", reversal, entry.ID, voidDate.Format(time.DateOnly))
		}
		kept, err := in.Finance.JournalEntry(ctx, voided.JournalEntryID)
		if err != nil {
			t.Fatalf("read the original after void: %v", err)
		}
		if kept.ID != entry.ID || kept.Kind != finance.JournalEntryOriginal || !slices.Equal(entryLines(kept), entryLines(entry)) {
			t.Errorf("after void the document names %s %s %q, want the original %s unchanged: %q", kept.ID, kept.Kind, entryLines(kept), entry.ID, entryLines(entry))
		}
		if got, want := entryLines(reversal), entryLines(mirrored(entry)); !slices.Equal(got, want) {
			t.Errorf("reversal lines = %q, want every original line with its side swapped: %q", got, want)
		}
	})
}

// entryLines renders entry's lines as "1201 DEBIT IDR@1 1000=1000 BPO memo", in order.
func entryLines(entry finance.JournalEntry) []string {
	lines := make([]string, 0, len(entry.Lines))
	for _, l := range entry.Lines {
		cc := "-"
		if l.CostCenter != nil {
			cc = l.CostCenter.Code
		}
		lines = append(lines, fmt.Sprintf("%s %s %s@%s %s=%s %s %s", l.Account.Code, l.Side, l.CurrencyCode, l.ExchangeRate, l.AmountTx, l.AmountBase, cc, l.Memo))
	}
	return lines
}

// mirrored is entry with the side of every line swapped, as its Jurnal Pembalik holds them.
func mirrored(entry finance.JournalEntry) finance.JournalEntry {
	entry.Lines = slices.Clone(entry.Lines)
	for i, l := range entry.Lines {
		entry.Lines[i].Side = finance.JournalSideDebit
		if l.Side == finance.JournalSideDebit {
			entry.Lines[i].Side = finance.JournalSideCredit
		}
	}
	return entry
}

func TestPostingNumbersADocumentPerMonthOfItsDateWithoutGapsWhateverTheOrderOfPosting(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		if doc.yearly {
			t.Skip("numbered per year: TestPostingNumbersAYearlyDocumentPerYearWithoutGapsWhateverItsMonth")
		}
		april := inStatusOn(t, in, doc, "POSTED", date(time.April, 1))
		march := inStatusOn(t, in, doc, "POSTED", date(time.March, 31))
		if april.Number != doc.number(time.April, 1) || march.Number != doc.number(time.March, 1) {
			t.Errorf("posted April then March as %s, %s; want %s, %s", april.Number, march.Number, doc.number(time.April, 1), doc.number(time.March, 1))
		}

		const burst = 12
		submitted := make([]documentState, burst)
		for i := range submitted {
			submitted[i] = inStatusOn(t, in, doc, "SUBMITTED", date(time.May, 15))
		}
		var wg sync.WaitGroup
		for _, s := range submitted {
			wg.Go(func() {
				if err := post(in)(ref(doc, s.ID, s.Version)); err != nil {
					t.Errorf("post at once: %v", err)
				}
			})
		}
		wg.Wait()
		numbers := make([]string, 0, burst)
		want := make([]string, 0, burst)
		for i, s := range submitted {
			numbers = append(numbers, doc.read(t, in, s.ID).Number)
			want = append(want, doc.number(time.May, i+1))
		}
		slices.Sort(numbers)
		if !slices.Equal(numbers, want) {
			t.Errorf("%d posted at once are numbered %v, want %v", burst, numbers, want)
		}
	})
}

func TestAVoidNeedsAReasonAndADateOnOrAfterTheDocumentInAFiscalPeriod(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		posted := inStatus(t, in, doc, "POSTED")
		void := func(d time.Time, reason string) error {
			return in.Finance.VoidDocument(context.Background(), in.By(), ref(doc, posted.ID, posted.Version), finance.DocumentVoid{Date: d, Reason: reason})
		}

		for name, tc := range map[string]struct {
			err  error
			want string
		}{
			"no reason":           {void(date(time.April, 2), "   "), "reason"},
			"before the document": {void(date(time.March, 14), "Salah input"), "void_date"},
		} {
			invalid, ok := errors.AsType[*core.ValidationError](tc.err)
			if !ok || len(invalid.Fields) != 1 || invalid.Fields[0].Field != tc.want {
				t.Errorf("void with %s: %v, want a validation error on %s alone", name, tc.err, tc.want)
			}
		}
		if got := rejectedFields(t, void(time.Date(2027, time.January, 4, 0, 0, 0, 0, time.UTC), "Salah input")); !slices.Equal(got, []string{"void_date FISCAL_PERIOD_CLOSED"}) {
			t.Errorf("void in no Fiscal Period names %v, want [void_date FISCAL_PERIOD_CLOSED]", got)
		}
		if after := doc.read(t, in, posted.ID); after != posted {
			t.Errorf("void refused, yet the document became %+v", after)
		}
	})
}

func TestAVoidReversesInALaterPeriodADocumentWhoseMasterRecordsAreAllInactive(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		ctx := context.Background()
		posted := inStatus(t, in, doc, "POSTED")
		in.CloseThrough(t, time.March)
		doc.retire(t, in)

		if err := voidOn(in, date(time.April, 1))(ref(doc, posted.ID, posted.Version)); err != nil {
			t.Fatalf("void in April, its own March closed and what it names inactive: %v", err)
		}
		voided := doc.read(t, in, posted.ID)
		entry, err := in.Finance.JournalEntry(ctx, posted.JournalEntryID)
		if err != nil {
			t.Fatalf("read journal entry: %v", err)
		}
		reversal, err := in.Finance.JournalEntry(ctx, voided.ReversalID)
		if err != nil {
			t.Fatalf("read reversal: %v", err)
		}
		if voided.Status != "VOIDED" || !reversal.EntryDate.Equal(date(time.April, 1)) {
			t.Errorf("voided %+v reversal dated %s, want VOIDED with a reversal on 2026-04-01", voided, reversal.EntryDate.Format(time.DateOnly))
		}
		if got, want := entryLines(reversal), entryLines(mirrored(entry)); !slices.Equal(got, want) {
			t.Errorf("reversal lines = %q, want every original line reversed, inactive or not: %q", got, want)
		}
	})
}

func (in instance) setActive(t *testing.T, a finance.Account, active bool) finance.Account {
	t.Helper()
	changed, err := in.Finance.UpdateAccount(context.Background(), in.By(), a.ID, finance.AccountChange{
		Code: a.Code, Name: a.Name, Type: a.Type, ParentID: a.ParentID, IsPostable: a.IsPostable, IsActive: active,
		IsCostCenterRequired: a.IsCostCenterRequired, IsProjectRequired: a.IsProjectRequired, ReportLine: a.ReportLine,
		Version: int(a.Version),
	})
	if err != nil {
		t.Fatalf("set account %s active %t: %v", a.Code, active, err)
	}
	return changed
}

// inStatus is a new document dated 15 March 2026 moved to status through the lifecycle.
func inStatus(t *testing.T, in instance, doc sourceDocument, status string) documentState {
	t.Helper()
	return inStatusOn(t, in, doc, status, date(time.March, 15))
}

// inStatusOn is a new document dated d moved to status through the lifecycle, voided on d.
func inStatusOn(t *testing.T, in instance, doc sourceDocument, status string, d time.Time) documentState {
	t.Helper()
	state := doc.newDraft(t, in, d)
	steps := map[string][]func(finance.DocumentRef) error{
		"DRAFT":     nil,
		"SUBMITTED": {submit(in)},
		"POSTED":    {submit(in), post(in)},
		"VOIDED":    {submit(in), post(in), voidOn(in, d)},
	}
	for _, step := range steps[status] {
		if err := step(ref(doc, state.ID, state.Version)); err != nil {
			t.Fatalf("move %s to %s: %v", doc.name, status, err)
		}
		state = doc.read(t, in, state.ID)
	}
	return state
}

func submit(in instance) func(finance.DocumentRef) error {
	return func(r finance.DocumentRef) error { return in.Finance.SubmitDocument(context.Background(), in.By(), r) }
}

func post(in instance) func(finance.DocumentRef) error {
	return func(r finance.DocumentRef) error { return in.Finance.PostDocument(context.Background(), in.By(), r) }
}

func voidOn(in instance, d time.Time) func(finance.DocumentRef) error {
	return func(r finance.DocumentRef) error {
		return in.Finance.VoidDocument(context.Background(), in.By(), r, finance.DocumentVoid{Date: d, Reason: "Salah input"})
	}
}

// actions are the six lifecycle actions, each with the status it runs from and the status it
// leaves the document in ("" when the document is gone).
func actions(in instance, doc sourceDocument) []struct {
	name     string
	from, to string
	run      func(finance.DocumentRef) error
} {
	ctx := context.Background()
	return []struct {
		name     string
		from, to string
		run      func(finance.DocumentRef) error
	}{
		{"Ajukan", "DRAFT", "SUBMITTED", submit(in)},
		{"Kembalikan ke Draf", "SUBMITTED", "DRAFT", func(r finance.DocumentRef) error {
			return in.Finance.ReturnDocumentToDraft(ctx, in.By(), r, "")
		}},
		{"Posting", "SUBMITTED", "POSTED", post(in)},
		{"Void", "POSTED", "VOIDED", voidOn(in, date(time.March, 31))},
		{"Ubah Draf", "DRAFT", "DRAFT", func(r finance.DocumentRef) error { return doc.edit(in, r.ID, r.Version) }},
		{"Hapus Draf", "DRAFT", "", func(r finance.DocumentRef) error { return in.Finance.DeleteDraft(ctx, in.By(), r) }},
	}
}

func TestEachActionRunsOnlyFromItsOwnStatusAndIsOtherwiseAVersionConflict(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		for _, status := range []string{"DRAFT", "SUBMITTED", "POSTED", "VOIDED"} {
			for _, action := range actions(in, doc) {
				before := inStatus(t, in, doc, status)
				err := action.run(ref(doc, before.ID, before.Version))
				after, findErr := doc.find(in, before.ID)
				switch {
				case action.from != status:
					if !errors.Is(err, core.ErrVersionConflict) || after != before {
						t.Errorf("%s from %s: err %v, document %+v; want a version conflict and the document unchanged", action.name, status, err, after)
					}
				case action.to == "":
					if err != nil || !errors.Is(findErr, doc.notFound) {
						t.Errorf("%s from %s: err %v, then reading it: %v; want it gone", action.name, status, err, findErr)
					}
				default:
					if err != nil || after.Status != action.to || after.Version != before.Version+1 {
						t.Errorf("%s from %s: err %v, document %+v; want %s at version %d", action.name, status, err, after, action.to, before.Version+1)
					}
				}
			}
		}
	})
}

func TestAnActionNeedsAValidCurrentVersionAndAnExistingDocument(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		for _, action := range actions(in, doc) {
			current := inStatus(t, in, doc, action.from)
			if err := action.run(ref(doc, current.ID, current.Version+1)); !errors.Is(err, core.ErrVersionConflict) {
				t.Errorf("%s at a version not its current one: %v, want a version conflict", action.name, err)
			}
			var invalid *core.ValidationError
			if err := action.run(ref(doc, current.ID, 0)); !errors.As(err, &invalid) {
				t.Errorf("%s at version 0: %v, want a validation error", action.name, err)
			}
			if err := action.run(ref(doc, uuid.New(), 1)); !errors.Is(err, doc.notFound) {
				t.Errorf("%s on no document: %v, want %v", action.name, err, doc.notFound)
			}
			if after := doc.read(t, in, current.ID); after != current {
				t.Errorf("%s refused, yet the document became %+v", action.name, after)
			}
		}
	})
}

func TestAnEditAtAStaleVersionIsAVersionConflictBeforeWhatItHoldsIsValidated(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		draft := doc.newDraft(t, in, date(time.March, 15))
		if err := doc.edit(in, draft.ID, draft.Version); err != nil {
			t.Fatalf("edit: %v", err)
		}
		edited := doc.read(t, in, draft.ID)

		err := doc.editInvalid(in, draft.ID, draft.Version)

		if !errors.Is(err, core.ErrVersionConflict) {
			t.Errorf("an invalid edit at the version read before another edit: %v, want a version conflict, so the User reloads before fixing it", err)
		}
		if after := doc.read(t, in, draft.ID); after != edited {
			t.Errorf("after the stale edit the document is %+v, want the other edit kept: %+v", after, edited)
		}
		var invalid *core.ValidationError
		if err := doc.editInvalid(in, draft.ID, draft.Version+1); !errors.As(err, &invalid) {
			t.Errorf("the same edit at the current version: %v, want a validation error", err)
		}
	})
}

// rejectedFields are the violations err, a *finance.PostingRejectedError, names as "field CODE",
// in order.
func rejectedFields(t *testing.T, err error) []string {
	t.Helper()
	rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
	if !ok {
		t.Fatalf("err = %v, want a *finance.PostingRejectedError", err)
	}
	fields := make([]string, 0, len(rejected.Violations))
	for _, v := range rejected.Violations {
		fields = append(fields, v.Field+" "+string(v.Code))
	}
	return fields
}

func TestSubmitRejectsWithEveryViolationOfTheDocumentAndThePostingEngineOnce(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		// A draft may be saved in January while it is still open; a Penerimaan Pelanggan needs its
		// invoice posted before, which a closed January no longer allows.
		draft := doc.newDraft(t, in, date(time.January, 20))
		in.CloseThrough(t, time.January)
		broken, _ := doc.breakChecks(t, in)

		fields := rejectedFields(t, in.Finance.SubmitDocument(context.Background(), in.By(), ref(doc, draft.ID, draft.Version)))

		want := append([]string{doc.dateField + " FISCAL_PERIOD_CLOSED"}, broken...)
		slices.Sort(want)
		slices.Sort(fields)
		if !slices.Equal(fields, want) {
			t.Errorf("rejection names %v, want %v, each once", fields, want)
		}
		if after := doc.read(t, in, draft.ID); after != draft {
			t.Errorf("rejected, yet the document became %+v", after)
		}
	})
}

func TestPostChecksEverythingAgainAndARejectedDocumentStaysSubmittedWithoutANumber(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		ctx := context.Background()
		submitted := inStatus(t, in, doc, "SUBMITTED")
		broken, repair := doc.breakChecks(t, in)

		fields := rejectedFields(t, in.Finance.PostDocument(ctx, in.By(), ref(doc, submitted.ID, submitted.Version)))

		if !slices.Equal(fields, broken) {
			t.Errorf("rejection names %v, want %v", fields, broken)
		}
		if after := doc.read(t, in, submitted.ID); after != submitted {
			t.Errorf("rejected, yet the document became %+v", after)
		}
		if err := in.Finance.ReturnDocumentToDraft(ctx, in.By(), ref(doc, submitted.ID, submitted.Version), ""); err != nil {
			t.Fatalf("return the rejected document to draft: %v", err)
		}
		repair(t)
		next := inStatus(t, in, doc, "POSTED")
		if next.Number != doc.number(time.March, 1) {
			t.Errorf("the next document posted is %s, want %s: the rejected post took no number", next.Number, doc.number(time.March, 1))
		}
	})
}

func TestAVoidDatedInAClosedPeriodIsRefusedAndTheDocumentStaysPosted(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		posted := inStatus(t, in, doc, "POSTED")
		in.CloseThrough(t, time.March)

		err := voidOn(in, date(time.March, 31))(ref(doc, posted.ID, posted.Version))

		if got := rejectedFields(t, err); !slices.Equal(got, []string{"void_date FISCAL_PERIOD_CLOSED"}) {
			t.Errorf("void names %v, want it refused for void_date FISCAL_PERIOD_CLOSED alone", got)
		}
		if after := doc.read(t, in, posted.ID); after != posted {
			t.Errorf("void refused, yet the document became %+v", after)
		}
	})
}

func TestAPeriodDoesNotCloseWhileADocumentDatedInItIsSubmitted(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		ctx := context.Background()
		submitted := inStatus(t, in, doc, "SUBMITTED")
		// Neither a draft dated in March nor a document submitted for April holds March open.
		doc.newDraft(t, in, date(time.March, 20))
		inStatusOn(t, in, doc, "SUBMITTED", date(time.April, 1))
		in.CloseThrough(t, time.February)
		march := in.Period(t, time.March)

		_, err := in.Finance.CloseFiscalPeriod(ctx, in.By(), march.ID, int(march.Version))

		pending, ok := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](err)
		want := []finance.PendingDocuments{{DocumentType: doc.kind, Label: doc.name, Count: 1}}
		if !ok || !slices.Equal(pending.Documents, want) {
			t.Errorf("close March: %v, want it refused for %v", err, want)
		}
		if err := in.Finance.ReturnDocumentToDraft(ctx, in.By(), ref(doc, submitted.ID, submitted.Version), ""); err != nil {
			t.Fatalf("return to draft: %v", err)
		}
		if _, err := in.Finance.CloseFiscalPeriod(ctx, in.By(), march.ID, int(march.Version)); err != nil {
			t.Errorf("close March once its document is back to draft: %v", err)
		}
	})
}

func TestTwoConcurrentPostsOfOneDocumentPostItExactlyOnce(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		submitted := inStatus(t, in, doc, "SUBMITTED")
		errs := make(chan error, 2)
		for range 2 {
			go func() { errs <- post(in)(ref(doc, submitted.ID, submitted.Version)) }()
		}
		var posted, conflicts int
		for range 2 {
			switch err := <-errs; {
			case err == nil:
				posted++
			case errors.Is(err, core.ErrVersionConflict):
				conflicts++
			default:
				t.Errorf("post: %v", err)
			}
		}
		if posted != 1 || conflicts != 1 {
			t.Errorf("%d posted and %d version conflicts, want 1 of each", posted, conflicts)
		}
		if after := doc.read(t, in, submitted.ID); after.Number != doc.number(time.March, 1) {
			t.Errorf("posted as %q, want %s", after.Number, doc.number(time.March, 1))
		}
	})
}

// trailView is a Document Trail as the suite compares it: each stamp as "name at RFC 3339" or ""
// while the action has not happened, and the entries by what they are.
type trailView struct {
	Created, Updated, Submitted, Posted, Voided string
	VoidDate, VoidReason                        string
	// Entry is "KIND of id", Reversal "KIND of reversed-id", or "".
	Entry, Reversal string
}

func viewOf(trail finance.DocumentTrail) trailView {
	stamp := func(at time.Time, by core.UserRef) string { return by.Name + " at " + at.UTC().Format(time.RFC3339) }
	optional := func(at *time.Time, by *core.UserRef) string {
		if at == nil || by == nil {
			return ""
		}
		return stamp(*at, *by)
	}
	v := trailView{
		Created: stamp(trail.CreatedAt, trail.CreatedBy), Updated: stamp(trail.UpdatedAt, trail.UpdatedBy),
		Submitted: optional(trail.SubmittedAt, trail.SubmittedBy), Posted: optional(trail.PostedAt, trail.PostedBy),
		Voided: optional(trail.VoidedAt, trail.VoidedBy), VoidReason: trail.VoidReason,
	}
	if trail.VoidDate != nil {
		v.VoidDate = trail.VoidDate.Format(time.DateOnly)
	}
	if e := trail.JournalEntry; e != nil {
		v.Entry = fmt.Sprintf("%s of %s", e.Kind, e.SourceID)
	}
	if r := trail.ReversalJournalEntry; r != nil && r.ReversesJournalEntryID != nil {
		v.Reversal = fmt.Sprintf("%s of %s", r.Kind, *r.ReversesJournalEntryID)
	}
	return v
}

func TestTheDocumentTrailRecordsWhoTookEachActionWhenAndTheEntriesItPosted(t *testing.T) {
	for _, doc := range sourceDocuments {
		t.Run(doc.name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			var clock atomic.Int64
			at := func(hour int) string {
				clock.Store(time.Date(2026, time.March, 15, hour, 0, 0, 0, time.UTC).UnixNano())
				return apptest.AdminName + " at " + time.Unix(0, clock.Load()).UTC().Format(time.RFC3339)
			}
			at(0)
			in := instance{apptest.New(t, apptest.WithClock(func() time.Time { return time.Unix(0, clock.Load()).UTC() }))}
			step := func(name string, run func(finance.DocumentRef) error, state documentState, want trailView) documentState {
				t.Helper()
				if run != nil {
					if err := run(ref(doc, state.ID, state.Version)); err != nil {
						t.Fatalf("%s: %v", name, err)
					}
				}
				trail, err := doc.trail(in, state.ID)
				if err != nil {
					t.Fatalf("read trail after %s: %v", name, err)
				}
				if got := viewOf(trail); got != want {
					t.Errorf("trail after %s:\n got %+v\nwant %+v", name, got, want)
				}
				return doc.read(t, in, state.ID)
			}

			created := at(1)
			state := step("create", nil, doc.newDraft(t, in, date(time.March, 15)), trailView{Created: created, Updated: created})
			id := state.ID
			submitted := at(2)
			state = step("Ajukan", submit(in), state, trailView{Created: created, Updated: submitted, Submitted: submitted})
			returned := at(3)
			state = step("Kembalikan ke Draf", func(r finance.DocumentRef) error {
				return in.Finance.ReturnDocumentToDraft(ctx, in.By(), r, "")
			}, state, trailView{Created: created, Updated: returned})
			resubmitted := at(4)
			state = step("Ajukan lagi", submit(in), state, trailView{Created: created, Updated: resubmitted, Submitted: resubmitted})
			posted := at(5)
			entry := fmt.Sprintf("ORIGINAL of %s", id)
			state = step("Posting", post(in), state, trailView{Created: created, Updated: posted, Submitted: resubmitted, Posted: posted, Entry: entry})
			voided := at(6)
			step("Void", func(r finance.DocumentRef) error {
				return in.Finance.VoidDocument(ctx, in.By(), r, finance.DocumentVoid{Date: date(time.April, 2), Reason: "  Salah input  "})
			}, state, trailView{
				Created: created, Updated: voided, Submitted: resubmitted, Posted: posted, Voided: voided,
				VoidDate: "2026-04-02", VoidReason: "Salah input", Entry: entry, Reversal: fmt.Sprintf("REVERSAL of %s", state.JournalEntryID),
			})
		})
	}
}

// cashAccount is the Cash Account BCA over the Account Kas, created the first time it is asked for,
// and allowed to overdraw.
func (in instance) cashAccount(t *testing.T) finance.CashAccount {
	t.Helper()
	ctx := context.Background()
	page, err := in.Finance.CashAccounts(ctx, finance.CashAccountFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list cash accounts: %v", err)
	}
	if len(page.Items) > 0 {
		return page.Items[0]
	}
	created, err := in.Finance.CreateCashAccount(ctx, in.By(), finance.NewCashAccount{
		Code: "BCA", Name: "Bank BCA", Kind: finance.CashAccountKindBank, AccountID: in.Cash.ID,
		BankDetails: finance.BankDetails{BankName: "Bank Central Asia", AccountNumber: "1234567890", AccountHolder: "PT Jasa Mitra"},
	})
	if err != nil {
		t.Fatalf("create cash account: %v", err)
	}
	// The suites below post Kas Keluar from it without funding it first; the rule of the balance
	// is cash_balance_concurrency_test.go's and the HTTP suite's.
	return in.allowOverdraft(t, created, true)
}

// cashMovementKind is what tells a Kas Keluar from a Kas Masuk in these tests: the rest of their
// sourceDocument is cashMovementSourceDocument's, written once, as their finance.CashMovements
// is (ADR 0017).
type cashMovementKind struct {
	name         string
	kind         finance.JournalSourceType
	numberPrefix string
	notFound     error
	book         func(in instance) finance.CashMovements
	// account and side make the one line of a draft; breakChecks deactivates account.
	account func(in instance) finance.Account
	side    finance.JournalSide
}

// cashMovementSourceDocument is the sourceDocument of a Kas Keluar or Kas Masuk: a cash document
// with a single Cash Account and a net total, kept in fin_cash_movements.
func cashMovementSourceDocument(k cashMovementKind) sourceDocument {
	ctx := context.Background()
	draftOf := func(in instance, cashAccountID uuid.UUID, date time.Time, amount int64) finance.CashMovementDraft {
		return finance.CashMovementDraft{
			CashAccountID: cashAccountID, DocumentDate: date, Counterparty: "PT Mitra",
			Lines: []finance.CashMovementDraftLine{
				{AccountID: k.account(in).ID, Side: k.side, Amount: decimal.NewNullDecimal(decimal.NewFromInt(amount)), CostCenterID: &in.CostCenter.ID, Description: "Maret"},
			},
		}
	}
	state := func(d finance.CashMovement) documentState {
		return stateOf(d.ID, d.Status, d.Version, d.Number, d.Trail)
	}
	return sourceDocument{
		name: k.name, kind: k.kind, numberPrefix: k.numberPrefix, notFound: k.notFound, table: "fin_cash_movements",
		newDraft: func(t *testing.T, in instance, date time.Time) documentState {
			t.Helper()
			d, err := k.book(in).Create(ctx, in.By(), draftOf(in, in.cashAccount(t).ID, date, 1000))
			if err != nil {
				t.Fatalf("create %s: %v", k.name, err)
			}
			return state(d)
		},
		dateField: "document_date",
		find: func(in instance, id uuid.UUID) (documentState, error) {
			d, err := k.book(in).Get(ctx, id)
			return state(d), err
		},
		trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
			d, err := k.book(in).Get(ctx, id)
			return d.Trail, err
		},
		edit: func(in instance, id uuid.UUID, version int) error {
			current, err := k.book(in).Get(ctx, id)
			if err != nil {
				return err
			}
			_, err = k.book(in).Update(ctx, in.By(), id, draftOf(in, current.CashAccount.ID, date(time.March, 15), 2000), version)
			return err
		},
		editInvalid: func(in instance, id uuid.UUID, version int) error {
			_, err := k.book(in).Update(ctx, in.By(), id, finance.CashMovementDraft{DocumentDate: date(time.March, 15)}, version)
			return err
		},
		breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
			t.Helper()
			inactive := in.setActive(t, k.account(in), false)
			return []string{"lines.0.account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) { in.setActive(t, inactive, true) }
		},
		retire: func(t *testing.T, in instance) {
			t.Helper()
			in.setActive(t, k.account(in), false)
			in.setActive(t, in.Cash, false)
			in.retireCostCenter(t)
		},
	}
}

// A Kas Keluar spends on Salaries, debited.
var cashDisbursement = cashMovementSourceDocument(cashMovementKind{
	name: "Kas Keluar", kind: finance.JournalSourceCashDisbursement, numberPrefix: "BKK/BCA", notFound: finance.ErrCashDisbursementNotFound,
	book:    func(in instance) finance.CashMovements { return in.Finance.CashDisbursements() },
	account: func(in instance) finance.Account { return in.Salaries }, side: finance.JournalSideDebit,
})

// A Kas Masuk earns on Revenue, credited.
var cashReceipt = cashMovementSourceDocument(cashMovementKind{
	name: "Kas Masuk", kind: finance.JournalSourceCashReceipt, numberPrefix: "BKM/BCA", notFound: finance.ErrCashReceiptNotFound,
	book:    func(in instance) finance.CashMovements { return in.Finance.CashReceipts() },
	account: func(in instance) finance.Account { return in.Revenue }, side: finance.JournalSideCredit,
})

// transferTarget is the Cash Account MDR over Bank Mandiri, the destination of every Transfer
// Kas/Bank here, created the first time it is asked for and allowed to overdraw so a Void of
// what it received is not held to its balance.
func (in instance) transferTarget(t *testing.T) finance.CashAccount {
	t.Helper()
	ctx := context.Background()
	page, err := in.Finance.CashAccounts(ctx, finance.CashAccountFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list cash accounts: %v", err)
	}
	for _, c := range page.Items {
		if c.Code == "MDR" {
			return c
		}
	}
	asset := in.Leaf(t, "1102", "Bank Mandiri", finance.AccountTypeAsset, "CASH_AND_CASH_EQUIVALENTS")
	created, err := in.Finance.CreateCashAccount(ctx, in.By(), finance.NewCashAccount{
		Code: "MDR", Name: "Bank Mandiri", Kind: finance.CashAccountKindBank, AccountID: asset.ID,
		BankDetails: finance.BankDetails{BankName: "Bank Mandiri", AccountNumber: "9876543210", AccountHolder: "PT Jasa Mitra"},
	})
	if err != nil {
		t.Fatalf("create cash account: %v", err)
	}
	return in.allowOverdraft(t, created, true)
}

// A Transfer Kas/Bank moves money from BCA to MDR, the fee of its bank borne by BCA as a Beban Gaji
// of the Cost Center, so its journal touches both Cash Accounts' Accounts and the fee's.
var cashTransfer = func() sourceDocument {
	ctx := context.Background()
	draftOf := func(in instance, source, destination uuid.UUID, date time.Time, amount int64) finance.CashTransferDraft {
		fee := decimal.NewFromInt(500)
		return finance.CashTransferDraft{
			SourceCashAccountID: source, DestinationCashAccountID: destination, DocumentDate: date,
			Amount: decimal.NewFromInt(amount), Reference: "TRF-1",
			Fee: finance.CashTransferFeeDraft{
				AccountID: in.Salaries.ID, Amount: &fee, CostCenterID: &in.CostCenter.ID, Bearer: finance.FeeBearerSource,
			},
		}
	}
	state := func(d finance.CashTransfer) documentState {
		return stateOf(d.ID, d.Status, d.Version, d.Number, d.Trail)
	}
	return sourceDocument{
		name: "Transfer Kas/Bank", kind: finance.JournalSourceCashTransfer, numberPrefix: "TRF/BCA", notFound: finance.ErrCashTransferNotFound,
		table: "fin_cash_transfers",
		newDraft: func(t *testing.T, in instance, date time.Time) documentState {
			t.Helper()
			source := in.cashAccount(t)
			d, err := in.Finance.CashTransfers().Create(ctx, in.By(), draftOf(in, source.ID, in.transferTarget(t).ID, date, 1000))
			if err != nil {
				t.Fatalf("create Transfer Kas/Bank: %v", err)
			}
			return state(d)
		},
		dateField: "document_date",
		find: func(in instance, id uuid.UUID) (documentState, error) {
			d, err := in.Finance.CashTransfers().Get(ctx, id)
			return state(d), err
		},
		trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
			d, err := in.Finance.CashTransfers().Get(ctx, id)
			return d.Trail, err
		},
		edit: func(in instance, id uuid.UUID, version int) error {
			current, err := in.Finance.CashTransfers().Get(ctx, id)
			if err != nil {
				return err
			}
			_, err = in.Finance.CashTransfers().Update(ctx, in.By(), id,
				draftOf(in, current.SourceCashAccount.ID, current.DestinationCashAccount.ID, date(time.March, 15), 2000), version)
			return err
		},
		editInvalid: func(in instance, id uuid.UUID, version int) error {
			_, err := in.Finance.CashTransfers().Update(ctx, in.By(), id, finance.CashTransferDraft{DocumentDate: date(time.March, 15)}, version)
			return err
		},
		breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
			t.Helper()
			inactive := in.setActive(t, in.Salaries, false)
			return []string{"fee_account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) { in.setActive(t, inactive, true) }
		},
		retire: func(t *testing.T, in instance) {
			t.Helper()
			in.setActive(t, in.Salaries, false)
			in.setActive(t, in.Cash, false)
			in.setActive(t, in.accountByCode(t, in.transferTarget(t).Account.Code), false)
			in.retireCostCenter(t)
		},
	}
}()

// accountByCode is the Account with code, failing t when the chart has none.
func (in instance) accountByCode(t *testing.T, code string) finance.Account {
	t.Helper()
	nodes, err := in.Finance.Accounts(context.Background(), finance.AccountFilter{})
	if err != nil {
		t.Fatalf("list accounts: %v", err)
	}
	var find func(nodes []finance.AccountNode) (finance.Account, bool)
	find = func(nodes []finance.AccountNode) (finance.Account, bool) {
		for _, n := range nodes {
			if n.Account.Code == code {
				return n.Account, true
			}
			if found, ok := find(n.Children); ok {
				return found, true
			}
		}
		return finance.Account{}, false
	}
	account, ok := find(nodes)
	if !ok {
		t.Fatalf("no account %s", code)
	}
	return account
}
