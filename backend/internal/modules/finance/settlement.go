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

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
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

// SettlementStanding is what is left of a posted document and how far it is settled, as the row of
// its list shows it.
type SettlementStanding struct {
	Outstanding decimal.Decimal
	Status      SettlementStatus
}

// StandingOf is the SettlementStanding of a document in status; nil unless it is POSTED, since only
// a posted document is owed.
func StandingOf(status DocumentStatus, outstanding decimal.Decimal, settled bool) *SettlementStanding {
	if status != DocumentPosted {
		return nil
	}
	return &SettlementStanding{Outstanding: outstanding, Status: SettlementStatusOf(outstanding, settled)}
}

// SettlingPayments is a kind of payment document, as the refusal of a Void of what it settled names it.
type SettlingPayments struct {
	// Field is where the refusal of a document still settled points.
	Field string
	// Kind names the payments; Settled stands between the document and their numbers, and UndoFirst
	// says what to do about them.
	Kind, Settled, UndoFirst string
}

// VoidViolations refuses a Void of the document what, dated voidDate, which reductions reduce, or
// reduce the rows of. While payments POSTED among them settle it, it names them; a POSTED document of
// another kind is the caller's to refuse. It refuses a Void dated before the Void of any of them too: the
// document's reversal would reach the ledger first and leave, on the days between, the other entry with
// no document for it to settle, so the control account would differ from what is owed on those days.
func (p SettlingPayments) VoidViolations(what string, reductions []Reduction, voidDate time.Time) []PostingViolation {
	posted, voided := voidBlockers(reductions, voidDate)
	var (
		violations []PostingViolation
		numbers    []string
	)
	for _, r := range posted {
		if r.Kind == p.Kind {
			numbers = append(numbers, r.Number)
		}
	}
	if len(numbers) > 0 {
		violations = append(violations, PostingViolation{
			Code: PostingDocumentSettled, Field: p.Field,
			Message: what + " " + p.Settled + " " + p.Kind + " " + strings.Join(numbers, ", ") + "; " + p.UndoFirst,
		})
	}
	if len(voided) > 0 {
		violations = append(violations, PostingViolation{
			Code: PostingDocumentSettled, Field: "void_date",
			Message: p.voidedRefusal(what, voided, voidDate),
		})
	}
	return violations
}

// voidedRefusal says why what cannot be voided on voidDate while voided, in the order of their void
// dates, still stand then. A refusal keeps one violation per field, so when a document other than a
// payment is among them one message names them all, the payments first on a day.
func (p SettlingPayments) voidedRefusal(what string, voided []Reduction, voidDate time.Time) string {
	other := func(r Reduction) int {
		if r.Kind == p.Kind {
			return 0
		}
		return 1
	}
	mixed := slices.ContainsFunc(voided, func(r Reduction) bool { return other(r) == 1 })
	if mixed {
		slices.SortStableFunc(voided, func(a, b Reduction) int {
			return cmp.Or(a.VoidDate.Compare(*b.VoidDate), cmp.Compare(other(a), other(b)))
		})
	}
	named := make([]string, 0, len(voided))
	for _, r := range voided {
		name := r.Number
		if mixed {
			name = r.Kind + " " + r.Number
		}
		named = append(named, name+" dibatalkan "+core.FormatDate(*r.VoidDate))
	}
	if mixed {
		return fmt.Sprintf("tanggal void %s %s lebih awal daripada void dokumen yang menguranginya (%s); pakai tanggal %s atau sesudahnya",
			what, core.FormatDate(voidDate), strings.Join(named, ", "), core.FormatDate(*voided[len(voided)-1].VoidDate))
	}
	return fmt.Sprintf("tanggal void %s %s lebih awal daripada void %s yang melunasinya (%s); pakai tanggal yang sama atau sesudahnya",
		what, core.FormatDate(voidDate), p.Kind, strings.Join(named, ", "))
}

// voidBlockers splits what reduces a document, or the rows of one, into what a Void dated voidDate
// names: the documents still POSTED, by number, and those voided after voidDate, by void date and number.
// A document that reduces several rows is named once, and one that took nothing off is named all the same.
func voidBlockers(reductions []Reduction, voidDate time.Time) (posted, voided []Reduction) {
	named := map[uuid.UUID]bool{}
	for _, r := range reductions {
		if named[r.DocumentID] {
			continue
		}
		named[r.DocumentID] = true
		switch {
		case r.VoidDate == nil:
			posted = append(posted, r)
		case r.VoidDate.After(voidDate):
			voided = append(voided, r)
		}
	}
	slices.SortFunc(posted, func(a, b Reduction) int { return strings.Compare(a.Number, b.Number) })
	slices.SortFunc(voided, func(a, b Reduction) int {
		return cmp.Or(a.VoidDate.Compare(*b.VoidDate), strings.Compare(a.Number, b.Number))
	})
	return posted, voided
}

// Reduction is what a payment or Nota Kredit takes off a bill or invoice: from its date on and, once
// voided, only up to its void date, which the reversal carries.
type Reduction struct {
	// DocumentID is how VoidViolations knows the rows of one document.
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
			inTheWay = append(inTheWay, r.Kind+" "+r.Number+" baru dibatalkan "+core.FormatDate(*r.VoidDate))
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
			dateName, core.FormatDate(date), strings.Join(refused, ", dan "), core.FormatDate(earliest)),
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
