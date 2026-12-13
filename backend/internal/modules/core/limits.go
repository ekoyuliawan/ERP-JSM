package core

import (
	"fmt"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

// The limits every module's documents keep on their texts and lines, so a Sales Invoice
// holds what a Manual Journal holds.
const (
	// MaxDocumentLines is the most lines one document may have.
	MaxDocumentLines = 500
	// MaxLongText bounds a description, memo or note.
	MaxLongText = 500
	// MaxShortText bounds a reference, e.g. one quoted from another party's document.
	MaxShortText = 100
)

// AmountLimit is the first amount a NUMERIC(20,4) column cannot hold.
var AmountLimit = decimal.New(1, 16)

// AppendTooLong adds a FieldError for field when value has more than maxLength characters.
func AppendTooLong(fields []FieldError, field, value string, maxLength int) []FieldError {
	if utf8.RuneCountInString(value) > maxLength {
		return append(fields, FieldError{Field: field, Message: fmt.Sprintf("paling banyak %d karakter", maxLength)})
	}
	return fields
}
