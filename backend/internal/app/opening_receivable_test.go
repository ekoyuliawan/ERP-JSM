package app_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

var openingReceivable = sourceDocument{
	name:         "Saldo Awal Piutang",
	kind:         sales.JournalSourceOpeningReceivable,
	numberPrefix: "SAP",
	yearly:       true,
	notFound:     sales.ErrOpeningReceivableNotFound,
	table:        "sls_opening_receivables",
	newDraft: func(t *testing.T, in instance, date time.Time) documentState {
		t.Helper()
		document, err := in.Sales.OpeningReceivables().Create(context.Background(), in.By(), in.openingDraft(date, freshOldInvoiceNumber()))
		if err != nil {
			t.Fatalf("create opening receivable: %v", err)
		}
		return openingReceivableState(document)
	},
	dateField: "document_date",
	find: func(in instance, id uuid.UUID) (documentState, error) {
		document, err := in.Sales.OpeningReceivables().Get(context.Background(), id)
		return openingReceivableState(document), err
	},
	trail: func(in instance, id uuid.UUID) (finance.DocumentTrail, error) {
		document, err := in.Sales.OpeningReceivables().Get(context.Background(), id)
		return document.Trail, err
	},
	edit: func(in instance, id uuid.UUID, version int) error {
		draft := in.openingDraft(date(time.March, 15), freshOldInvoiceNumber())
		draft.Lines[0].OutstandingAmount = decimal.NewFromInt(2000)
		_, err := in.Sales.OpeningReceivables().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	editInvalid: func(in instance, id uuid.UUID, version int) error {
		draft := in.openingDraft(date(time.March, 15), freshOldInvoiceNumber())
		draft.Lines[0].OutstandingAmount = decimal.NewFromInt(-1)
		_, err := in.Sales.OpeningReceivables().Update(context.Background(), in.By(), id, draft, version)
		return err
	},
	breakChecks: func(t *testing.T, in instance) ([]string, func(t *testing.T)) {
		t.Helper()
		customer := in.setCustomerActive(t, in.Customer, false)
		return []string{"lines.0.customer_id "}, func(t *testing.T) { in.setCustomerActive(t, customer, true) }
	},
	retire: func(t *testing.T, in instance) {
		t.Helper()
		in.setCustomerActive(t, in.Customer, false)
	},
}

var oldInvoices atomic.Int64

// freshOldInvoiceNumber is an old invoice number no other document of the suite holds, since one
// Customer's old invoice may be in one POSTED document only.
func freshOldInvoiceNumber() string {
	return fmt.Sprintf("FP-%d", oldInvoices.Add(1))
}

// openingDraft is an Opening Receivable dated date with one old invoice of the Customer, invoiced
// a month before, outstanding 1.000.
func (in instance) openingDraft(date time.Time, oldInvoiceNumber string) sales.OpeningReceivableDraft {
	return sales.OpeningReceivableDraft{
		DocumentDate: date,
		Lines: []sales.OpeningReceivableLineInput{{
			CustomerID: in.Customer.ID, InvoiceNumber: oldInvoiceNumber, InvoiceDate: date.AddDate(0, -1, 0), DueDate: date,
			OutstandingAmount: decimal.NewFromInt(1000),
		}},
	}
}

func openingReceivableState(d sales.OpeningReceivable) documentState {
	return stateOf(d.ID, d.Status, d.Version, d.Number, d.Trail)
}

func openingState(d sales.OpeningReceivable, err error) (documentState, error) {
	return openingReceivableState(d), err
}

func TestPostingNumbersAYearlyDocumentPerYearWithoutGapsWhateverItsMonth(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	doc := openingReceivable
	april := inStatusOn(t, in, doc, "POSTED", date(time.April, 1))
	march := inStatusOn(t, in, doc, "POSTED", date(time.March, 31))
	if april.Number != "SAP/2026/0001" || march.Number != "SAP/2026/0002" {
		t.Errorf("posted April then March as %s, %s; want SAP/2026/0001, SAP/2026/0002: one count for the year", april.Number, march.Number)
	}
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.April, 2))
	if invoice.Number != "INV/2026/04/0001" {
		t.Errorf("the Sales Invoice posted after them is %s, want INV/2026/04/0001: the two documents do not share a sequence", invoice.Number)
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
		want = append(want, doc.number(time.May, i+3))
	}
	slices.Sort(numbers)
	if !slices.Equal(numbers, want) {
		t.Errorf("%d posted at once are numbered %v, want %v", burst, numbers, want)
	}

	// A new year starts its own count again.
	in.FiscalYear(t, 2027)
	january := inStatusOn(t, in, doc, "POSTED", time.Date(2027, time.January, 5, 0, 0, 0, 0, time.UTC))
	if january.Number != "SAP/2027/0001" {
		t.Errorf("posted in January 2027 as %s, want SAP/2027/0001: the count restarts each year", january.Number)
	}
}

// Two documents posting one old invoice number of one Customer queue behind the Customer's lock,
// so the second finds the first's rows: exactly one posts, whatever the order (GLOSSARY: Opening
// Receivable).
func TestTwoOpeningReceivablesPostingTheSameOldInvoiceNumberOfOneCustomerPostExactlyOne(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	doc := openingReceivable
	var submitted [2]documentState
	for i := range submitted {
		draft, err := in.Sales.OpeningReceivables().Create(ctx, in.By(), in.openingDraft(date(time.March, 15), "FP-1"))
		if err != nil {
			t.Fatalf("create opening receivable %d: %v", i, err)
		}
		if submitted[i], err = openingState(in.Sales.OpeningReceivables().Submit(ctx, in.By(), draft.ID, int(draft.Version))); err != nil {
			t.Fatalf("submit opening receivable %d: %v", i, err)
		}
	}
	post := func(s documentState) func() error {
		return func() error { return in.Finance.PostDocument(ctx, in.By(), ref(doc, s.ID, s.Version)) }
	}

	// The first stops just before writing its document, its check done and its locks taken; the
	// second then posts the same old invoice number of the same Customer. It must wait for the
	// first rather than check beside it, or both would find the number free.
	r := race(t, in, doc.table, post(submitted[0]), post(submitted[1]))

	r.heldBack(t, "posting the first document", "posting the second")
	if r.action != nil {
		t.Errorf("the first document was refused: %v", r.action)
	}
	if got := rejectedFields(t, r.contender); !slices.Equal(got, []string{"lines.0.invoice_number "}) {
		t.Errorf("the second document was refused for %v, want the old invoice number alone", got)
	}
	if first := doc.read(t, in, submitted[0].ID); first.Status != "POSTED" || first.Number != doc.number(time.March, 1) {
		t.Errorf("the first document is %+v, want POSTED as SAP/2026/0001", first)
	}
	if second := doc.read(t, in, submitted[1].ID); second.Status != "SUBMITTED" || second.Number != "" {
		t.Errorf("the second document is refused, yet it is %+v", second)
	}
}

func TestAnOpeningReceivableDoesNotPostOverACustomerDeactivatedAfterSubmit(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	doc := openingReceivable
	submitted := inStatus(t, in, doc, "SUBMITTED")
	in.setCustomerActive(t, in.Customer, false)

	err := post(in)(ref(doc, submitted.ID, submitted.Version))

	if _, ok := errors.AsType[*finance.PostingRejectedError](err); !ok {
		t.Errorf("post for an inactive Customer: %v, want a rejection", err)
	}
}
