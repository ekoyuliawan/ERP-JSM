package core

import (
	"fmt"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

// The limits every module's documents keep on their texts and lines, so a Sales Invoice
// holds what a Manual Journal holds, and the masters keep on their names and addresses, so
// a long one does not break lists and printed documents.
const (
	MaxDocumentLines = 500
	// MaxLongText bounds descriptions, memos, notes and billing addresses; MaxShortText
	// bounds master names and references quoted from another party's document, e.g. a
	// Customer's PO number.
	MaxLongText  = 500
	MaxShortText = 100
)

// amountLimit is the first amount a NUMERIC(20,4) column cannot hold.
var amountLimit = decimal.New(1, 16)

// IsAmountTooLarge reports whether amount no longer fits the NUMERIC(20,4) columns every
// module stores amounts in.
func IsAmountTooLarge(amount decimal.Decimal) bool {
	return amount.GreaterThanOrEqual(amountLimit)
}

func AppendTooLong(fields []FieldError, field, value string, maxLength int) []FieldError {
	if utf8.RuneCountInString(value) > maxLength {
		return append(fields, FieldError{Field: field, Message: fmt.Sprintf("paling banyak %d karakter", maxLength)})
	}
	return fields
}
