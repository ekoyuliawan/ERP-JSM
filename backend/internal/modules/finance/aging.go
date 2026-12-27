package finance

import (
	"time"

	"github.com/shopspring/decimal"
)

// Umur Piutang (sales) and Umur Utang (procurement) age what is still owed the same way.

// AgingBucket is how long an open invoice or bill is past its due date on the report's date.
type AgingBucket string

const (
	AgingCurrent    AgingBucket = "CURRENT"
	AgingDays1To30  AgingBucket = "DAYS_1_30"
	AgingDays31To60 AgingBucket = "DAYS_31_60"
	AgingDays61To90 AgingBucket = "DAYS_61_90"
	AgingOver90     AgingBucket = "OVER_90"
)

const hoursPerDay = 24

// Age is how many days past dueDate asOf is, 0 while it is not yet overdue, and the group that falls
// in; what is due that day or later is not yet overdue. Both dates are at midnight UTC.
func Age(dueDate, asOf time.Time) (daysOverdue int, bucket AgingBucket) {
	daysOverdue = max(int(asOf.Sub(dueDate).Hours()/hoursPerDay), 0)
	switch {
	case daysOverdue == 0:
		return daysOverdue, AgingCurrent
	case daysOverdue <= 30:
		return daysOverdue, AgingDays1To30
	case daysOverdue <= 60:
		return daysOverdue, AgingDays31To60
	case daysOverdue <= 90:
		return daysOverdue, AgingDays61To90
	default:
		return daysOverdue, AgingOver90
	}
}

// AgingAmounts is what is owed, by age group.
type AgingAmounts struct {
	Current, Days1To30, Days31To60, Days61To90, Over90, Total decimal.Decimal
}

// Add counts amount into the group of bucket and into Total.
func (a *AgingAmounts) Add(bucket AgingBucket, amount decimal.Decimal) {
	switch bucket {
	case AgingCurrent:
		a.Current = a.Current.Add(amount)
	case AgingDays1To30:
		a.Days1To30 = a.Days1To30.Add(amount)
	case AgingDays31To60:
		a.Days31To60 = a.Days31To60.Add(amount)
	case AgingDays61To90:
		a.Days61To90 = a.Days61To90.Add(amount)
	case AgingOver90:
		a.Over90 = a.Over90.Add(amount)
	}
	a.Total = a.Total.Add(amount)
}

// AddAll adds every group of other to a.
func (a *AgingAmounts) AddAll(other AgingAmounts) {
	a.Current = a.Current.Add(other.Current)
	a.Days1To30 = a.Days1To30.Add(other.Days1To30)
	a.Days31To60 = a.Days31To60.Add(other.Days31To60)
	a.Days61To90 = a.Days61To90.Add(other.Days61To90)
	a.Over90 = a.Over90.Add(other.Over90)
	a.Total = a.Total.Add(other.Total)
}
