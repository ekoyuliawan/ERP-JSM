// Package dupl holds a block copied between two functions, big enough for the dupl
// threshold in .golangci.yml, and a short look-alike below it that stays allowed.
package dupl

import (
	"errors"
	"strings"
)

type line struct {
	Code   string
	Name   string
	Amount int64
	Notes  string
}

// want: dupl
func checkInvoiceLines(lines []line) error {
	if len(lines) == 0 {
		return errors.New("at least one line is required")
	}
	seen := make(map[string]bool, len(lines))
	for i, l := range lines {
		code := strings.TrimSpace(l.Code)
		if code == "" {
			return errors.New("line code is required")
		}
		if seen[code] {
			return errors.New("line code is repeated")
		}
		seen[code] = true
		if strings.TrimSpace(l.Name) == "" || len(l.Name) > 200 {
			return errors.New("line name is required and at most 200 characters")
		}
		if l.Amount <= 0 || l.Amount > 1_000_000_000_000 {
			return errors.New("line amount is out of range")
		}
		if len(l.Notes) > 500 {
			return errors.New("line notes are at most 500 characters")
		}
		lines[i].Code = code
	}
	return nil
}

// want: dupl
func checkJournalLines(lines []line) error {
	if len(lines) == 0 {
		return errors.New("at least one line is required")
	}
	seen := make(map[string]bool, len(lines))
	for i, l := range lines {
		code := strings.TrimSpace(l.Code)
		if code == "" {
			return errors.New("line code is required")
		}
		if seen[code] {
			return errors.New("line code is repeated")
		}
		seen[code] = true
		if strings.TrimSpace(l.Name) == "" || len(l.Name) > 200 {
			return errors.New("line name is required and at most 200 characters")
		}
		if l.Amount <= 0 || l.Amount > 1_000_000_000_000 {
			return errors.New("line amount is out of range")
		}
		if len(l.Notes) > 500 {
			return errors.New("line notes are at most 500 characters")
		}
		lines[i].Code = code
	}
	return nil
}

func invoiceName(l line) string { return strings.TrimSpace(l.Name) }

func journalName(l line) string { return strings.TrimSpace(l.Name) }

var _ = []any{checkInvoiceLines, checkJournalLines, invoiceName, journalName}
