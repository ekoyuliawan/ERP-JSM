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

// DraftPricingLine is a line of a Draf, which may be saved before it is complete (ADR 0019).
type DraftPricingLine struct {
	Quantity  decimal.NullDecimal
	UnitPrice decimal.NullDecimal
	Tax       *TaxRule
	// Incomplete says the line lacks something it needs, so it is priced at nothing and is in no total.
	Incomplete bool
}

// PricedLine is a line's amount, rounded once to the currency's minor unit, and its DPP Nilai Lain
// and PPN, each rounded once to its TaxDecimals, with the PPh 23 its Customer may withhold. A stored line is read back as one to
// total it.
type PricedLine struct {
	Amount decimal.Decimal
	DPP    decimal.Decimal
	PPN    decimal.Decimal
	// PPh23 is an estimate, never part of what the document owes: the Customer decides what it
	// withholds.
	PPh23 decimal.Decimal
}

// DocumentTotals is what a document's header carries and its journal posts: Subtotal Σ Amount,
// TotalDPP Σ DPP, TotalPPN Σ PPN, and Total Subtotal + TotalPPN. EstimatedPPh23 is Σ PPh23 and
// is not in Total.
type DocumentTotals struct {
	Subtotal       decimal.Decimal
	TotalDPP       decimal.Decimal
	TotalPPN       decimal.Decimal
	Total          decimal.Decimal
	EstimatedPPh23 decimal.Decimal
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

// PriceLines prices each line in currency: Amount is Quantity × UnitPrice rounded to the minor
// unit, DPP Nilai Lain is Amount × the Tax Code's fraction (ADR 0011), and PPN is that DPP × its
// rate, both rounded half-up once to the currency's TaxDecimals. PPh23 is Amount × the Tax Code's
// PPh 23 rate, rounded once too. Totals sum the rounded lines, never round a sum.
func PriceLines(lines []PricingLine, currency Currency) PricedLines {
	drafts := make([]DraftPricingLine, 0, len(lines))
	for _, l := range lines {
		drafts = append(drafts, DraftPricingLine{Quantity: decimal.NewNullDecimal(l.Quantity), UnitPrice: decimal.NewNullDecimal(l.UnitPrice), Tax: l.Tax})
	}
	return PriceDraftLines(drafts, currency)
}

// PriceDraftLines prices lines as PriceLines does, where a line may be missing its quantity or price:
// that line, and any marked Incomplete, is priced at nothing and left out of the totals. What is
// filled in and wrong is a violation either way.
func PriceDraftLines(lines []DraftPricingLine, currency Currency) PricedLines {
	minorUnit := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
	out := PricedLines{Lines: make([]PricedLine, 0, len(lines)), byLine: make([][]core.FieldError, len(lines))}
	for i, l := range lines {
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		var violations []core.FieldError
		if l.Quantity.Valid && !l.Quantity.Decimal.IsPositive() {
			violations = append(violations, core.FieldError{Field: at("quantity"), Message: "harus lebih dari 0"})
		}
		known := l.Quantity.Valid && l.UnitPrice.Valid
		var amount decimal.Decimal
		if known {
			amount = l.Quantity.Decimal.Mul(l.UnitPrice.Decimal).Round(minorUnit)
		}
		switch {
		case l.UnitPrice.Valid && l.UnitPrice.Decimal.IsNegative():
			violations = append(violations, core.FieldError{Field: at("unit_price"), Message: "tidak boleh negatif"})
		case known && core.IsAmountTooLarge(amount):
			violations = append(violations, core.FieldError{Field: at("unit_price"), Message: "Jumlah baris (kuantitas × harga satuan) terlalu besar"})
		}
		var priced PricedLine
		if known && !l.Incomplete {
			priced.Amount = amount
		}
		if l.Tax != nil {
			priced.DPP, priced.PPN = l.Tax.apply(priced.Amount, currency.TaxDecimals())
			priced.PPh23 = l.Tax.EstimatePPh23(priced.Amount, currency)
		}
		out.Lines = append(out.Lines, priced)
		out.byLine[i] = violations
		out.Violations = append(out.Violations, violations...)
	}
	out.Totals = TotalsOf(out.Lines)
	return out
}

// Reversing is p as what reverses part of a booked line that still carries dppLeft and ppnLeft: never more DPP
// Nilai Lain or PPN than those, and all of both when p is the last part, so that parts rounded one by one add up
// to exactly what the line booked.
func (p PricedLine) Reversing(dppLeft, ppnLeft decimal.Decimal, last bool) PricedLine {
	dppLeft, ppnLeft = decimal.Max(dppLeft, decimal.Zero), decimal.Max(ppnLeft, decimal.Zero)
	if last {
		p.DPP, p.PPN = dppLeft, ppnLeft
		return p
	}
	p.DPP, p.PPN = decimal.Min(p.DPP, dppLeft), decimal.Min(p.PPN, ppnLeft)
	return p
}

// TotalsOf sums lines, priced now or read back as stored, into the totals of their document.
func TotalsOf(lines []PricedLine) DocumentTotals {
	var t DocumentTotals
	for _, l := range lines {
		t.Subtotal = t.Subtotal.Add(l.Amount)
		t.TotalDPP = t.TotalDPP.Add(l.DPP)
		t.TotalPPN = t.TotalPPN.Add(l.PPN)
		t.EstimatedPPh23 = t.EstimatedPPh23.Add(l.PPh23)
	}
	t.Total = t.Subtotal.Add(t.TotalPPN)
	return t
}

// ForPayee is the rule as it withholds PPh 23 from a payee: one without NPWP is withheld twice the
// rate (spec #436). Only AP Bills ask; a Customer withholds what it decides.
func (r TaxRule) ForPayee(hasNPWP bool) TaxRule {
	if !hasNPWP {
		r.PPh23Rate = r.PPh23Rate.Mul(decimal.NewFromInt(2))
	}
	return r
}

// apply works out the DPP Nilai Lain and PPN of a line worth amount. The fraction multiplies
// before it divides, so DPP 11/12 is exact before its one rounding (ADR 0011).
func (r TaxRule) apply(amount decimal.Decimal, decimals int32) (dpp, ppn decimal.Decimal) {
	dpp = amount.Mul(decimal.NewFromInt32(r.DPPNumerator)).DivRound(decimal.NewFromInt32(r.DPPDenominator), decimals)
	return dpp, dpp.Mul(r.PPNRate).Round(decimals)
}

// EstimatePPh23 is the PPh 23 a Customer may withhold from a line worth amount: amount × the
// PPh 23 rate, rounded half-up once to the currency's TaxDecimals. It is worked out on the line's value alone, never on its DPP
// Nilai Lain or its PPN, which a Customer does not withhold on.
func (r TaxRule) EstimatePPh23(amount decimal.Decimal, currency Currency) decimal.Decimal {
	return amount.Mul(r.PPh23Rate).Round(currency.TaxDecimals())
}
