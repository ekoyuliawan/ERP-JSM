package finance_test

import (
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func TestTaxRuleApply(t *testing.T) {
	ppn12DPP1112 := finance.TaxRule{DPPNumerator: 11, DPPDenominator: 12, PPNRate: decimal.RequireFromString("0.12")}
	ppn10Full := finance.TaxRule{DPPNumerator: 1, DPPDenominator: 1, PPNRate: decimal.RequireFromString("0.1")}

	tests := []struct {
		name    string
		rule    finance.TaxRule
		amount  string
		wantDPP string
		wantPPN string
	}{
		{"jasa 12 juta, DPP 11/12", ppn12DPP1112, "12000000", "11000000", "1320000"},
		{"DPP 11/12 tidak bulat", ppn12DPP1112, "100001", "91667.58", "11000.11"},
		// 0.916667 as a decimal ratio would give 916667000 and PPN 110000040 (ADR 0011).
		{"satu miliar tetap eksak", ppn12DPP1112, "1000000000", "916666666.67", "110000000"},
		{"DPP tepat di ,005 dibulatkan ke atas", ppn12DPP1112, "0.06", "0.06", "0.01"},
		{"PPN tepat di ,005 dibulatkan ke atas", ppn10Full, "0.05", "0.05", "0.01"},
		{"nilai nol", ppn12DPP1112, "0", "0", "0"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := tt.rule.Apply(decimal.RequireFromString(tt.amount), 2)
			if !got.DPP.Equal(decimal.RequireFromString(tt.wantDPP)) {
				t.Errorf("DPP = %s, want %s", got.DPP, tt.wantDPP)
			}
			if !got.PPN.Equal(decimal.RequireFromString(tt.wantPPN)) {
				t.Errorf("PPN = %s, want %s", got.PPN, tt.wantPPN)
			}
		})
	}
}
