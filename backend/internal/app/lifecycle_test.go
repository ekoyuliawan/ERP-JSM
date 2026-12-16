package app_test

import (
	"context"
	"errors"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// instance is a provisioned IDR Instance with Fiscal Year 2026, two active Akun Detail, and what
// a Sales Invoice needs: Piutang Usaha mapped to AR_TRADE, a Customer, and an Item sold to
// Pendapatan Jasa. It is assembled by app.New as the server runs it.
type instance struct {
	app.Modules
	by             uuid.UUID
	cash, salaries finance.Account
	revenue        finance.Account
	customer       sales.Customer
	item           sales.Item
}

func newInstance(t *testing.T) instance {
	t.Helper()
	ctx := context.Background()
	modules, err := app.New(testdb.New(t), time.Now)
	if err != nil {
		t.Fatalf("assemble modules: %v", err)
	}
	const email, password = "admin@jsm.co.id", "correct horse battery staple"
	if err := modules.Core.Provision(ctx, core.ProvisionInput{
		LegalName: "PT Jaya Sentosa Makmur", NPWP: "0123456789012345", BaseCurrencyCode: "IDR",
		AdminEmail: email, AdminPassword: password,
	}); err != nil {
		t.Fatalf("provision: %v", err)
	}
	session, err := modules.Core.Login(ctx, email, password)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	in := instance{Modules: modules, by: session.User.ID}
	in.cash = in.mustCreateAccount(t, finance.NewAccount{Code: "1101", Name: "Kas", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("CASH_AND_CASH_EQUIVALENTS")})
	in.salaries = in.mustCreateAccount(t, finance.NewAccount{Code: "6101", Name: "Beban Gaji", Type: finance.AccountTypeExpense, IsPostable: true, ReportLine: reportLine("GENERAL_AND_ADMINISTRATIVE_EXPENSES")})
	if _, err := modules.Finance.CreateFiscalYear(ctx, in.by, 2026); err != nil {
		t.Fatalf("create fiscal year 2026: %v", err)
	}
	receivables := in.mustCreateAccount(t, finance.NewAccount{Code: "1201", Name: "Piutang Usaha", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("TRADE_RECEIVABLES")})
	if _, err := modules.Finance.MapAccount(ctx, in.by, finance.AccountMappingARTrade, receivables.ID, 0); err != nil {
		t.Fatalf("map AR_TRADE: %v", err)
	}
	in.revenue = in.mustCreateAccount(t, finance.NewAccount{Code: "4101", Name: "Pendapatan Jasa", Type: finance.AccountTypeRevenue, IsPostable: true, ReportLine: reportLine("REVENUE")})
	if in.customer, err = modules.Sales.CreateCustomer(ctx, in.by, sales.NewCustomer{Code: "SINAR", CustomerFields: sales.CustomerFields{
		Name: "PT Sinar Jaya", NPWP: "0987654321098765", BillingAddress: "Jl. Gatot Subroto 1, Jakarta", PaymentTermDays: 30,
	}}); err != nil {
		t.Fatalf("create customer: %v", err)
	}
	if in.item, err = modules.Sales.CreateItem(ctx, in.by, sales.NewItem{
		Code: "JASA", Name: "Jasa Konsultasi", Unit: "Jam", ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: in.revenue.ID},
	}); err != nil {
		t.Fatalf("create item: %v", err)
	}
	return in
}

