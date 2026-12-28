package finance

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// A deposit is billed and paid before what it is for, and the final document deducts it: an AP Bill
// a Vendor Deposit (ADR 0021), a Sales Invoice a Customer Deposit (ADR 0023). These are the rules
// both sides share; each module reads and locks its own deposits.

// DepositShare is what taking amount of a deposit worth base before PPN takes of total, one of the
// taxes booked with the deposit, when earlier takings took used of it and takenBase of base: in
// proportion, rounded to decimals and never more than is left. The taking that uses up base takes all
// that is left, so no rounding stays behind.
func DepositShare(total, used, amount, base, takenBase decimal.Decimal, decimals int32) decimal.Decimal {
	left := decimal.Max(total.Sub(used), decimal.Zero)
	if !amount.LessThan(base.Sub(takenBase)) {
		return left
	}
	return decimal.Min(total.Mul(amount).DivRound(base, decimals), left)
}

// DepositPaidOn is the date what reduces a deposit owing owed, taken in date order, reaches it; date
// for one that owes nothing, and nil while it is not paid.
func DepositPaidOn(owed decimal.Decimal, date time.Time, reductions []Reduction) *time.Time {
	if !owed.IsPositive() {
		return &date
	}
	byDate := slices.SortedStableFunc(slices.Values(reductions), func(a, b Reduction) int {
		return a.Date.Compare(b.Date)
	})
	paid := decimal.Zero
	for _, r := range byDate {
		if r.VoidDate != nil {
			continue
		}
		if paid = paid.Add(r.Amount); !paid.LessThan(owed) {
			return &r.Date
		}
	}
	return nil
}

// DepositDeduction is one document's deduction of a deposit, as a Void check names it.
type DepositDeduction struct {
	Deposit, Document string
	// VoidDate is nil while the document is POSTED.
	VoidDate *time.Time
}

// DepositUsedRefusal is how the Void of a deposit, or of what paid it, is refused while deducted.
type DepositUsedRefusal struct {
	Code  PostingCode
	Field string
	// Deposit and Document are the labels of the two kinds, and UndoFirst says what to do.
	Deposit, Document, UndoFirst string
}

// Violations refuses a Void, dated voidDate, while a POSTED document among uses deducts the deposit,
// or on a date before the Void of one that did: the deduction would stand in the ledger on days the
// deposit was not paid for.
func (r DepositUsedRefusal) Violations(uses []DepositDeduction, voidDate time.Time) []PostingViolation {
	var deposits, documents, later []string
	for _, u := range uses {
		switch {
		case u.VoidDate == nil:
			deposits = append(deposits, u.Deposit)
			documents = append(documents, u.Document)
		case u.VoidDate.After(voidDate):
			later = append(later, u.Document+" dibatalkan "+core.FormatDate(*u.VoidDate))
		}
	}
	distinct := func(names []string) string {
		slices.Sort(names)
		return strings.Join(slices.Compact(names), ", ")
	}
	var violations []PostingViolation
	if len(documents) > 0 {
		violations = append(violations, PostingViolation{
			Code: r.Code, Field: r.Field,
			Message: r.Deposit + " " + distinct(deposits) + " sudah dipotong " + r.Document + " " + distinct(documents) + "; " + r.UndoFirst,
		})
	}
	if len(later) > 0 {
		violations = append(violations, PostingViolation{
			Code: r.Code, Field: "void_date",
			Message: fmt.Sprintf("tanggal void %s lebih awal daripada void %s yang memotong uang muka (%s); pakai tanggal yang sama atau sesudahnya",
				core.FormatDate(voidDate), r.Document, distinct(later)),
		})
	}
	return violations
}
