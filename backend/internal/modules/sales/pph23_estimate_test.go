package sales

import (
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func TestTheEstimatedPPh23OfLinesIsTheRateOfEachTaxCodeOnWhatCreditNotesLeftOfTheLineRoundedLineByLine(t *testing.T) {
	currency, err := finance.CurrencyOf("IDR")
	if err != nil {
		t.Fatal(err)
	}
	pph23 := &finance.TaxRule{DPPNumerator: 11, DPPDenominator: 12, PPNRate: decimal.RequireFromString("0.12"), PPh23Rate: decimal.RequireFromString("0.02")}
	amount := decimal.RequireFromString
	lines := []pph23Line{
		{Rule: pph23, Amount: amount("12000000"), Cancelled: amount("6000000")}, // 2% of 6.000.000 = 120.000
		{Rule: pph23, Amount: amount("100001")},                                 // 2000,02 is 2000 whole rupiah
		{Rule: pph23, Amount: amount("25")},                                     // 0,5 rounds up to 1
		{Rule: nil, Amount: amount("250000")},                                   // no Tax Code: nothing
		{Rule: pph23, Amount: amount("500000"), Cancelled: amount("500000")},    // all cancelled: nothing
	}
	if got, want := estimatedPPh23Of(lines, currency), amount("122001"); !got.Equal(want) {
		t.Errorf("estimated PPh 23 = %s, want %s", got, want)
	}
}
