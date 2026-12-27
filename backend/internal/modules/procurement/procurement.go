// Package procurement is the Procure-to-Pay module: Vendors, AP Bills and, later, Vendor
// Payments (GLOSSARY: Procurement / P2P). It reaches core and finance only through their Service,
// and never imports sales.
package procurement

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
)

type Service interface {
	// Vendors lists the Vendors matching filter, ordered by code, one page at a time.
	Vendors(ctx context.Context, filter VendorFilter, page core.Page) (VendorPage, error)
	// CreateVendor adds an active Vendor on behalf of the User by.
	CreateVendor(ctx context.Context, by uuid.UUID, in NewVendor) (Vendor, error)
	// UpdateVendor replaces everything but the code of a Vendor, provided change.Version is still
	// current; otherwise it fails with core.ErrVersionConflict, and with ErrVendorNotFound if none.
	UpdateVendor(ctx context.Context, by uuid.UUID, id uuid.UUID, change VendorChange) (Vendor, error)
	// VendorFormOptions lists what a Vendor form may choose: the active Payment Terms.
	VendorFormOptions(ctx context.Context) (VendorFormOptions, error)
	// AllVendors lists every Vendor, active or not, ordered by code.
	AllVendors(ctx context.Context) ([]VendorRef, error)

	// APBills lists the AP Bills matching filter, newest posting date first, one page at a time.
	APBills(ctx context.Context, filter APBillFilter, page core.Page) (APBillPage, error)
	// APBill reads one AP Bill with its lines.
	APBill(ctx context.Context, id uuid.UUID) (APBill, error)
	// APBillFormOptions lists what an AP Bill form may choose.
	APBillFormOptions(ctx context.Context) (APBillFormOptions, error)
	// CreateAPBill saves a new DRAFT.
	CreateAPBill(ctx context.Context, by uuid.UUID, draft APBillDraft) (APBill, error)
	// UpdateAPBill replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
	UpdateAPBill(ctx context.Context, by uuid.UUID, id uuid.UUID, draft APBillDraft, version int) (APBill, error)
	// DeleteAPBill deletes a DRAFT at version.
	DeleteAPBill(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitAPBill, ReturnAPBillToDraft, PostAPBill and VoidAPBill move a bill along its Document
	// Status (finance.SourceDocumentLifecycle).
	SubmitAPBill(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error)
	ReturnAPBillToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error)
	PostAPBill(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error)
	VoidAPBill(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (APBill, error)
}

var ErrVendorNotFound = core.NotFound("vendor tidak ditemukan")

type service struct {
	pool    *pgxpool.Pool
	q       *store.Queries
	core    core.Service
	finance finance.Service
	now     func() time.Time
}

// New returns the procurement Service. procurement reaches core data (Users) and finance data
// (Payment Terms) only through their Services. now is injected so recorded timestamps can be
// tested.
func New(pool *pgxpool.Pool, coreService core.Service, financeService finance.Service, now func() time.Time) Service {
	return &service{pool: pool, q: store.New(pool), core: coreService, finance: financeService, now: now}
}

// PaymentTermReferenced is what finance asks of procurement before it changes the numbers of a
// Payment Term: whether a Vendor holds it.
func PaymentTermReferenced(pool *pgxpool.Pool) finance.PaymentTermReferenced {
	q := store.New(pool)
	return func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (bool, error) {
		used, err := q.WithTx(tx).PaymentTermReferenced(ctx, id)
		if err != nil {
			return false, fmt.Errorf("check the vendors of the payment term: %w", err)
		}
		return used, nil
	}
}
