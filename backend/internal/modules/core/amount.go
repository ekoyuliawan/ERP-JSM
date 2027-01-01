package core

import (
	"strings"

	"github.com/shopspring/decimal"
)

// FormatAmount is amount of money as a message to a User writes it, as the screens do (id-ID), e.g.
// "1.200.000,50": at least minorUnit decimals, and more where amount has them, so it is never rounded.
func FormatAmount(amount decimal.Decimal, minorUnit int) string {
	whole, fraction, _ := strings.Cut(amount.Abs().String(), ".")
	if len(fraction) < minorUnit {
		fraction += strings.Repeat("0", minorUnit-len(fraction))
	}
	var b strings.Builder
	if amount.IsNegative() {
		b.WriteByte('-')
	}
	for i, digit := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(digit)
	}
	if fraction != "" {
		b.WriteString("," + fraction)
	}
	return b.String()
}
