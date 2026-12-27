package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// discounts renders items as "number discount" so the discounts offered on several invoices compare at once.
func discounts(items []openInvoice) string {
	var out strings.Builder
	for _, i := range items {
		out.WriteString(i.Number + " " + i.Discount + "; ")
	}
	return out.String()
}

// postedInvoiceOnTwoTen posts an invoice of 12.000.000 plus PPN (owing 13.320.000) dated date, on a
// 2/10 Net 30 term the Customer holds when it is submitted.
func (w world) postedInvoiceOnTwoTen(t *testing.T, date string) submittedInvoice {
	t.Helper()
	twoTen := createPaymentTerm(t, w.served, earlyPayTerm("2/10 Net 30", 30, "2", 10))
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+w.sinar.ID, customerChange(currentCustomer(t, w, w.sinar.ID), map[string]any{"payment_term_id": twoTen.ID}))
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody(date, "2026-12-31", invoiceLine(w.jasa, "1", "12000000", &w.ppn))))
	return decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func TestAnOpenInvoiceOffersItsFrozenEarlyPaymentDiscountOnlyWithinTheDiscountDays(t *testing.T) {
	w := newWorld(t)
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "3000000", "0"))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")
	number := valueOf(invoice.Number)
	if got := w.openInvoices(t, w.sinar, "2026-03-31")[0]; got.Number != "FP/2025/0117" || got.ID != old.Lines[0].ID {
		t.Fatalf("first open invoice = %+v, want the old invoice first", got)
	}

	// 2% of the 13.320.000 the invoice owes, until 10 days after 2026-03-10, that day included; the old invoice never discounts.
	for _, tc := range []struct{ date, want string }{
		{"2026-03-10", "FP/2025/0117 0; " + number + " 266400; "},
		{"2026-03-20", "FP/2025/0117 0; " + number + " 266400; "},
		{"2026-03-21", "FP/2025/0117 0; " + number + " 0; "},
		{"2026-03-31", "FP/2025/0117 0; " + number + " 0; "},
	} {
		if got := discounts(w.openInvoices(t, w.sinar, tc.date)); got != tc.want {
			t.Errorf("discounts on %s = %q, want %q", tc.date, got, tc.want)
		}
	}
}

// withDiscount is allocation a with the early payment discount the Customer took besides its cash.
func withDiscount(a map[string]any, discount string) map[string]any {
	a["discount"] = discount
	return a
}

func TestACustomerPaymentJournalsItsEarlyPaymentDiscountToSalesDiscountAndLeavesThePPNAlone(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")
	// The invoice owes 13.320.000 with its PPN; the discount offered is the 2% of all of it, the PPN included.
	offered := w.openInvoices(t, w.sinar, "2026-03-15")[0]
	if offered.Outstanding != "13320000" || offered.Discount != "266400" {
		t.Fatalf("open invoice = %+v, want 13320000 owing with 266400 of discount", offered)
	}

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "13053600",
		withDiscount(invoiceAllocation(invoice, "13053600"), offered.Discount))))
	if a := draft.Allocations[0]; a.Cash != "13053600" || a.Discount != "266400" || a.Settled != "13320000" {
		t.Fatalf("allocation = %+v, want 13053600 cash and 266400 discount settling 13320000", a)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	// The discount comes off what the Customer owes, with no line on PPN Keluaran (2101): a cash discount after the invoice leaves its DPP as it was.
	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1101 DEBIT IDR@1 13053600=13053600 - -; 4201 DEBIT IDR@1 266400=266400 - -; 1201 CREDIT IDR@1 13320000=13320000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	if got, want := w.invoiceSettlement(t, invoice).summary(), "0 PAID "+valueOf(posted.Number)+":13320000"; got != want {
		t.Errorf("settlement = %q, want %q: the discount settles the invoice as cash does", got, want)
	}
}

// The discount days only fill the form in: a cashier may still give a late Customer the discount.
func TestACustomerPaymentPostsAnEarlyPaymentDiscountGivenAfterTheDiscountDays(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")
	if offered := w.openInvoices(t, w.sinar, "2026-03-25")[0]; offered.Discount != "0" {
		t.Fatalf("open invoice = %+v, want no discount offered past the discount days", offered)
	}

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-25", "13053600",
		withDiscount(invoiceAllocation(invoice, "13053600"), "266400"))))
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if a := posted.Allocations[0]; a.Discount != "266400" || a.Settled != "13320000" {
		t.Errorf("allocation = %+v, want 266400 of discount settling 13320000", a)
	}
}

