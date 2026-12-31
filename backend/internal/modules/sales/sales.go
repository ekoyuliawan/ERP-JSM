// Package sales is the Order-to-Cash module: Customers and, later, Sales Invoices
// (GLOSSARY: Sales / O2C). It reaches core and finance only through their Service.
package sales

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

type Service interface {
	// FindDocuments searches, for each kind of types this module keeps, what its list searches for
	// word: the latest limit of them and how many match, in the order of types.
	FindDocuments(ctx context.Context, word string, types []core.DocumentType, limit int) ([]finance.FoundDocuments, error)
	// Customers lists the Customers matching filter, ordered by code, one page at a time.
	Customers(ctx context.Context, filter CustomerFilter, page core.Page) (CustomerPage, error)
	// Customer reads one Customer; ErrCustomerNotFound when there is none.
	Customer(ctx context.Context, id uuid.UUID) (Customer, error)
	// CreateCustomer adds an active Customer on behalf of the User by.
	CreateCustomer(ctx context.Context, by uuid.UUID, in NewCustomer) (Customer, error)
	// UpdateCustomer replaces everything but the code of a Customer, provided change.Version
	// is still current; otherwise it fails with ErrVersionConflict.
	UpdateCustomer(ctx context.Context, by uuid.UUID, id uuid.UUID, change CustomerChange) (Customer, error)
	// CustomerFormOptions lists what a Customer form may choose: the active Payment Terms.
	CustomerFormOptions(ctx context.Context) (CustomerFormOptions, error)
	// Items lists the Items matching filter, ordered by code, one page at a time, each with
	// what sales keeps for it (ADR 0014).
	Items(ctx context.Context, filter core.ItemFilter, page core.Page) (ItemPage, error)
	// CreateItem adds an active service Item through core and its sales settings, in one
	// transaction: if either is rejected, neither is saved.
	CreateItem(ctx context.Context, by uuid.UUID, in NewItem) (Item, error)
	// UpdateItem changes an Item and its sales settings in one transaction, provided
	// change.Version is still the Item's version; otherwise it fails with ErrVersionConflict.
	UpdateItem(ctx context.Context, by uuid.UUID, id uuid.UUID, change ItemChange) (Item, error)
	// ItemFormOptions lists what an Item form may choose: active Revenue Akun Detail and
	// active Tax Codes.
	ItemFormOptions(ctx context.Context) (ItemFormOptions, error)
	// SalesInvoices are the Faktur Penjualan, and CustomerDeposits the Uang Muka Pelanggan, one shape
	// run by one implementation (ADR 0023).
	SalesInvoices() InvoiceDocuments
	CustomerDeposits() InvoiceDocuments
	// OpenCustomerDeposits are the POSTED Uang Muka Pelanggan of the Customer with something left for a
	// Faktur Penjualan to deduct, by date.
	OpenCustomerDeposits(ctx context.Context, customerID uuid.UUID) ([]OpenCustomerDeposit, error)
	// LastPrices are, for each Item and unit ever billed to the Customer, the unit price on the latest
	// POSTED Faktur Penjualan that bills it (GLOSSARY: Last Price).
	LastPrices(ctx context.Context, customerID uuid.UUID) ([]LastPrice, error)
	// ReviewSalesInvoice is what whoever is about to post a SUBMITTED Faktur Penjualan should look at,
	// and what is already in order; nothing of it holds the Posting back. Any other Document Status is
	// ErrVersionConflict.
	ReviewSalesInvoice(ctx context.Context, id uuid.UUID) (SalesInvoiceReview, error)
	// AllCustomers lists every Customer, active or not, ordered by code, e.g. to filter Sales
	// Invoices by one no longer active.
	AllCustomers(ctx context.Context) ([]CustomerRef, error)
	// CreateInvoiceHandover records that the POSTED invoices and deposits draft names, of a kind in
	// kinds, all of its one Customer and in no other handover that is not cancelled, are handed over
	// on its date, and numbers it
	// TTF/{YYYY}/{MM}/{SEQ:4} by that date. A *core.ValidationError names every field refused.
	CreateInvoiceHandover(ctx context.Context, by uuid.UUID, kinds HandoverKinds, draft InvoiceHandoverDraft) (InvoiceHandover, error)
	// InvoiceHandover reads one Invoice Handover with its invoices; ErrInvoiceHandoverNotFound if none.
	InvoiceHandover(ctx context.Context, id uuid.UUID) (InvoiceHandover, error)
	// InvoiceHandovers lists the Invoice Handovers matching filter, latest handover date first, one
	// page at a time.
	InvoiceHandovers(ctx context.Context, filter InvoiceHandoverFilter, page core.Page) (InvoiceHandoverPage, error)
	// RecordInvoiceHandoverReceipt records, or corrects, who received the papers and when: a date
	// from the handover date to today. Provided version is still current (ErrVersionConflict
	// otherwise) and the handover is not cancelled.
	RecordInvoiceHandoverReceipt(ctx context.Context, by uuid.UUID, id uuid.UUID, in HandoverReceiptInput, version int) (InvoiceHandover, error)
	// CancelInvoiceHandover cancels a handover for reason, which frees its invoices for another,
	// provided version is still current (ErrVersionConflict otherwise).
	CancelInvoiceHandover(ctx context.Context, by uuid.UUID, id uuid.UUID, reason string, version int) (InvoiceHandover, error)
	// InvoiceHandoverFormOptions lists what an Invoice Handover form may choose of the kinds given,
	// with the documents of customerID that no handover has when one is named.
	InvoiceHandoverFormOptions(ctx context.Context, kinds HandoverKinds, customerID *uuid.UUID) (InvoiceHandoverFormOptions, error)
	// InvoiceHandoverCustomers lists the Customers of every Invoice Handover, to filter their list by.
	InvoiceHandoverCustomers(ctx context.Context) ([]CustomerRef, error)
	// OpeningReceivables are the Saldo Awal Piutang.
	OpeningReceivables() OpeningReceivables
	// CustomerPayments are the Penerimaan Pelanggan.
	CustomerPayments() CustomerPayments
	// OpenInvoices lists the POSTED Sales Invoices and old invoices of a Customer dated on or
	// before asOf that still owe something, oldest due date first.
	OpenInvoices(ctx context.Context, customerID uuid.UUID, asOf time.Time) ([]OpenInvoice, error)
	// CustomerCredit is the Customer Credit (Kredit Pelanggan) of a Customer: the sources that
	// overpaid, oldest first, what each has left and which payments drew the rest. With asOf, only the
	// sources dated no later: the credit a payment of that date can draw. ErrCustomerNotFound when
	// there is no such Customer.
	CustomerCredit(ctx context.Context, customerID uuid.UUID, asOf *time.Time) (CustomerCredit, error)
	// ReceivablesAging is Umur Piutang: what each Customer owed on asOf, read in one snapshot as the
	// ledger stood that day (payments dated later and voids dated later are ignored), per open invoice
	// grouped by days past due, with the Customer's Kredit Pelanggan as a deduction. Its total is the
	// balance of AR_TRADE on asOf.
	ReceivablesAging(ctx context.Context, asOf time.Time) (ReceivablesAging, error)
	// CreditNotes are the Nota Kredit.
	CreditNotes() CreditNotes
	// CancellableLines lists the lines of a POSTED Sales Invoice with what POSTED Credit Notes cancelled of
	// each; ErrSalesInvoiceNotFound when there is no such POSTED invoice.
	CancellableLines(ctx context.Context, salesInvoiceID uuid.UUID) ([]CancellableLine, error)
	// CustomerRefunds are the Pengembalian Dana Pelanggan.
	CustomerRefunds() CustomerRefunds
}

