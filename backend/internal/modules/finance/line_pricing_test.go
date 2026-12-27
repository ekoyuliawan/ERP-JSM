package finance_test

import (
	"encoding/json"
	"os"
	"slices"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// taxVectors is api/tax-vectors.json, the worked examples the frontend tax preview is tested
// against too.
type taxVectors struct {
	CurrencyCode string `json:"currency_code"`
	MinorUnit    int    `json:"minor_unit"`
	Rules        map[string]struct {
		DPPNumerator   int32           `json:"dpp_numerator"`
		DPPDenominator int32           `json:"dpp_denominator"`
		PPNRate        decimal.Decimal `json:"ppn_rate"`
		PPh23Rate      decimal.Decimal `json:"pph23_rate"`
	} `json:"rules"`
	Lines []struct {
		Name string `json:"name"`
		vectorLine
		Amount decimal.Decimal `json:"amount"`
		DPP    decimal.Decimal `json:"dpp"`
		PPN    decimal.Decimal `json:"ppn"`
		PPh23  decimal.Decimal `json:"pph23"`
	} `json:"lines"`
	Documents []struct {
		Name           string          `json:"name"`
		Lines          []vectorLine    `json:"lines"`
		Subtotal       decimal.Decimal `json:"subtotal"`
		TotalDPP       decimal.Decimal `json:"total_dpp"`
		TotalPPN       decimal.Decimal `json:"total_ppn"`
		Total          decimal.Decimal `json:"total"`
		EstimatedPPh23 decimal.Decimal `json:"estimated_pph23"`
	} `json:"documents"`
}

type vectorLine struct {
	Quantity  decimal.Decimal `json:"quantity"`
	UnitPrice decimal.Decimal `json:"unit_price"`
	// Rule names an entry of rules, or is nil for a line with no Tax Code.
	Rule *string `json:"rule"`
	// WithoutNPWP is a line withheld from a payee without NPWP.
	WithoutNPWP bool `json:"without_npwp"`
}

func readTaxVectors(t *testing.T) taxVectors {
	t.Helper()
	raw, err := os.ReadFile("../../../../api/tax-vectors.json")
	if err != nil {
		t.Fatalf("read tax vectors: %v", err)
	}
	var v taxVectors
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatalf("decode tax vectors: %v", err)
	}
	return v
}

func (v taxVectors) pricing(t *testing.T, l vectorLine) finance.PricingLine {
	t.Helper()
	line := finance.PricingLine{Quantity: l.Quantity, UnitPrice: l.UnitPrice}
	if l.Rule != nil {
		rule, ok := v.Rules[*l.Rule]
		if !ok {
			t.Fatalf("tax vectors name rule %q, which they do not define", *l.Rule)
		}
		tax := finance.TaxRule{DPPNumerator: rule.DPPNumerator, DPPDenominator: rule.DPPDenominator, PPNRate: rule.PPNRate, PPh23Rate: rule.PPh23Rate}
		tax = tax.ForPayee(!l.WithoutNPWP)
		line.Tax = &tax
	}
	return line
}

func (v taxVectors) currency() finance.Currency {
	return finance.Currency{Code: v.CurrencyCode, MinorUnit: v.MinorUnit}
}

func TestEachLineIsPricedAsTheSharedTaxVectorsWorkItOut(t *testing.T) {
	v := readTaxVectors(t)
	for _, tt := range v.Lines {
		t.Run(tt.Name, func(t *testing.T) {
			priced := finance.PriceLines([]finance.PricingLine{v.pricing(t, tt.vectorLine)}, v.currency())

			if len(priced.Violations) > 0 {
				t.Fatalf("violations = %v, want none", priced.Violations)
			}
			got := priced.Lines[0]
			if !got.Amount.Equal(tt.Amount) || !got.DPP.Equal(tt.DPP) || !got.PPN.Equal(tt.PPN) || !got.PPh23.Equal(tt.PPh23) {
				t.Errorf("line = %s DPP %s PPN %s PPh23 %s, want %s DPP %s PPN %s PPh23 %s",
					got.Amount, got.DPP, got.PPN, got.PPh23, tt.Amount, tt.DPP, tt.PPN, tt.PPh23)
			}
		})
	}
}

