package sales_test

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

func TestASalesInvoiceIsAlwaysReadWholeWhileItsLinesAreBeingRewritten(t *testing.T) {
	ctx := context.Background()
	w := apptest.New(t)
	// Two drafts of one invoice: one line of 100.000, or three lines of 100.000 each.
	draftOf := func(lines int) sales.SalesInvoiceDraft {
		date := time.Date(2026, time.March, 10, 0, 0, 0, 0, time.UTC)
		d := sales.SalesInvoiceDraft{CustomerID: w.Customer.ID, InvoiceDate: date, DueDate: date.AddDate(0, 0, 30)}
		for range lines {
			d.Lines = append(d.Lines, sales.SalesInvoiceLineInput{
				ItemID: w.Item.ID, Description: "Konsultasi", Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: decimal.NewNullDecimal(decimal.NewFromInt(100000)),
			})
		}
		return d
	}
	invoice, err := w.Sales.SalesInvoices().Create(ctx, w.By(), draftOf(1))
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}

	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		version := int(invoice.Version)
		for i := 0; ; i++ {
			select {
			case <-stop:
				return
			default:
			}
			saved, err := w.Sales.SalesInvoices().Update(ctx, w.By(), invoice.ID, draftOf(1+2*(i%2)), version)
			if err != nil {
				t.Errorf("rewrite the invoice: %v", err)
				return
			}
			version = int(saved.Version)
		}
	})

	for range 300 {
		read, err := w.Sales.SalesInvoices().Get(ctx, invoice.ID)
		if err != nil {
			t.Errorf("read the invoice: %v", err)
			break
		}
		var sum decimal.Decimal
		for _, l := range read.Lines {
			sum = sum.Add(l.Amount.Decimal).Add(l.PPNAmount.Decimal)
		}
		if !read.Total.Equal(sum) {
			t.Errorf("read a Total of %s over lines summing to %s, want the header and lines of one save", read.Total, sum)
			break
		}
	}
	close(stop)
	wg.Wait()
}
