package httpserver_test

import (
	"testing"

	"github.com/shopspring/decimal"
)

// withPPh23 is allocation a with pph23 withheld by the Customer besides its cash.
func withPPh23(a map[string]any, pph23 string) map[string]any {
	a["pph23_withheld"] = pph23
	return a
}

func TestACustomerPaymentJournalsThePPh23TheCustomerWithheldToPPh23Prepaid(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	invoice := w.postedPlainInvoice(t, "2026-03-10", "10000000")

	draft := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "9800000",
		withPPh23(invoiceAllocation(invoice, "9800000"), "200000"))))
	if a := draft.Allocations[0]; a.Cash != "9800000" || a.PPh23Withheld != "200000" || a.Settled != "10000000" {
		t.Fatalf("allocation = %+v, want 9800000 cash and 200000 PPh 23 settling 10000000", a)
	}
	posted := decodeInto[customerPayment](t, customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if got, want := entryLineSummary(posted.Trail.JournalEntry.Lines),
		"1101 DEBIT IDR@1 9800000=9800000 - -; 1301 DEBIT IDR@1 200000=200000 - -; 1201 CREDIT IDR@1 10000000=10000000 - -; "; got != want {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, want)
	}
	if got, want := w.invoiceSettlement(t, invoice).summary(), "0 PAID "+valueOf(posted.Number)+":10000000"; got != want {
		t.Errorf("settlement = %q, want %q: the PPh 23 settles the invoice as cash does", got, want)
	}
}

// estimates renders items as "number estimate" so the estimates of several invoices compare at once.
func estimates(items []openInvoice) string {
	out := ""
	for _, i := range items {
		out += i.Number + " " + i.EstimatedPPh23 + "; "
	}
	return out
}

func TestAnOpenInvoiceOffersWhatIsLeftOfItsEstimatedPPh23OnlyForACustomerThatWithholds(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	old := w.postedOldInvoices(t, openingLine(w.sinar, "FP/2025/0117", "2025-12-01", "2025-12-31", "3000000", "60000"))
	// 2% of 12.000.000 is 240.000, whatever the PPN adds to what the invoice owes.
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "12000000", &w.ppn))))
	invoice := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if got, want := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), "FP/2025/0117 0; "+valueOf(invoice.Number)+" 0; "; got != want {
		t.Errorf("estimates of a Customer that does not withhold = %q, want %q", got, want)
	}

	markWithholder(t, w, true)
	if got, want := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), "FP/2025/0117 60000; "+valueOf(invoice.Number)+" 240000; "; got != want {
		t.Errorf("estimates = %q, want %q", got, want)
	}

	// 100.000 withheld of a 240.000 estimate leaves 140.000; 70.000 of a 60.000 estimate leaves nothing, not -10.000.
	first := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", "2930000",
		withPPh23(invoiceAllocation(invoice, "1000000"), "100000"), withPPh23(paymentAllocation("OPENING_RECEIVABLE", old.Lines[0].ID, "1930000"), "70000"))))
	if got := w.openInvoices(t, w.sinar, "2026-03-31"); estimates(got) != "FP/2025/0117 60000; "+valueOf(invoice.Number)+" 240000; " {
		t.Errorf("estimates with the payment still a draft = %q, want them untouched", estimates(got))
	}
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, first.ID, first.Version)
	if got, want := estimates(w.openInvoices(t, w.sinar, "2026-03-31")), "FP/2025/0117 0; "+valueOf(invoice.Number)+" 140000; "; got != want {
		t.Errorf("estimates after the payment = %q, want %q", got, want)
	}
}

func TestAnOpenInvoiceNeverOffersMoreEstimatedPPh23ThanItStillOwes(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	markWithholder(t, w, true)
	// The estimate is 240.000, whatever the PPN adds to what the invoice owes.
	draft := decodeInto[salesInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09",
		invoiceLine(w.jasa, "1", "12000000", &w.ppn))))
	invoice := decodeInto[submittedInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	total, err := decimal.NewFromString(w.openInvoices(t, w.sinar, "2026-03-31")[0].Outstanding)
	if err != nil {
		t.Fatal(err)
	}

	// The Customer paid cash first, leaving 100.000 owed while all 240.000 of the estimate is untouched.
	cash := total.Sub(decimal.NewFromInt(100000)).String()
	payment := decodeInto[customerPayment](t, customerPayments.mustCreate(t, w.srv.URL, w.admin, paymentBody(w.sinar, bank, "2026-03-31", cash,
		invoiceAllocation(invoice, cash))))
	customerPayments.mustSubmitAndPost(t, w.srv.URL, w.admin, payment.ID, payment.Version)

	open := w.openInvoices(t, w.sinar, "2026-03-31")
	if len(open) != 1 || open[0].Outstanding != "100000" || open[0].EstimatedPPh23 != "100000" {
		t.Errorf("open invoices = %+v, want one owing 100000 with an estimate of 100000: never more than it owes", open)
	}
}
