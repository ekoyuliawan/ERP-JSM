// Package procurement is the Procure-to-Pay module: Vendors, AP Bills, Vendor Payments and Opening Payables
// (GLOSSARY: Procurement / P2P). It reaches core and finance only through their Service,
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
	// RecordAPBillTaxInvoice records, or replaces, the Faktur Pajak of a POSTED bill, without
	// changing its status, version or journal.
	RecordAPBillTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (APBill, error)

	// VendorWithholdings lists the PPh 23 withheld by POSTED AP Bills, one page at a time, with the
	// totals of every match.
	VendorWithholdings(ctx context.Context, filter VendorWithholdingFilter, page core.Page) (VendorWithholdingPage, error)
	// AllVendorWithholdings is VendorWithholdings without pages, for the export.
	AllVendorWithholdings(ctx context.Context, filter VendorWithholdingFilter) (VendorWithholdingPage, error)
	// RecordVendorWithholding records one Bukti Potong on bills of one Vendor that have none, and
	// CancelVendorWithholding takes it off again. Neither journals or changes a bill's version.
	RecordVendorWithholding(ctx context.Context, by uuid.UUID, billIDs []uuid.UUID, certificate VendorWithholdingCertificate) error
	CancelVendorWithholding(ctx context.Context, billIDs []uuid.UUID) error

	// OpeningPayables lists the Opening Payables matching filter, newest first, one page at a time.
	OpeningPayables(ctx context.Context, filter OpeningPayableFilter, page core.Page) (OpeningPayablePage, error)
	// OpeningPayable reads one Opening Payable with its lines.
	OpeningPayable(ctx context.Context, id uuid.UUID) (OpeningPayable, error)
	// OpeningPayableFormOptions lists what an Opening Payable form may choose.
	OpeningPayableFormOptions(ctx context.Context) (OpeningPayableFormOptions, error)
	// CreateOpeningPayable saves a new DRAFT.
	CreateOpeningPayable(ctx context.Context, by uuid.UUID, draft OpeningPayableDraft) (OpeningPayable, error)
	// UpdateOpeningPayable replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
	UpdateOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, draft OpeningPayableDraft, version int) (OpeningPayable, error)
	// DeleteOpeningPayable deletes a DRAFT at version.
	DeleteOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitOpeningPayable, ReturnOpeningPayableToDraft, PostOpeningPayable and VoidOpeningPayable move
	// a document along its Document Status (finance.SourceDocumentLifecycle).
	SubmitOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningPayable, error)
	ReturnOpeningPayableToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningPayable, error)
	PostOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningPayable, error)
	VoidOpeningPayable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (OpeningPayable, error)

	// VendorPayments lists the Vendor Payments matching filter, newest first, one page at a time.
	VendorPayments(ctx context.Context, filter VendorPaymentFilter, page core.Page) (VendorPaymentPage, error)
	// VendorPayment reads one Vendor Payment with its allocations.
	VendorPayment(ctx context.Context, id uuid.UUID) (VendorPayment, error)
	// VendorPaymentFormOptions lists what a Vendor Payment form may choose.
	VendorPaymentFormOptions(ctx context.Context) (VendorPaymentFormOptions, error)
	// VendorPaymentFilterOptions lists every Vendor and Cash Account the list may filter by.
	VendorPaymentFilterOptions(ctx context.Context) (VendorPaymentFilterOptions, error)
	// OpenBills lists the bills of a Vendor still owed on a date, oldest due date first.
	OpenBills(ctx context.Context, vendorID uuid.UUID, asOf time.Time) ([]OpenBill, error)
	// CreateVendorPayment saves a new DRAFT.
	CreateVendorPayment(ctx context.Context, by uuid.UUID, draft VendorPaymentDraft) (VendorPayment, error)
	// UpdateVendorPayment replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
	UpdateVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, draft VendorPaymentDraft, version int) (VendorPayment, error)
	// DeleteVendorPayment deletes a DRAFT at version.
	DeleteVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitVendorPayment, ReturnVendorPaymentToDraft, PostVendorPayment and VoidVendorPayment move
	// a payment along its Document Status (finance.SourceDocumentLifecycle).
	SubmitVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (VendorPayment, error)
	ReturnVendorPaymentToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (VendorPayment, error)
	PostVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (VendorPayment, error)
	VoidVendorPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (VendorPayment, error)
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
