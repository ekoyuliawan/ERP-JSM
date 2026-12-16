package httpserver

import "github.com/shopspring/decimal"

// The HTTP seam parses amounts too, and must answer a bad one with an error, not a panic.
func mustParse(s string) decimal.Decimal {
	// want: forbidigo
	return decimal.RequireFromString(s)
}

var _ = mustParse
