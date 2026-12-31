package core

import (
	"time"

	"github.com/google/uuid"
)

// ItemType is one of the three kinds of Item (GLOSSARY: Item). Slice 3 sells services only.
type ItemType string

const ItemTypeService ItemType = "SERVICE"

var ErrItemNotFound = NotFound("barang/jasa tidak ditemukan")

// Item is the identity of a catalog entry every module shares (ADR 0014): what accounts and
// taxes apply to it is kept by the modules that use it. It is never deleted, only deactivated,
// and its code never changes.
type Item struct {
	ID   uuid.UUID
	Code string
	Name string
	Type ItemType
	// Unit is what one of the Item is counted in, e.g. "Bulan", "Orang", "Paket".
	Unit      string
	IsActive  bool
	Version   int32
	UpdatedAt time.Time
	UpdatedBy UserRef
}

// ItemRef identifies an Item where another record names it.
type ItemRef struct {
	ID   uuid.UUID
	Code string
	Name string
	Type ItemType
	Unit string
	// IsActive is whether a new document line may still choose this Item.
	IsActive bool
}

type ItemFilter struct {
	// IsActive, when set, keeps only Items with that status.
	IsActive *bool
	// Search, when not blank, keeps Items whose code or name contains it.
	Search string
	// Sort is code or name, "-" before it for downwards; empty is the list's own order.
	Sort string
}

// Total counts every match of the filter, not just this page.
type ItemPage struct {
	Items []Item
	Total int64
}

type NewItem struct {
	Code string
	Name string
	Type ItemType
	Unit string
}

// ItemChange replaces what may change on an Item: everything but its code and type.
type ItemChange struct {
	Name     string
	Unit     string
	IsActive bool
	Version  int
}
