package finance

import (
	"fmt"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// PricingLine is what a document line is priced from: what the User typed and the rule of the
// Tax Code it names.
type PricingLine struct {
	Quantity  decimal.Decimal
	UnitPrice decimal.Decimal
	// Tax is nil for a line that bears no PPN, e.g. a reimbursement (ADR 0004).
	Tax *TaxRule
}

// PricedLine is a line's amount, DPP Nilai Lain and PPN, each rounded once to the currency's
// minor unit. A stored line is read back as one to total it.
type PricedLine struct {
	Amount decimal.Decimal
	DPP    decimal.Decimal
	PPN    decimal.Decimal
}

// DocumentTotals is what a document's header carries and its journal posts: Subtotal Σ Amount,
// TotalDPP Σ DPP, TotalPPN Σ PPN, and Total Subtotal + TotalPPN.
type DocumentTotals struct {
	Subtotal decimal.Decimal
	TotalDPP decimal.Decimal
	TotalPPN decimal.Decimal
	Total    decimal.Decimal
}

// PricedLines is the outcome of PriceLines: one PricedLine per line given, in order, even
// those with a violation, and the totals of them all.
type PricedLines struct {
	Lines  []PricedLine
	Totals DocumentTotals
	// Violations name each line field no document may hold, as "lines.<index>.<field>", in
	// line order.
	Violations []core.FieldError
	// byLine holds the same violations per line index, so a caller can report them among its
	// own checks of each line.
	byLine [][]core.FieldError
}

// LineViolations are the Violations of the line at index i.
func (p PricedLines) LineViolations(i int) []core.FieldError {
	return p.byLine[i]
}

// PriceLines prices each line in currency: Amount is Quantity × UnitPrice, DPP Nilai Lain is
// Amount × the Tax Code's fraction, and PPN is DPP × its rate, each rounded half-up once
// (ADR 0011), as in Coretax. Totals sum the rounded lines, never round a sum.
func PriceLines(lines []PricingLine, currency Currency) PricedLines {
	minorUnit := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
	out := PricedLines{Lines: make([]PricedLine, 0, len(lines)), byLine: make([][]core.FieldError, len(lines))}
	for i, l := range lines {
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		var violations []core.FieldError
		if !l.Quantity.IsPositive() {
			violations = append(violations, core.FieldError{Field: at("quantity"), Message: "harus lebih dari 0"})
		}
		priced := PricedLine{Amount: l.Quantity.Mul(l.UnitPrice).Round(minorUnit)}
		switch {
		case l.UnitPrice.IsNegative():
			violations = append(violations, core.FieldError{Field: at("unit_price"), Message: "tidak boleh negatif"})
		case core.IsAmountTooLarge(priced.Amount):
			violations = append(violations, core.FieldError{Field: at("unit_price"), Message: "Jumlah baris (kuantitas × harga satuan) terlalu besar"})
		}
		if l.Tax != nil {
			priced.DPP, priced.PPN = l.Tax.apply(priced.Amount, minorUnit)
		}
		out.Lines = append(out.Lines, priced)
		out.byLine[i] = violations
		out.Violations = append(out.Violations, violations...)
	}
	out.Totals = TotalsOf(out.Lines)
	return out
}

// TotalsOf sums lines, priced now or read back as stored, into the totals of their document.
func TotalsOf(lines []PricedLine) DocumentTotals {
	var t DocumentTotals
	for _, l := range lines {
		t.Subtotal = t.Subtotal.Add(l.Amount)
		t.TotalDPP = t.TotalDPP.Add(l.DPP)
		t.TotalPPN = t.TotalPPN.Add(l.PPN)
	}
	t.Total = t.Subtotal.Add(t.TotalPPN)
	return t
}

// apply works out the DPP Nilai Lain and PPN of a line worth amount. The fraction multiplies
// before it divides, so DPP 11/12 is exact before its one rounding (ADR 0011).
func (r TaxRule) apply(amount decimal.Decimal, minorUnit int32) (dpp, ppn decimal.Decimal) {
	dpp = amount.Mul(decimal.NewFromInt32(r.DPPNumerator)).DivRound(decimal.NewFromInt32(r.DPPDenominator), minorUnit)
	return dpp, dpp.Mul(r.PPNRate).Round(minorUnit)
}
