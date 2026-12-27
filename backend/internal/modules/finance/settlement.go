package finance

import (
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// SettlementStatus is how far payments have settled a posted document that is owed. It is worked
// out from what is left of it, never stored as a Document Status.
type SettlementStatus string

const (
	SettlementUnpaid  SettlementStatus = "UNPAID"
	SettlementPartial SettlementStatus = "PARTIAL"
	SettlementPaid    SettlementStatus = "PAID"
)

// SettlementStatusOf is the status of a document of which outstanding is left, settled saying
// whether anything has taken any of it off.
func SettlementStatusOf(outstanding decimal.Decimal, settled bool) SettlementStatus {
	switch {
	case !outstanding.IsPositive():
		return SettlementPaid
	case settled:
		return SettlementPartial
	}
	return SettlementUnpaid
}

// SettlingPayments is a kind of payment document, as the refusal of a Void of what it settled names it.
type SettlingPayments struct {
	// Field is where the refusal of a document still settled points.
	Field string
	// Kind names the payments; Settled stands between the document and their numbers, and UndoFirst
	// says what to do about them.
	Kind, Settled, UndoFirst string
}

// VoidedPayment is a payment that had settled a document and has itself been voided.
type VoidedPayment struct {
	Number   string
	VoidDate time.Time
}

// VoidViolations refuses a Void of the document what, dated voidDate: while the payments posted
// settle it, naming them, and when it is dated before the Void of any of voided, the payments voided
// after voidDate. The document's reversal would reach the ledger first and leave, on the days
// between, the payment's entry with no document for it to settle, so the control account would differ
// from what is owed on those days.
func (p SettlingPayments) VoidViolations(what string, posted []string, voided []VoidedPayment, voidDate time.Time) []PostingViolation {
	var violations []PostingViolation
	if len(posted) > 0 {
		violations = append(violations, PostingViolation{
			Code: PostingDocumentSettled, Field: p.Field,
			Message: what + " " + p.Settled + " " + p.Kind + " " + strings.Join(posted, ", ") + "; " + p.UndoFirst,
		})
	}
	if len(voided) > 0 {
		named := make([]string, 0, len(voided))
		for _, v := range voided {
			named = append(named, v.Number+" dibatalkan "+v.VoidDate.Format(time.DateOnly))
		}
		violations = append(violations, PostingViolation{
			Code: PostingDocumentSettled, Field: "void_date",
			Message: fmt.Sprintf("tanggal void %s %s lebih awal daripada void %s yang melunasinya (%s); pakai tanggal yang sama atau sesudahnya",
				what, voidDate.Format(time.DateOnly), p.Kind, strings.Join(named, ", ")),
		})
	}
	return violations
}

// EarlyPaymentDiscountOn is the early payment discount a bill or invoice gives, from the percent and
// days it froze off its Payment Term, on outstanding for a payment dated asOf: the percent, rounded half
// up to the minor unit, while asOf is no later than documentDate plus the days, and 0 after it and for a
// term without discount.
func EarlyPaymentDiscountOn(
	outstanding decimal.Decimal, percent decimal.NullDecimal, days pgtype.Int4, documentDate, asOf time.Time, currency Currency,
) decimal.Decimal {
	if !percent.Valid || !days.Valid || asOf.After(documentDate.AddDate(0, 0, int(days.Int32))) {
		return decimal.Zero
	}
	return outstanding.Mul(percent.Decimal).Div(hundred).Round(int32(currency.MinorUnit)) //nolint:gosec // ISO 4217 minor units are 0 to 4.
}
