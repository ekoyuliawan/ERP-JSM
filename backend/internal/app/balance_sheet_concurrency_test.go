package app_test

import (
	"context"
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

	done, wait := churnOverpayments(t, in, invoice, bank)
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
	wait()
}