var (
	ErrCustomerNotFound = core.NotFound("pelanggan tidak ditemukan")
	ErrVersionConflict  = core.ErrVersionConflict
	ErrItemNotFound     = core.ErrItemNotFound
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
	// PaymentTerm is how the Customer's invoices fall due and what they discount for early payment.
	PaymentTerm    finance.PaymentTermRef
	WithholdsPPh23 bool
	VATCollector   VATCollector
	IsActive       bool
	Version        int32
	CreatedAt      time.Time
	CreatedBy      core.UserRef
	UpdatedAt      time.Time
	UpdatedBy      core.UserRef
}

type CustomerFilter struct {
	// IsActive, when set, keeps only Customers with that status.
	IsActive *bool
	// Search, when not blank, keeps Customers whose code, name or NPWP contains it.
	Search string
	// Sort is code or name, "-" before it for downwards; empty is the list's own order.
	Sort string
}

// Total counts every match of the filter, not just this page.
type CustomerPage struct {
	Items []Customer
	Total int64
}

// CustomerFields is what a User fills in for a Customer, on create and on every change.
type CustomerFields struct {
	Name           string
	NPWP           string
	NITKU          string
	BillingAddress string
	// PaymentTermID is an active Payment Term, or the one the Customer already has.
	PaymentTermID  uuid.UUID
	WithholdsPPh23 bool
	// VATCollector blank is NONE.
	VATCollector VATCollector
}

// CustomerFormOptions is what a Customer form may choose.
type CustomerFormOptions struct {
	PaymentTerms []finance.PaymentTermRef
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

// Item is a core Item with what sales keeps for it (ADR 0014). RevenueAccount is nil only for
// an Item no sales form has saved yet, e.g. one a later module creates.
type Item struct {
	core.Item
	// RevenueAccount is credited by every Sales Invoice line of the Item; a line cannot
	// choose another.
	RevenueAccount *finance.AccountRef
	// DefaultTaxCode is what a new Sales Invoice line of the Item starts with; nil for none.
	DefaultTaxCode *finance.TaxCodeRef
}

// Total counts every match of the filter, not just this page.
type ItemPage struct {
	Items []Item
	Total int64
}

// ItemSalesSettingsInput is what a User chooses for an Item's sales.
type ItemSalesSettingsInput struct {
	RevenueAccountID uuid.UUID
	DefaultTaxCodeID *uuid.UUID
}

type NewItem struct {
	Code string
	Name string
	Unit string
	ItemSalesSettingsInput
}

// ItemChange replaces what may change on an Item: everything but its code and type.
type ItemChange struct {
	Name     string
	Unit     string
	IsActive bool
	Version  int
	ItemSalesSettingsInput
}

type ItemFormOptions struct {
	RevenueAccounts []finance.AccountRef
	TaxCodes        []finance.TaxCodeRef
}
