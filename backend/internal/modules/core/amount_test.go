package core

import (
	"testing"

	"github.com/shopspring/decimal"
)

func TestFormatAmountWritesMoneyAsTheScreensDo(t *testing.T) {
	for _, c := range []struct {
		amount    string
		minorUnit int
		want      string
	}{
		{"1200000", 2, "1.200.000,00"},
		{"1200000.5", 2, "1.200.000,50"},
		{"-1000000", 2, "-1.000.000,00"},
		{"0", 2, "0,00"},
		{"999", 0, "999"},
		{"1000.125", 2, "1.000,125"},
		{"9999999999999999.9999", 2, "9.999.999.999.999.999,9999"},
	} {
		if got := FormatAmount(decimal.RequireFromString(c.amount), c.minorUnit); got != c.want {
			t.Errorf("FormatAmount(%s, %d) = %q, want %q", c.amount, c.minorUnit, got, c.want)
		}
	}
}
