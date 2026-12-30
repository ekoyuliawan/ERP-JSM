package app_test

import (
	"context"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// The discount of an open invoice is the percent of its frozen term of what it owes, rounded half
// up to the currency's cents, for a payment dated up to the invoice date plus the discount days.
func TestTheEarlyPaymentDiscountOfAnOpenInvoiceRoundsHalfUpAndEndsOnTheLastDiscountDay(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	onePercent := decimal.NewFromInt(1)
	days := 5
	term, err := in.Finance.CreatePaymentTerm(ctx, in.By(), finance.NewPaymentTerm{
		PaymentTermFields: finance.PaymentTermFields{Name: "1/5 Net 30", NetDays: 30, DiscountPercent: &onePercent, DiscountDays: &days},
	})
	if err != nil {
		t.Fatalf("create payment term: %v", err)
	}
	customer, err := in.Sales.CreateCustomer(ctx, in.By(), sales.NewCustomer{Code: "DISKON", CustomerFields: sales.CustomerFields{
		Name: "PT Diskon", NPWP: apptest.CustomerNPWP, NITKU: apptest.CustomerNITKU, BillingAddress: "Jl. Diskon 1", PaymentTermID: term.ID,
	}})
	if err != nil {
		t.Fatalf("create customer: %v", err)
	}
	// 1% of 100.50 is 1.005, which half up makes 1.01 (rounding half to even would make 1.00).
	invoice, err := in.Sales.SalesInvoices().Create(ctx, in.By(), sales.SalesInvoiceDraft{
		CustomerID: customer.ID, InvoiceDate: date(time.March, 10), DueDate: date(time.April, 9),
		Lines: []sales.SalesInvoiceLineInput{{ItemID: in.Item.ID, Description: "Konsultasi", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: decimal.NewNullDecimal(decimal.RequireFromString("100.50"))}},
	})
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	if invoice, err = in.Sales.SalesInvoices().Submit(ctx, in.By(), invoice.ID, int(invoice.Version)); err != nil {
		t.Fatalf("submit sales invoice: %v", err)
	}
	if _, err = in.Sales.SalesInvoices().Post(ctx, in.By(), invoice.ID, int(invoice.Version)); err != nil {
		t.Fatalf("post sales invoice: %v", err)
	}

	for _, tc := range []struct {
		asOf time.Time
		want string
	}{
		{date(time.March, 10), "1.01"},
		{date(time.March, 15), "1.01"},
		{date(time.March, 16), "0"},
	} {
		open, err := in.Sales.OpenInvoices(ctx, customer.ID, tc.asOf)
		if err != nil || len(open) != 1 {
			t.Fatalf("open invoices on %s = %v, %v, want one", tc.asOf.Format(time.DateOnly), open, err)
		}
		if got := open[0].Outstanding.String(); got != "100.5" {
			t.Fatalf("on %s the invoice owes %s, want 100.5", tc.asOf.Format(time.DateOnly), got)
		}
		if got := open[0].Discount.String(); got != tc.want {
			t.Errorf("on %s the invoice offers %s of discount, want %s", tc.asOf.Format(time.DateOnly), got, tc.want)
		}
	}
}
