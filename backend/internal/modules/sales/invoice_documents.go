package sales

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// A Faktur Penjualan and a Uang Muka Pelanggan are one shape, a bill to a Customer that Customer
// Payments settle. They are kept in one table and run by one implementation, told apart by an
// arDocument (ADR 0023, the pattern of ADR 0017).

// JournalSourceCustomerDeposit is the kind a Uang Muka Pelanggan registers with the finance lifecycle.
const JournalSourceCustomerDeposit finance.JournalSourceType = "CUSTOMER_DEPOSIT"

// ErrCustomerDepositNotFound is returned when no Uang Muka Pelanggan has the given id.
var ErrCustomerDepositNotFound = core.NotFound("uang muka pelanggan tidak ditemukan")

// arDocument is everything that tells a Faktur Penjualan from a Uang Muka Pelanggan.
type arDocument struct {
	// source is the Source Document the kind is, and the kind column of its rows.
	source finance.JournalSourceType
	// label is the kind as the User reads it, and noun what a message calls one of it.
	label, noun string
	notFound    error
	sequence    core.DocumentType
	// deposit says the document is one value instead of lines: no Item, no Revenue Account of its own
	// (the SALES_DEPOSIT mapping takes it), no Cost Center and no early payment discount.
	deposit bool
}

var (
	salesInvoiceDocument = arDocument{
		source: JournalSourceSalesInvoice, label: "Faktur Penjualan", noun: "faktur",
		notFound: ErrSalesInvoiceNotFound, sequence: core.DocumentTypeSalesInvoice,
	}
	customerDepositDocument = arDocument{
		source: JournalSourceCustomerDeposit, label: "Uang Muka Pelanggan", noun: "uang muka",
		notFound: ErrCustomerDepositNotFound, sequence: core.DocumentTypeCustomerDeposit, deposit: true,
	}
)

func (d arDocument) kind() string { return string(d.source) }

func (d arDocument) ref(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: d.source, ID: id, Version: version}
}

func (d arDocument) nextDraftNumber(ctx context.Context, q *store.Queries) (int64, error) {
	next := q.NextSalesInvoiceDraftNumber
	if d.deposit {
		next = q.NextCustomerDepositDraftNumber
	}
	n, err := next(ctx)
	if err != nil {
		return 0, fmt.Errorf("next draft code: %w", err)
	}
	return n, nil
}

// lineField names a field of line i as the request of the kind names it. A Uang Muka Pelanggan has
// one value, so its fields are the header's, and what a line works its amount from is its Nominal.
func (d arDocument) lineField(i int, field string) string {
	switch {
	case !d.deposit:
		return finance.LineField(i, field)
	case field == "quantity" || field == "unit_price":
		return "amount"
	}
	return field
}

// pricingViolations renames what pricing line i found to the fields of the kind.
func (d arDocument) pricingViolations(i int, violations []core.FieldError) []core.FieldError {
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

// InvoiceDocuments is one kind of bill to a Customer, Faktur Penjualan or Uang Muka Pelanggan, as
// Service gives it out (SalesInvoices, CustomerDeposits). Both speak SalesInvoice: a Uang Muka
// Pelanggan is one with a single line, its Nominal, and no Item or Revenue Account.
//
// Submit moves a DRAFT to SUBMITTED once what it names is active, it has a Total above zero, its
// Account Mappings are made and its journal passes every Posting Engine rule; nothing is written to
// the ledger. The Customer is frozen on it, and each line takes its Item's Revenue Account again.
// ReturnToDraft drops the frozen Customer. Post runs every submit check again, takes the gapless
// number by the document's date and writes the Journal Entry. Void reverses it on void.Date, unless
// a Customer Payment or Credit Note took something off the document.
type InvoiceDocuments interface {
	finance.DocumentSteps[SalesInvoice]
	// List is the documents matching filter, latest date first, one page at a time.
	List(ctx context.Context, filter SalesInvoiceFilter, page core.Page) (SalesInvoicePage, error)
	// Get reads one with its lines; the kind's not found error if none.
	Get(ctx context.Context, id uuid.UUID) (SalesInvoice, error)
	// FormOptions is what a form may choose.
	FormOptions(ctx context.Context) (SalesInvoiceFormOptions, error)
	// Create saves draft as a new DRAFT with a temporary DRAFT-xxxx code, in the Base Currency at rate 1,
	// its amounts worked out by the server.
	Create(ctx context.Context, by uuid.UUID, draft SalesInvoiceDraft) (SalesInvoice, error)
	// Update replaces the header and every line of a DRAFT, copying each Item's unit and Revenue Account
	// again, provided version is still current; otherwise it fails with ErrVersionConflict, before draft
	// is validated.
	Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft SalesInvoiceDraft, version int) (SalesInvoice, error)
	// Delete removes a DRAFT at version, with its lines.
	Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// RecordTaxInvoice records, or replaces, the Faktur Pajak of a POSTED document, a number of 17 digits
	// that no other document of either kind holds, without changing its status, version or journal.
	RecordTaxInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, in finance.TaxInvoiceInput) (SalesInvoice, error)
}

type invoiceDocuments struct {
	*service
	finance.DocumentSteps[SalesInvoice]
	doc arDocument
}

func (s *service) SalesInvoices() InvoiceDocuments { return s.invoiceDocuments(salesInvoiceDocument) }

func (s *service) CustomerDeposits() InvoiceDocuments {
	return s.invoiceDocuments(customerDepositDocument)
}

func (s *service) invoiceDocuments(doc arDocument) invoiceDocuments {
	docs := invoiceDocuments{service: s, doc: doc}
	docs.DocumentSteps = finance.StepsOf(s.finance, doc.source, docs.Get)
	return docs
}