func TestADocumentTotalsItsRoundedLinesAsTheSharedTaxVectorsWorkItOut(t *testing.T) {
	v := readTaxVectors(t)
	for _, tt := range v.Documents {
		t.Run(tt.Name, func(t *testing.T) {
			var lines []finance.PricingLine
			for _, l := range tt.Lines {
				lines = append(lines, v.pricing(t, l))
			}

			priced := finance.PriceLines(lines, v.currency())

			want := finance.DocumentTotals{Subtotal: tt.Subtotal, TotalDPP: tt.TotalDPP, TotalPPN: tt.TotalPPN, Total: tt.Total, EstimatedPPh23: tt.EstimatedPPh23}
			if !totalsEqual(priced.Totals, want) {
				t.Errorf("priced totals = %+v, want %+v", priced.Totals, want)
			}
			// Lines read back as stored total the same way the draft that saved them did.
			if got := finance.TotalsOf(priced.Lines); !totalsEqual(got, want) {
				t.Errorf("totals of stored lines = %+v, want %+v", got, want)
			}
		})
	}
}

// Whole-rupiah tax is a rule of the rupiah (PER-11/PJ/2025 Pasal 129), not of the ledger.
func TestDPPAndPPNInAnotherCurrencyRoundToItsMinorUnit(t *testing.T) {
	ppn12 := &finance.TaxRule{DPPNumerator: 11, DPPDenominator: 12, PPNRate: decimal.RequireFromString("0.12")}

	priced := finance.PriceLines([]finance.PricingLine{
		{Quantity: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(100001), Tax: ppn12},
	}, finance.Currency{Code: "USD", MinorUnit: 2})

	got := priced.Lines[0]
	if !got.DPP.Equal(decimal.RequireFromString("91667.58")) || !got.PPN.Equal(decimal.RequireFromString("11000.11")) {
		t.Errorf("DPP %s PPN %s, want 91667.58 and 11000.11", got.DPP, got.PPN)
	}
}

func totalsEqual(a, b finance.DocumentTotals) bool {
	return a.Subtotal.Equal(b.Subtotal) && a.TotalDPP.Equal(b.TotalDPP) && a.TotalPPN.Equal(b.TotalPPN) && a.Total.Equal(b.Total) && a.EstimatedPPh23.Equal(b.EstimatedPPh23)
}

func TestALineIsRejectedOnItsOwnFieldsForAQuantityOrPriceNoLineMayHold(t *testing.T) {
	ppn12 := &finance.TaxRule{DPPNumerator: 11, DPPDenominator: 12, PPNRate: decimal.RequireFromString("0.12")}
	price := func(quantity, unitPrice string) finance.PricingLine {
		return finance.PricingLine{Quantity: decimal.RequireFromString(quantity), UnitPrice: decimal.RequireFromString(unitPrice), Tax: ppn12}
	}

	priced := finance.PriceLines([]finance.PricingLine{
		price("1", "1000"),
		price("0", "-1"),
		price("-2", "1000"),
		// 1.000.000 × 100.000.000.000 is beyond what an amount may hold.
		price("1000000", "100000000000"),
	}, finance.Currency{Code: "IDR", MinorUnit: 2})

	want := []core.FieldError{
		{Field: "lines.1.quantity", Message: "harus lebih dari 0"},
		{Field: "lines.1.unit_price", Message: "tidak boleh negatif"},
		{Field: "lines.2.quantity", Message: "harus lebih dari 0"},
		{Field: "lines.3.unit_price", Message: "Jumlah baris (kuantitas × harga satuan) terlalu besar"},
	}
	if !slices.Equal(priced.Violations, want) {
		t.Errorf("violations = %v\nwant %v", priced.Violations, want)
	}
	if got := priced.LineViolations(1); !slices.Equal(got, want[:2]) {
		t.Errorf("violations of line 1 = %v, want %v", got, want[:2])
	}
	if got := priced.LineViolations(0); len(got) != 0 {
		t.Errorf("violations of line 0 = %v, want none", got)
	}
	if len(priced.Lines) != 4 {
		t.Errorf("priced %d lines, want every line priced so the caller can still read it", len(priced.Lines))
	}
}
