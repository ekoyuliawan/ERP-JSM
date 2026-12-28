package core

import "time"

// wib is the calendar the company's books are read in: "today" is the date in Jakarta.
var wib = time.FixedZone("WIB", 7*60*60)

// Today is the calendar date of now in the company's time zone, at midnight UTC like every date.
func Today(now time.Time) time.Time {
	local := now.In(wib)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}
