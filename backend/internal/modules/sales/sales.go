// Package sales is the Order-to-Cash module: Customers and, later, Sales Invoices
// (GLOSSARY: Sales / O2C). It reaches core and finance only through their Service.
package sales

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

type Service interface {
	// Customers lists the Customers matching filter, ordered by code, one page at a time.
	Customers(ctx context.Context, filter CustomerFilter, page core.Page) (CustomerPage, error)
	// CreateCustomer adds an active Customer on behalf of the User by.
	CreateCustomer(ctx context.Context, by uuid.UUID, in NewCustomer) (Customer, error)
	// UpdateCustomer replaces everything but the code of a Customer, provided change.Version
	// is still current; otherwise it fails with ErrVersionConflict.
	UpdateCustomer(ctx context.Context, by uuid.UUID, id uuid.UUID, change CustomerChange) (Customer, error)
}

var (
	ErrCustomerNotFound = errors.New("pelanggan tidak ditemukan")
	ErrVersionConflict  = core.ErrVersionConflict
)

// Customer is a B2B client invoiced by the company (GLOSSARY: Customer). It is never
// deleted, only deactivated, and its code never changes.
type Customer struct {
	ID   uuid.UUID
	Code string
	Name string
	// NPWP and NITKU are nil for a buyer without them; a NITKU always extends the NPWP.
	NPWP           *string
	NITKU          *string
	BillingAddress string
	// PaymentTermDays is the Payment Term: days from a Sales Invoice to its due date.
	PaymentTermDays int32
	IsActive        bool
	Version         int32
	UpdatedAt       time.Time
	UpdatedBy       core.UserRef
}

type CustomerFilter struct {
	// IsActive, when set, keeps only Customers with that status.
	IsActive *bool
	// Search, when not blank, keeps Customers whose code, name or NPWP contains it.
	Search string
}

// Total counts every match of the filter, not just this page.
type CustomerPage struct {
	Items []Customer
	Total int64
}

// CustomerFields is what a User fills in for a Customer, on create and on every change.
type CustomerFields struct {
	Name            string
	NPWP            string
	NITKU           string
	BillingAddress  string
	PaymentTermDays int
}

type NewCustomer struct {
	Code string
	CustomerFields
}

// CustomerChange replaces what may change on a Customer: everything but its code.
type CustomerChange struct {
	CustomerFields
	IsActive bool
	Version  int
}