// setCustomerActive changes whether the Customer may still be invoiced, and answers it changed.
func (in instance) setCustomerActive(t *testing.T, c sales.Customer, active bool) sales.Customer {
	t.Helper()
	changed, err := in.Sales.UpdateCustomer(context.Background(), in.by, c.ID, sales.CustomerChange{
		CustomerFields: sales.CustomerFields{
			Name: c.Name, NPWP: textOf(c.NPWP), NITKU: textOf(c.NITKU), BillingAddress: c.BillingAddress, PaymentTermDays: int(c.PaymentTermDays),
		},
		IsActive: active, Version: int(c.Version),
	})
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

func reportLine(code finance.ReportLineCode) *finance.ReportLineCode {
	return &code
}

func (in instance) mustCreateAccount(t *testing.T, a finance.NewAccount) finance.Account {
	t.Helper()
	created, err := in.Finance.CreateAccount(context.Background(), in.by, a)
	if err != nil {
		t.Fatalf("create account %s: %v", a.Code, err)
	}
	return created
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
	// firstNumber is the official number the first document posted on 15 March 2026 takes.
	firstNumber string
	notFound    error
	// newDraft saves a DRAFT that passes every check, dated date.
	newDraft func(t *testing.T, in instance, date time.Time) documentState
	// dateField names the document's date in a rejection.
	dateField string
	// find is the document id as its owner reads it.
	find func(in instance, id uuid.UUID) (documentState, error)
	// edit saves the document again through its owner's Ubah Draf, at version.
	edit func(in instance, id uuid.UUID, version int) error
	// editInvalid saves, at version, what no draft of the document may hold.
	editInvalid func(in instance, id uuid.UUID, version int) error
	// breakChecks changes master data the document names so that its checks fail, and answers
	// the violations its rejection names for that, as "field CODE", and how to undo the change.
	breakChecks func(t *testing.T, in instance) (fields []string, repair func(t *testing.T))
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

var sourceDocuments = []sourceDocument{manualJournal, salesInvoice}

var salesInvoice = sourceDocument{
	name:        "Faktur Penjualan",
	kind:        sales.JournalSourceSalesInvoice,
	firstNumber: "INV/2026/03/0001",
	notFound:    sales.ErrSalesInvoiceNotFound,
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		invoice, err := in.Sales.CreateSalesInvoice(context.Background(), in.by, in.invoiceDraft(date, decimal.NewFromInt(1)))
		if err != nil {
			t.Fatalf("create sales invoice: %v", err)
		}
		return salesInvoiceState(invoice)
	},
	dateField: "invoice_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		invoice, err := in.Sales.SalesInvoice(context.Background(), id)
		return salesInvoiceState(invoice), err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.UpdateSalesInvoice(context.Background(), in.by, id, in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(2)), version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Sales.UpdateSalesInvoice(context.Background(), in.by, id, in.invoiceDraft(date(time.March, 15), decimal.NewFromInt(-1)), version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		customer := in.setCustomerActive(t, in.customer, false)
		revenue := in.setActive(t, in.revenue, false)
		// The invoice's own violation comes before the Posting Engine's.
		return []string{"customer_id ", "lines.0.revenue_account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) {
			in.setCustomerActive(t, customer, true)
			in.setActive(t, revenue, true)
		}
	},
}

// invoiceDraft is a Sales Invoice dated date for quantity hours of the Item at 1.000, without PPN.
func (in instance) invoiceDraft(date time.Time, quantity decimal.Decimal) sales.SalesInvoiceDraft {
	return sales.SalesInvoiceDraft{
		CustomerID: in.customer.ID, InvoiceDate: date, DueDate: date.AddDate(0, 0, 30),
		Lines: []sales.SalesInvoiceLineInput{{ItemID: in.item.ID, Description: "Konsultasi", Quantity: quantity, UnitPrice: decimal.NewFromInt(1000)}},
	}
}

func salesInvoiceState(invoice sales.SalesInvoice) documentState {
	s := documentState{ID: invoice.ID, Status: string(invoice.Status), Version: int(invoice.Version)}
	if invoice.Number != nil {
		s.Number = *invoice.Number
	}
	if invoice.JournalEntry != nil {
		s.JournalEntryID = invoice.JournalEntry.ID
	}
	if invoice.ReversalJournalEntry != nil {
		s.ReversalID = invoice.ReversalJournalEntry.ID
	}
	return s
}

var manualJournal = sourceDocument{
	name:        "Jurnal Umum",
	kind:        finance.JournalSourceManualJournal,
	firstNumber: "JV/2026/03/0001",
	notFound:    finance.ErrManualJournalNotFound,
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		j, err := in.Finance.CreateManualJournal(context.Background(), in.by, finance.ManualJournalDraft{
			JournalDate: date, Description: "Gaji",
			Lines: []finance.ManualJournalDraftLine{
				{AccountID: in.salaries.ID, Side: finance.JournalSideDebit, Amount: decimal.NewFromInt(1000)},
				{AccountID: in.cash.ID, Side: finance.JournalSideCredit, Amount: decimal.NewFromInt(1000)},
			},
		})
		if err != nil {
			t.Fatalf("create manual journal: %v", err)
		}
		return manualJournalState(j)
	},
	dateField: "journal_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		j, err := in.Finance.ManualJournal(context.Background(), id)
		return manualJournalState(j), err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Finance.UpdateManualJournal(context.Background(), in.by, id, finance.ManualJournalDraft{
			JournalDate: date(time.March, 15), Description: "Gaji diubah",
			Lines: []finance.ManualJournalDraftLine{
				{AccountID: in.salaries.ID, Side: finance.JournalSideDebit, Amount: decimal.NewFromInt(2000)},
				{AccountID: in.cash.ID, Side: finance.JournalSideCredit, Amount: decimal.NewFromInt(2000)},
			},
		}, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		_, err := in.Finance.UpdateManualJournal(context.Background(), in.by, id, finance.ManualJournalDraft{JournalDate: date(time.March, 15)}, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		inactive := in.setActive(t, in.salaries, false)
		return []string{"lines.0.account_id ACCOUNT_NOT_POSTABLE"}, func(t *testing.T) { in.setActive(t, inactive, true) }
	},
}

func manualJournalState(j finance.ManualJournal) documentState {
	s := documentState{ID: j.ID, Status: string(j.Status), Version: int(j.Version)}
	if j.Number != nil {
		s.Number = *j.Number
	}
	if j.JournalEntry != nil {
		s.JournalEntryID = j.JournalEntry.ID
	}
	if j.ReversalEntry != nil {
		s.ReversalID = j.ReversalEntry.ID
	}
	return s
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

		if err := in.Finance.SubmitDocument(ctx, in.by, ref(doc, id, draft.Version)); err != nil {
			t.Fatalf("submit: %v", err)
		}
		submitted := doc.read(t, in, id)
		if submitted.Status != "SUBMITTED" || submitted.Number != "" {
			t.Fatalf("after submit: %+v, want SUBMITTED without a number", submitted)
		}

		if err := in.Finance.PostDocument(ctx, in.by, ref(doc, id, submitted.Version)); err != nil {
			t.Fatalf("post: %v", err)
		}
		posted := doc.read(t, in, id)
		if posted.Status != "POSTED" || posted.Number != doc.firstNumber || posted.JournalEntryID == uuid.Nil {
			t.Fatalf("after post: %+v, want POSTED as %s with a Journal Entry", posted, doc.firstNumber)
		}
		entry, err := in.Finance.JournalEntry(ctx, posted.JournalEntryID)
		if err != nil {
			t.Fatalf("read journal entry: %v", err)
		}
		if entry.Kind != finance.JournalEntryOriginal || entry.SourceType != doc.kind || entry.SourceID != id || entry.SourceNumber != doc.firstNumber {
			t.Errorf("journal entry %+v, want the ORIGINAL of %s %s", entry, doc.kind, doc.firstNumber)
		}

		voidDate := date(time.April, 2)
		err = in.Finance.VoidDocument(ctx, in.by, ref(doc, id, posted.Version), finance.DocumentVoid{Date: voidDate, Reason: "  Salah input  "})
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
	})
}