func TestACustomerPaymentMayChangeTheOfferedDiscountAndLeaveTheRestOfTheInvoiceOpen(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")

	first := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "5000000",
		withDiscount(invoiceAllocation(invoice, "5000000"), "100000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, first.ID, first.Version)

	// 13.320.000 less 5.100.000 leaves 8.220.000, of which the term still offers 2% (164.400) inside its days.
	open := w.openInvoices(t, w.sinar, "2026-03-20")
	if len(open) != 1 || open[0].Outstanding != "8220000" || open[0].Discount != "164400" {
		t.Errorf("open invoices = %+v, want one owing 8220000 offering 164400", open)
	}
}

func TestACustomerPaymentIsRefusedAnEarlyPaymentDiscountThatNoPaymentCouldTake(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")

	if got := customerPayments.create(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "1000",
		withDiscount(invoiceAllocation(invoice, "1000"), "-1"))).invalidFields(t); !slices.Equal(got, []string{"allocations.0.discount"}) {
		t.Errorf("invalid fields for a negative discount = %q, want allocations.0.discount", got)
	}
	// The discount is part of what the payment settles, so it counts against what the invoice owes.
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "13320000",
		withDiscount(invoiceAllocation(invoice, "13320000"), "1"))))
	problem := customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	if len(problem.fields) != 1 || !strings.HasPrefix(problem.fields[0], "allocations.0.cash ") {
		t.Errorf("fields = %v, want only the allocation reported as settling more than the invoice owes", problem.fields)
	}
}

func TestACustomerPaymentWithADiscountNeedsSalesDiscountMappedBeforeItCanBePosted(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingSalesDiscount))
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	invoice := w.postedInvoiceOnTwoTen(t, "2026-03-10")
	plain := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "400000", invoiceAllocation(invoice, "400000"))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, plain.ID, plain.Version)
	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-15", "500000",
		withDiscount(invoiceAllocation(invoice, "500000"), "100000"))))

	res := customerPayments.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	if problem := res.postingProblem(t); !slices.Equal(problem.fields, []string{"account_mappings.SALES_DISCOUNT ACCOUNT_MAPPING_MISSING"}) {
		t.Errorf("fields = %v, want SALES_DISCOUNT reported missing; body %s", problem.fields, res.body)
	}
}

func TestSalesDiscountMapsToAnActiveRevenueOrExpenseAccountThatNeedsNoCostCenter(t *testing.T) {
	w := newWorld(t, apptest.Unmapped(finance.AccountMappingSalesDiscount))
	mapping := mappingOf(t, listAccountMappings(t, w.srv.URL, w.admin), "SALES_DISCOUNT")
	if mapping.Account != nil || mapping.Version != 0 {
		t.Fatalf("mapping = %+v, want SALES_DISCOUNT unmapped", mapping)
	}
	// Whether the discount reads as less revenue or as an expense is the client's choice of Account and Report Line;
	// the world's Kas, PPN Keluaran and Beban Sewa (which requires a Cost Center) are none of them.
	if got := refCodes(mapping.Candidates); got != "4101 4201 4301 6101 " {
		t.Errorf("candidates = %q, want 4101 4201 4301 6101 ", got)
	}
	for _, refused := range []account{w.cash, w.outputVAT, w.rent} {
		if res := mapAccount(t, w.srv.URL, w.admin, "SALES_DISCOUNT", refused.ID, 0); res.status != http.StatusUnprocessableEntity {
			t.Errorf("map to %s: status %d body %s, want 422", refused.Code, res.status, res.body)
		}
	}
	// A revenue Account maps first; moving the mapping to an expense Account (version 1) is as welcome.
	if res := mapAccount(t, w.srv.URL, w.admin, "SALES_DISCOUNT", w.revenue.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map to %s: status %d body %s, want 200", w.revenue.Code, res.status, res.body)
	}
	if res := mapAccount(t, w.srv.URL, w.admin, "SALES_DISCOUNT", w.salaries.ID, 1); res.status != http.StatusOK {
		t.Errorf("map to %s: status %d body %s, want 200", w.salaries.Code, res.status, res.body)
	}
}
