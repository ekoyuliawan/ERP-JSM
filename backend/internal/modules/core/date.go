package core

import (
	"fmt"
	"time"
)

// monthAbbreviations are the ones the screens write (id-ID), so a message and the screen it shows on agree.
var monthAbbreviations = [...]string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}

// FormatDate is date as a message to a User writes it, e.g. "5 Des 2026".
func FormatDate(date time.Time) string {
	return fmt.Sprintf("%d %s %d", date.Day(), monthAbbreviations[date.Month()-1], date.Year())
}