func (in instance) setActive(t *testing.T, a finance.Account, active bool) finance.Account {
	t.Helper()
	changed, err := in.Finance.UpdateAccount(context.Background(), in.by, a.ID, finance.AccountChange{
		Code: a.Code, Name: a.Name, Type: a.Type, ParentID: a.ParentID, IsPostable: a.IsPostable, IsActive: active,
		IsCostCenterRequired: a.IsCostCenterRequired, IsProjectRequired: a.IsProjectRequired, ReportLine: a.ReportLine,
		Version: int(a.Version),
	})
	if err != nil {
		t.Fatalf("set account %s active %t: %v", a.Code, active, err)
	}
	return changed
}

// closeThrough closes every Fiscal Period of 2026 up to and including month.
func (in instance) closeThrough(t *testing.T, month time.Month) {
	t.Helper()
	ctx := context.Background()
	for m := time.January; m <= month; m++ {
		period := in.period(t, m)
		if _, err := in.Finance.CloseFiscalPeriod(ctx, in.by, period.ID, int(period.Version)); err != nil {
			t.Fatalf("close %s 2026: %v", m, err)
		}
	}
}

func (in instance) period(t *testing.T, month time.Month) finance.FiscalPeriod {
	t.Helper()
	page, err := in.Finance.FiscalYears(context.Background(), core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list fiscal years: %v", err)
	}
	for _, year := range page.Items {
		for _, p := range year.Periods {
			if p.StartDate.Equal(date(month, 1)) {
				return p
			}
		}
	}
	t.Fatalf("no fiscal period for %s 2026", month)
	return finance.FiscalPeriod{}
}

