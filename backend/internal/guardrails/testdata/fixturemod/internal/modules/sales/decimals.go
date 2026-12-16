package sales

import "github.com/shopspring/decimal"

// A panicking parser turns a bad value into a crash; parse with an error instead.
func mustParse(s string) decimal.Decimal {
	// want: forbidigo
	return decimal.RequireFromString(s)
}

func parse(s string) (decimal.Decimal, error) {
	return decimal.NewFromString(s)
}

var (
	_ = mustParse
	_ = parse
)
