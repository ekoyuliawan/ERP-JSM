package procurement

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
)

// A Tagihan Vendor and a Uang Muka Vendor are one shape, a bill the Vendor issued that Vendor
// Payments settle. They are kept in one table and run by one implementation, told apart by an
// apDocument (ADR 0021, the pattern of ADR 0017).

// JournalSourceVendorDeposit is the kind a Uang Muka Vendor registers with the finance lifecycle.
const JournalSourceVendorDeposit finance.JournalSourceType = "VENDOR_DEPOSIT"

// ErrVendorDepositNotFound is returned when no Uang Muka Vendor has the given id.
var ErrVendorDepositNotFound = core.NotFound("uang muka vendor tidak ditemukan")

// apDocument is everything that tells a Tagihan Vendor from a Uang Muka Vendor.
type apDocument struct {
	// source is the Source Document the kind is, and the kind column of its rows.
	source finance.JournalSourceType
	// label is the kind as the User reads it.
	label    string
	notFound error
	sequence core.DocumentType
	// deposit says the document is one value instead of lines: no Account of its own (the
	// PURCHASE_DEPOSIT mapping takes it), no Cost Center and no Baris pengurang.
	deposit bool
}

var (
	apBillDocument = apDocument{
		source: JournalSourceAPBill, label: "Tagihan Vendor", notFound: ErrAPBillNotFound, sequence: core.DocumentTypeAPBill,
	}
	vendorDepositDocument = apDocument{
		source: JournalSourceVendorDeposit, label: "Uang Muka Vendor", notFound: ErrVendorDepositNotFound,
		sequence: core.DocumentTypeVendorDeposit, deposit: true,
	}
)

// apDocumentOf is the document of a kind column.
func apDocumentOf(kind string) apDocument {
	if finance.JournalSourceType(kind) == JournalSourceVendorDeposit {
		return vendorDepositDocument
	}
	return apBillDocument
}

func (d apDocument) ref(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: d.source, ID: id, Version: version}
}

func (d apDocument) nextDraftNumber(ctx context.Context, q *store.Queries) (int64, error) {
	next := q.NextAPBillDraftNumber
	if d.deposit {
		next = q.NextVendorDepositDraftNumber
	}
	n, err := next(ctx)
	if err != nil {
		return 0, fmt.Errorf("next draft code: %w", err)
	}
	return n, nil
}

// lineField names a field of line i as the request of the kind names it. A Uang Muka Vendor has one
// value, so its fields are the header's, and what a line works its amount from is its Nominal.
func (d apDocument) lineField(i int, field string) string {
	switch {
	case !d.deposit:
		return finance.LineField(i, field)
	case field == "quantity" || field == "unit_price":
		return "amount"
	}
	return field
}

// pricingViolations renames what pricing line i found to the fields of the kind.
func (d apDocument) pricingViolations(i int, violations []core.FieldError) []core.FieldError {
	if !d.deposit {
		return violations
	}
	renamed := make([]core.FieldError, 0, len(violations))
	for _, v := range violations {
		v.Field = d.lineField(i, strings.TrimPrefix(v.Field, finance.LineField(i, "")))
		if v.Field == "amount" && v.Message != "tidak boleh negatif" {
			v.Message = "terlalu besar"
		}
		renamed = append(renamed, v)
	}
	return renamed
}

// BillDocuments is one kind of bill from a Vendor, Tagihan Vendor or Uang Muka Vendor, as Service
// gives it out (APBills, VendorDeposits). Both speak APBill: a Uang Muka Vendor is one with a single
// line, its Nominal, and no Account.
type BillDocuments interface {
	// List is the documents matching filter, newest posting date first, one page at a time.
	List(ctx context.Context, filter APBillFilter, page core.Page) (APBillPage, error)
	// Get reads one with its lines.
	Get(ctx context.Context, id uuid.UUID) (APBill, error)
	// FormOptions is what a form may choose.
	FormOptions(ctx context.Context) (APBillFormOptions, error)
	// Create saves a new DRAFT.
	Create(ctx context.Context, by uuid.UUID, draft APBillDraft) (APBill, error)
	// Update replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
	Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft APBillDraft, version int) (APBill, error)
	// Delete deletes a DRAFT at version.
	Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// Submit, ReturnToDraft, Post and Void move a document along its Document Status
	// (finance.SourceDocumentLifecycle).
	Submit(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error)
	ReturnToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (APBill, error)
	Post(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error)
	Void(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (APBill, error)
	// RecordTaxInvoice records, or replaces, the Faktur Pajak of a POSTED document, without
	// changing its status, version or journal.
	RecordTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (APBill, error)
}

type billDocuments struct {
	*service
	doc apDocument
}

func (s *service) APBills() BillDocuments { return billDocuments{s, apBillDocument} }

func (s *service) VendorDeposits() BillDocuments { return billDocuments{s, vendorDepositDocument} }
