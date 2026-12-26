package sales

import (
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// pph23Line is a Sales Invoice line as its Customer's PPh 23 is estimated: what the line is worth and what
// POSTED Credit Notes cancelled of it.
type pph23Line struct {
	// Rule is the line's Tax Code, nil for a line without one (e.g. a reimbursement), which bears no PPh 23.
	Rule      *finance.TaxRule
	Amount    decimal.Decimal
	Cancelled decimal.Decimal
}

// estimatedPPh23Of is the Estimated PPh 23 of lines: each line's value that no POSTED Credit Note cancelled
// (Amount − Cancelled) at the PPh 23 rate of its Tax Code, rounded to the currency's TaxDecimals line by line,
// then added. The Sales Invoice and the Customer Payment both read the estimate from here, so what the invoice
// shows is what the payment fills in.
func estimatedPPh23Of(lines []pph23Line, currency finance.Currency) decimal.Decimal {
	estimate := decimal.Zero
	for _, l := range lines {
		if l.Rule != nil {
			estimate = estimate.Add(l.Rule.EstimatePPh23(l.Amount.Sub(l.Cancelled), currency))
		}
	}
	return estimate
}
