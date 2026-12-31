package core

import (
	"time"

	"github.com/google/uuid"
)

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

// CostCenterRef identifies a Cost Center where another record names it.
type CostCenterRef struct {
	ID   uuid.UUID
	Code string
	Name string
	// IsActive is whether a journal line may still name this Cost Center.
	IsActive bool
}

type CostCenterFilter struct {
	// IsActive, when set, keeps only Cost Centers with that status.
	IsActive *bool
	// Sort is code or name, "-" before it for downwards; empty is the list's own order.
	Sort string
}

// Total counts every match of the filter, not just this page.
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
	Version  int
}