// inStatus is a new document dated 15 March 2026 moved to status through the lifecycle.
func inStatus(t *testing.T, in instance, doc sourceDocument, status string) documentState {
	t.Helper()
	state := doc.newDraft(t, in, date(time.March, 15))
	steps := map[string][]func(finance.DocumentRef) error{
		"DRAFT":     nil,
		"SUBMITTED": {submit(in)},
		"POSTED":    {submit(in), post(in)},
		"VOIDED":    {submit(in), post(in), voidOn(in, date(time.March, 31))},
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
	return func(r finance.DocumentRef) error { return in.Finance.SubmitDocument(context.Background(), in.by, r) }
}

func post(in instance) func(finance.DocumentRef) error {
	return func(r finance.DocumentRef) error { return in.Finance.PostDocument(context.Background(), in.by, r) }
}

func voidOn(in instance, d time.Time) func(finance.DocumentRef) error {
	return func(r finance.DocumentRef) error {
		return in.Finance.VoidDocument(context.Background(), in.by, r, finance.DocumentVoid{Date: d, Reason: "Salah input"})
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
			return in.Finance.ReturnDocumentToDraft(ctx, in.by, r)
		}},
		{"Posting", "SUBMITTED", "POSTED", post(in)},
		{"Void", "POSTED", "VOIDED", voidOn(in, date(time.March, 31))},
		{"Ubah Draf", "DRAFT", "DRAFT", func(r finance.DocumentRef) error { return doc.edit(in, r.ID, r.Version) }},
		{"Hapus Draf", "DRAFT", "", func(r finance.DocumentRef) error { return in.Finance.DeleteDraft(ctx, in.by, r) }},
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

		err := doc.editInvalid(in, draft.ID, draft.Version)

		if !errors.Is(err, core.ErrVersionConflict) {
			t.Errorf("an invalid edit at the version read before another edit: %v, want a version conflict, so the User reloads before fixing it", err)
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
		in.closeThrough(t, time.January)
		draft := doc.newDraft(t, in, date(time.January, 20))
		broken, _ := doc.breakChecks(t, in)

		fields := rejectedFields(t, in.Finance.SubmitDocument(context.Background(), in.by, ref(doc, draft.ID, draft.Version)))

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

		fields := rejectedFields(t, in.Finance.PostDocument(ctx, in.by, ref(doc, submitted.ID, submitted.Version)))

		if !slices.Equal(fields, broken) {
			t.Errorf("rejection names %v, want %v", fields, broken)
		}
		if after := doc.read(t, in, submitted.ID); after != submitted {
			t.Errorf("rejected, yet the document became %+v", after)
		}
		if err := in.Finance.ReturnDocumentToDraft(ctx, in.by, ref(doc, submitted.ID, submitted.Version)); err != nil {
			t.Fatalf("return the rejected document to draft: %v", err)
		}
		repair(t)
		next := inStatus(t, in, doc, "POSTED")
		if next.Number != doc.firstNumber {
			t.Errorf("the next document posted is %s, want %s: the rejected post took no number", next.Number, doc.firstNumber)
		}
	})
}

func TestAVoidDatedInAClosedPeriodIsRefusedAndTheDocumentStaysPosted(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		posted := inStatus(t, in, doc, "POSTED")
		in.closeThrough(t, time.March)

		err := voidOn(in, date(time.March, 31))(ref(doc, posted.ID, posted.Version))

		rejected, ok := errors.AsType[*finance.PostingRejectedError](err)
		if !ok || len(rejected.Violations) != 1 || rejected.Violations[0].Code != finance.PostingFiscalPeriodClosed {
			t.Errorf("void: %v, want it refused for FISCAL_PERIOD_CLOSED alone", err)
		}
		if after := doc.read(t, in, posted.ID); after != posted {
			t.Errorf("void refused, yet the document became %+v", after)
		}
	})
}

func TestAPeriodDoesNotCloseWhileADocumentDatedInItIsSubmitted(t *testing.T) {
	forEachDocument(t, func(t *testing.T, in instance, doc sourceDocument) {
		inStatus(t, in, doc, "SUBMITTED")
		in.closeThrough(t, time.February)
		march := in.period(t, time.March)

		_, err := in.Finance.CloseFiscalPeriod(context.Background(), in.by, march.ID, int(march.Version))

		pending, ok := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](err)
		want := []finance.PendingDocuments{{DocumentType: doc.kind, Label: doc.name, Count: 1}}
		if !ok || !slices.Equal(pending.Documents, want) {
			t.Errorf("close March: %v, want it refused for %v", err, want)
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
		if after := doc.read(t, in, submitted.ID); after.Number != doc.firstNumber {
			t.Errorf("posted as %q, want %s", after.Number, doc.firstNumber)
		}
	})
}
