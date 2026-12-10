package core

import (
	"math"
	"time"

	"github.com/google/uuid"
)

// Page selects one page of a paged list. Number counts from 1.
type Page struct {
	Number int
	Size   int
}

// Offset is how many items come before this page. A page far beyond any data saturates
// instead of overflowing, and simply yields no items.
func (p Page) Offset() int64 {
	if p.Number <= 1 || p.Size <= 0 {
		return 0
	}
	if int64(p.Number-1) > math.MaxInt64/int64(p.Size) {
		return math.MaxInt64
	}
	return int64(p.Number-1) * int64(p.Size)
}

// CostCenter is an organisational unit expenses are allocated to (GLOSSARY: Cost Center).
// It is never deleted, only deactivated, and its code never changes.
type CostCenter struct {
	ID        uuid.UUID
	Code      string
	Name      string
	IsActive  bool
	Version   int32
	UpdatedAt time.Time
	UpdatedBy UserRef
}

type CostCenterFilter struct {
	// IsActive, when set, keeps only Cost Centers with that status.
	IsActive *bool
}

// CostCenterPage is one page of Cost Centers plus how many match the filter in all.
type CostCenterPage struct {
	Items []CostCenter
	Total int64
}

type NewCostCenter struct {
	Code string
	Name string
}

// CostCenterChange replaces what may change on a Cost Center: everything but its code.
type CostCenterChange struct {
	Name     string
	IsActive bool
	// Version is the version the change was based on.
	Version int
}
