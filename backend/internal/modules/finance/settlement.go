package finance

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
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

// VoidBlockers splits what reduces a document, or the rows of one, into what VoidViolations names for a
// Void dated voidDate: the numbers still POSTED, by number, and those voided after voidDate, by void date
// and number. A document that reduces several rows is named once, and one that took nothing off is named
// all the same.
func VoidBlockers(reductions []Reduction, voidDate time.Time) (posted []string, voided []VoidedPayment) {
	named := map[uuid.UUID]bool{}
	for _, r := range reductions {
		if named[r.DocumentID] {
			continue
		}
		named[r.DocumentID] = true
		switch {
		case r.VoidDate == nil:
			posted = append(posted, r.Number)
		case r.VoidDate.After(voidDate):
			voided = append(voided, VoidedPayment{Number: r.Number, VoidDate: *r.VoidDate})
		}
	}
	slices.Sort(posted)
	slices.SortFunc(voided, func(a, b VoidedPayment) int {
		return cmp.Or(a.VoidDate.Compare(b.VoidDate), strings.Compare(a.Number, b.Number))
	})
	return posted, voided
}

// Reduction is what a payment or Nota Kredit takes off a bill or invoice: from its date on and, once
// voided, only up to its void date, which the reversal carries.
type Reduction struct {
	// DocumentID is how VoidBlockers knows the rows of one document.
	DocumentID uuid.UUID
	// Kind and Number name the document, as a refusal does.
	Kind, Number string
	Date         time.Time
	// VoidDate is nil while the document is POSTED.
	VoidDate *time.Time
	Amount   decimal.Decimal
}

// standsOn says whether r reduces what is owed on day.
func (r Reduction) standsOn(day time.Time) bool {
	return !r.Date.After(day) && (r.VoidDate == nil || r.VoidDate.After(day))
}

// PostedTotal is what the documents still POSTED among reductions took off, whatever their dates.
func PostedTotal(reductions []Reduction) decimal.Decimal {
	total := decimal.Zero
	for _, r := range reductions {
		if r.VoidDate == nil {
			total = total.Add(r.Amount)
		}
	}
	return total
}

// PendingReduction is what a document being submitted or posted takes off one bill or invoice.
type PendingReduction struct {
	// Owing names the bill or invoice, as "tagihan TV/2026/03/0001".
	Owing string
	// Owed is what it owed before any Reduction, and Reductions are those of every other document,
	// POSTED or VOIDED. Amount and what is still POSTED of them may not exceed Owed, which the caller
	// refuses first.
	Owed, Amount decimal.Decimal
	Reductions   []Reduction
}

// BackdatedViolation refuses the document dated date, which dateName names, when any of takes would
// leave its bill or invoice owing less than nothing on some day from date on: a voided document still
// stands in the ledger until its void date (#460). It names every such bill or invoice and one date,
// the earliest that fits all of takes, or reports false when none would.
func BackdatedViolation(dateName string, date time.Time, takes []PendingReduction) (PostingViolation, bool) {
	var (
		earliest time.Time
		refused  []string
	)
	for _, take := range takes {
		freeFrom, voided := take.earliestFit(date)
		if len(voided) == 0 {
			continue
		}
		if freeFrom.After(earliest) {
			earliest = freeFrom
		}
		inTheWay := make([]string, 0, len(voided))
		for _, r := range voided {
			inTheWay = append(inTheWay, r.Kind+" "+r.Number+" baru dibatalkan "+r.VoidDate.Format(time.DateOnly))
		}
		refused = append(refused, "membuat sisa "+take.Owing+" minus, karena "+strings.Join(inTheWay, " dan "))
	}
	if len(refused) == 0 {
		return PostingViolation{}, false
	}
	// One violation: a field keeps only the first of those on it (withoutRepeats).
	return PostingViolation{
		Field: "document_date",
		Message: fmt.Sprintf("%s %s %s; pakai tanggal %s atau sesudahnya",
			dateName, date.Format(time.DateOnly), strings.Join(refused, ", dan "), earliest.Format(time.DateOnly)),
	}, true
}

// earliestFit says which voided documents leave the bill or invoice owing less than nothing on some
// day from date on once t is taken, in the order of their void dates, and the first day from which no
// day is. Both are empty when none is.
func (t PendingReduction) earliestFit(date time.Time) (time.Time, []Reduction) {
	// A document that takes nothing off lowers no day.
	if !t.Amount.IsPositive() {
		return time.Time{}, nil
	}
	// What is owed changes only on the date of a reduction and on a void date.
	days := []time.Time{date}
	for _, r := range t.Reductions {
		if r.Date.After(date) {
			days = append(days, r.Date)
		}
		if r.VoidDate != nil && r.VoidDate.After(date) {
			days = append(days, *r.VoidDate)
		}
	}
	slices.SortFunc(days, time.Time.Compare)
	var (
		freeFrom time.Time
		standing = map[int]bool{}
	)
	for i, day := range days {
		taken := t.Amount
		for _, r := range t.Reductions {
			if r.standsOn(day) {
				taken = taken.Add(r.Amount)
			}
		}
		if !taken.GreaterThan(t.Owed) || i+1 == len(days) {
			continue
		}
		freeFrom = days[i+1]
		for j, r := range t.Reductions {
			// One that took nothing off is not in the way.
			if r.VoidDate != nil && r.Amount.IsPositive() && r.standsOn(day) {
				standing[j] = true
			}
		}
	}
	var voided []Reduction
	for j, r := range t.Reductions {
		if standing[j] {
			voided = append(voided, r)
		}
	}
	slices.SortStableFunc(voided, func(a, b Reduction) int {
		return cmp.Or(a.VoidDate.Compare(*b.VoidDate), strings.Compare(a.Number, b.Number))
	})
	return freeFrom, voided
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
