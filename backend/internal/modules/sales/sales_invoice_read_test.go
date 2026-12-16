package sales_test

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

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

func TestASalesInvoiceIsAlwaysReadWholeWhileItsLinesAreBeingRewritten(t *testing.T) {
	ctx := context.Background()
	pool := testdb.New(t)
	modules, err := app.New(pool, time.Now)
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
	by := session.User.ID
	revenueLine := finance.ReportLineCode("REVENUE")
	revenue, err := modules.Finance.CreateAccount(ctx, by, finance.NewAccount{
		Code: "4101", Name: "Pendapatan Jasa", Type: finance.AccountTypeRevenue, IsPostable: true, ReportLine: &revenueLine,
	})
	if err != nil {
		t.Fatalf("create revenue account: %v", err)
	}
	customer, err := modules.Sales.CreateCustomer(ctx, by, sales.NewCustomer{Code: "SINAR", CustomerFields: sales.CustomerFields{
		Name: "PT Sinar Jaya", BillingAddress: "Jl. Merdeka 1, Jakarta", PaymentTermDays: 30,
	}})
	if err != nil {
		t.Fatalf("create customer: %v", err)
	}
	item, err := modules.Sales.CreateItem(ctx, by, sales.NewItem{
		Code: "JASA", Name: "Jasa Konsultasi", Unit: "Jam",
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: revenue.ID},
	})
	if err != nil {
		t.Fatalf("create item: %v", err)
	}
	// Two drafts of one invoice: one line of 100.000, or three lines of 100.000 each.
	draftOf := func(lines int) sales.SalesInvoiceDraft {
		date := time.Date(2026, time.March, 10, 0, 0, 0, 0, time.UTC)
		d := sales.SalesInvoiceDraft{CustomerID: customer.ID, InvoiceDate: date, DueDate: date.AddDate(0, 0, 30)}
		for range lines {
			d.Lines = append(d.Lines, sales.SalesInvoiceLineInput{
				ItemID: item.ID, Description: "Konsultasi", Quantity: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(100000),
			})
		}
		return d
	}
	invoice, err := modules.Sales.CreateSalesInvoice(ctx, by, draftOf(1))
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
			saved, err := modules.Sales.UpdateSalesInvoice(ctx, by, invoice.ID, draftOf(1+2*(i%2)), version)
			if err != nil {
				t.Errorf("rewrite the invoice: %v", err)
				return
			}
			version = int(saved.Version)
		}
	})

	for range 300 {
		read, err := modules.Sales.SalesInvoice(ctx, invoice.ID)
		if err != nil {
			t.Errorf("read the invoice: %v", err)
			break
		}
		var sum decimal.Decimal
		for _, l := range read.Lines {
			sum = sum.Add(l.Amount).Add(l.PPNAmount)
		}
		if !read.Total.Equal(sum) {
			t.Errorf("read a Total of %s over lines summing to %s, want the header and lines of one save", read.Total, sum)
			break
		}
	}
	close(stop)
	wg.Wait()
}
