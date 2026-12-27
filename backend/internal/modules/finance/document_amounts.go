package finance

import (
	"fmt"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// AmountFieldErrors is what refuses amount at field as an amount of a document: negative, finer
// than the currency's minor unit, or beyond what a number may hold.
func AmountFieldErrors(field string, amount decimal.Decimal, currency Currency) []core.FieldError {
	minor := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0-4.
	switch {
	case amount.IsNegative():
		return []core.FieldError{{Field: field, Message: "tidak boleh negatif"}}
	case !amount.Equal(amount.Truncate(minor)):
		return []core.FieldError{{Field: field, Message: fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)}}
	case core.IsAmountTooLarge(amount):
		return []core.FieldError{{Field: field, Message: "terlalu besar"}}
	}
	return nil
}
