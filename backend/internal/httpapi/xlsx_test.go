package httpapi

import (
	"errors"
	"strings"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

func TestMoneyIsWrittenExactlyOrNotAtAll(t *testing.T) {
	sheet := &reportSheet{money: 7, currency: finance.Currency{Code: "IDR", MinorUnit: 2}}
	for _, tc := range []struct {
		amount string
		fits   bool
	}{
		{"0", true},
		{"0.1", true},
		{"12500000.5", true},
		{"-1000000.25", true},
		{"99999999999.9999", true},       // 15 digits
		{"12345678901234.56", false},     // 16 digits: excelize would write 15
		{"9999999999999999.9999", false}, // NUMERIC(20,4) at its widest
	} {
		d := decimal.RequireFromString(tc.amount)
		cell, err := sheet.moneyCell(d)
		var invalid *core.ValidationError
		switch {
		case tc.fits && err != nil:
			t.Errorf("%s: %v, want written", tc.amount, err)
		case tc.fits && cell.StyleID != 7:
			t.Errorf("%s: style %d, want the money format", tc.amount, cell.StyleID)
		case !tc.fits && !errors.As(err, &invalid):
			t.Errorf("%s: error %v, want refused as invalid", tc.amount, err)
		case !tc.fits && !strings.HasPrefix(invalid.Fields[0].Message, "nilai "+sheet.currency.Format(d)+" "):
			t.Errorf("%s: message %q, want the value written as money", tc.amount, invalid.Fields[0].Message)
		}
	}
}
