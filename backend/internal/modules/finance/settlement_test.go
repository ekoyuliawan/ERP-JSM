package finance_test

import (
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// A bill already paid twice over some days, as data from before #460 may be: a document that takes
// nothing off it lowers no day, so it is not refused for them.
func TestADocumentThatTakesNothingOffIsNotRefusedForDaysAlreadyBelowZero(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2026, time.April, d, 0, 0, 0, 0, time.UTC) }
	voided := day(20)
	take := finance.NewReduction{
		Owing: "faktur INV-1", Owed: decimal.NewFromInt(1000),
		Reductions: []finance.Reduction{
			{Number: "A", Date: day(1), VoidDate: &voided, Amount: decimal.NewFromInt(1000)},
			{Number: "B", Date: day(2), Amount: decimal.NewFromInt(1000)},
		},
	}

	if violation, found := finance.BackdatedViolation("tanggal Nota Kredit", day(3), []finance.NewReduction{take}); found {
		t.Errorf("refused: %s", violation.Message)
	}
}
