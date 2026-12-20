package app_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// The Neraca reads the books and the receivables of every Customer in one snapshot: while a Penerimaan
// Pelanggan that overpays an invoice is posted and voided over and over, every reading balances and none
// fails for a subledger that differs from AR_TRADE, as it would if the Customers' receivables were read
// a moment before or after the ledger.
func TestTheBalanceSheetIsReadWholeWhilePaymentsArePostedAndVoided(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	asOf := date(time.March, 31)
	invoice := inStatusOn(t, in, salesInvoice, "POSTED", date(time.March, 10))
	bank := in.cashAccount(t)

	var wg sync.WaitGroup
	done := make(chan struct{})
	wg.Go(func() {
		defer close(done)
		for range 25 {
			// 1500 received settle the invoice (1000) and leave 500 of Kredit Pelanggan.
			draft := in.paymentDraft(bank.ID, date(time.March, 15), invoice.ID, decimal.NewFromInt(1000))
			draft.CashReceived = decimal.NewFromInt(1500)
			created, err := in.Sales.CreateCustomerPayment(ctx, in.By(), draft)
			if err != nil {
				t.Errorf("create customer payment: %v", err)
				return
			}
			for _, step := range []func(state documentState) error{
				func(s documentState) error { return submit(in)(ref(customerPayment, s.ID, s.Version)) },
				func(s documentState) error { return post(in)(ref(customerPayment, s.ID, s.Version)) },
				func(s documentState) error {
					return voidOn(in, date(time.March, 20))(ref(customerPayment, s.ID, s.Version))
				},
			} {
				if err := step(customerPayment.read(t, in, created.ID)); err != nil {
					t.Errorf("move the payment along: %v", err)
					return
				}
			}
		}
	})
	readings := 0
	for stop := false; !stop; {
		select {
		case <-done:
			stop = true
		default:
		}
		report, err := in.Finance.BalanceSheet(ctx, finance.BalanceSheetFilter{AsOf: asOf})
		if err != nil {
			t.Fatalf("read the balance sheet after %d readings: %v", readings, err)
		}
		readings++
		var assets, other decimal.Decimal
		for _, row := range report.Rows {
			switch row.Code {
			case "TOTAL_ASSETS":
				assets = row.Amount
			case "TOTAL_LIABILITIES_AND_EQUITY":
				other = row.Amount
			}
		}
		if !assets.Equal(other) {
			t.Fatalf("Total Aset %s, Total Liabilitas dan Ekuitas %s after %d readings: torn read", assets, other, readings)
		}
	}
	wg.Wait()
}
