package finance_test

import (
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// A Nota Kredit that became Kredit Pelanggan in full took nothing off its invoice, so its Void is
// not what stands in the way, however late it is.
func TestARefusalDoesNotNameAVoidedDocumentThatTookNothingOff(t *testing.T) {
	day := func(month time.Month, d int) time.Time { return time.Date(2026, month, d, 0, 0, 0, 0, time.UTC) }
	paymentVoided, noteVoided := day(time.April, 20), day(time.April, 30)
	take := finance.PendingReduction{
		Owing: "faktur INV-1", Owed: decimal.NewFromInt(1000), Amount: decimal.NewFromInt(1000),
		Reductions: []finance.Reduction{
			{Kind: "Penerimaan Pelanggan", Number: "A", Date: day(time.March, 15), VoidDate: &paymentVoided, Amount: decimal.NewFromInt(1000)},
			{Kind: "Nota Kredit", Number: "NK", Date: day(time.March, 16), VoidDate: &noteVoided},
		},
	}

	violation, _ := finance.BackdatedViolation("tanggal penerimaan", day(time.April, 1), []finance.PendingReduction{take})

	want := "tanggal penerimaan 2026-04-01 membuat sisa faktur INV-1 minus, karena Penerimaan Pelanggan A baru dibatalkan 2026-04-20; " +
		"pakai tanggal 2026-04-20 atau sesudahnya"
	if violation.Message != want {
		t.Errorf("message = %q, want %q", violation.Message, want)
	}
}

// A bill already paid twice over some days, as data from before #460 may be: a document that takes
// nothing off it lowers no day, so it is not refused for them.
func TestADocumentThatTakesNothingOffIsNotRefusedForDaysAlreadyBelowZero(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2026, time.April, d, 0, 0, 0, 0, time.UTC) }
	voided := day(20)
	take := finance.PendingReduction{
		Owing: "faktur INV-1", Owed: decimal.NewFromInt(1000),
		Reductions: []finance.Reduction{
			{Number: "A", Date: day(1), VoidDate: &voided, Amount: decimal.NewFromInt(1000)},
			{Number: "B", Date: day(2), Amount: decimal.NewFromInt(1000)},
		},
	}

	if violation, found := finance.BackdatedViolation("tanggal Nota Kredit", day(3), []finance.PendingReduction{take}); found {
		t.Errorf("refused: %s", violation.Message)
	}
}
