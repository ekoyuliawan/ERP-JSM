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
	// CreateOpeningReceivable saves draft as a new DRAFT Opening Receivable with a temporary
	// DRAFT-xxxx code, in the Base Currency at rate 1, its total worked out by the server.
	CreateOpeningReceivable(ctx context.Context, by uuid.UUID, draft OpeningReceivableDraft) (OpeningReceivable, error)
	// OpeningReceivables lists the Opening Receivables matching filter, latest document date
	// first, one page at a time.
	OpeningReceivables(ctx context.Context, filter OpeningReceivableFilter, page core.Page) (OpeningReceivablePage, error)
	// OpeningReceivable reads one Opening Receivable with its lines; ErrOpeningReceivableNotFound
	// if none.
	OpeningReceivable(ctx context.Context, id uuid.UUID) (OpeningReceivable, error)
	// UpdateOpeningReceivable replaces the header and every line of a DRAFT, provided version is
	// still current; otherwise it fails with ErrVersionConflict, before draft is validated.
	UpdateOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, draft OpeningReceivableDraft, version int) (OpeningReceivable, error)
	// DeleteOpeningReceivable removes a DRAFT with its lines, provided version is still current.
	DeleteOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitOpeningReceivable moves a DRAFT to SUBMITTED in one transaction once it has a row, each
	// Customer is active, no old invoice number is one a POSTED Opening Receivable already holds
	// for the Customer, AR_TRADE and OPENING_BALANCE_EQUITY are mapped, and its journal passes
	// every Posting Engine rule. Any failure is one *finance.PostingRejectedError naming them all.
	SubmitOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningReceivable, error)
	// PostOpeningReceivable moves a SUBMITTED document to POSTED in one transaction: every submit
	// check runs again with its Customers locked, it takes its SAP/{YYYY}/{SEQ:4} number, and the
	// Posting Engine writes its Journal Entry.
	PostOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (OpeningReceivable, error)
	// VoidOpeningReceivable voids a POSTED document with a Jurnal Pembalik on void.Date.
	VoidOpeningReceivable(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (OpeningReceivable, error)
	// ReturnOpeningReceivableToDraft sends a SUBMITTED document back to DRAFT.
	ReturnOpeningReceivableToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (OpeningReceivable, error)
	// OpeningReceivableFormOptions lists what an Opening Receivable form may choose.
	OpeningReceivableFormOptions(ctx context.Context) (OpeningReceivableFormOptions, error)
	// CreateCustomerPayment saves draft as a new DRAFT Customer Payment (Penerimaan Pelanggan) with
	// a temporary DRAFT-xxxx code, in the Base Currency at rate 1.
	CreateCustomerPayment(ctx context.Context, by uuid.UUID, draft CustomerPaymentDraft) (CustomerPayment, error)
	// CustomerPayments lists the Customer Payments matching filter, latest document date first,
	// one page at a time.
	CustomerPayments(ctx context.Context, filter CustomerPaymentFilter, page core.Page) (CustomerPaymentPage, error)
	// CustomerPayment reads one Customer Payment with its allocations; ErrCustomerPaymentNotFound
	// if none.
	CustomerPayment(ctx context.Context, id uuid.UUID) (CustomerPayment, error)
	// UpdateCustomerPayment replaces the header and every allocation of a DRAFT, provided version
	// is still current; otherwise it fails with ErrVersionConflict, before draft is validated.
	UpdateCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CustomerPaymentDraft, version int) (CustomerPayment, error)
	// DeleteCustomerPayment removes a DRAFT with its allocations, provided version is still current.
	DeleteCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitCustomerPayment moves a DRAFT to SUBMITTED in one transaction once it settles at
	// least one invoice, each invoice is a POSTED one of the Customer dated by the receipt with at
	// least the settled amount left, the cash allocated is the cash received, the Customer and
	// Cash Account are active, AR_TRADE is mapped, and its journal passes every Posting Engine rule.
	// Any failure is one *finance.PostingRejectedError naming them all.
	SubmitCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerPayment, error)
	// PostCustomerPayment moves a SUBMITTED document to POSTED in one transaction: every submit
	// check runs again with the invoices locked, it takes its PP/{kode}/{YYYY}/{MM}/{SEQ:4}
	// number from its Cash Account's sequence, and the Posting Engine writes its Journal Entry. Of
	// two payments posting the same invoice at once, the one that would settle more than is left fails.
	PostCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerPayment, error)
	// VoidCustomerPayment voids a POSTED document with a Jurnal Pembalik on void.Date, which may
	// not leave the Cash Account below zero; the invoices it settled get their balance back.
	VoidCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (CustomerPayment, error)
	// ReturnCustomerPaymentToDraft sends a SUBMITTED document back to DRAFT.
	ReturnCustomerPaymentToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (CustomerPayment, error)
	// CustomerPaymentFormOptions lists what a Customer Payment form may choose.
	CustomerPaymentFormOptions(ctx context.Context) (CustomerPaymentFormOptions, error)
	// CustomerPaymentFilterOptions lists what the Customer Payment list may filter by.
	CustomerPaymentFilterOptions(ctx context.Context) (CustomerPaymentFilterOptions, error)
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
	// CreateCreditNote saves draft as a new DRAFT Credit Note (Nota Kredit) with a temporary draft code,
	// pricing each line from the value it cancels with the Tax Code of its invoice line.
	CreateCreditNote(ctx context.Context, by uuid.UUID, draft CreditNoteDraft) (CreditNote, error)
	// CreditNotes lists the Credit Notes matching filter, latest document date first, with the total
	// number of matches.
	CreditNotes(ctx context.Context, filter CreditNoteFilter, page core.Page) (CreditNotePage, error)
	// CreditNote reads one Credit Note with its lines; ErrCreditNoteNotFound when there is none.
	CreditNote(ctx context.Context, id uuid.UUID) (CreditNote, error)
	// UpdateCreditNote replaces the header and every line of a DRAFT, provided version is still current.
	UpdateCreditNote(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CreditNoteDraft, version int) (CreditNote, error)
	// DeleteCreditNote removes a DRAFT with its lines, provided version is still current.
	DeleteCreditNote(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitCreditNote moves a DRAFT to SUBMITTED in one transaction once each line is within what is left
	// of its invoice line and the Total within what the invoice still owes.
	SubmitCreditNote(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CreditNote, error)
	// PostCreditNote moves a SUBMITTED document to POSTED in one transaction: every submit check runs
	// again with the invoice and its lines locked, the document gets its number, and its Journal Entry is
	// written. From then on its Total is off what the invoice owes.
	PostCreditNote(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CreditNote, error)
	// VoidCreditNote voids a POSTED document with a Jurnal Pembalik on void.Date, which gives the invoice
	// its balance back.
	VoidCreditNote(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (CreditNote, error)
	// ReturnCreditNoteToDraft sends a SUBMITTED document back to DRAFT.
	ReturnCreditNoteToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (CreditNote, error)
	// CreditNoteFormOptions lists what a Credit Note form may choose.
	CreditNoteFormOptions(ctx context.Context) (CreditNoteFormOptions, error)
	// CancellableLines lists the lines of a POSTED Sales Invoice with what POSTED Credit Notes cancelled of
	// each; ErrSalesInvoiceNotFound when there is no such POSTED invoice.
	CancellableLines(ctx context.Context, salesInvoiceID uuid.UUID) ([]CancellableLine, error)
	// CreateCustomerRefund saves draft as a new DRAFT Customer Refund (Pengembalian Dana Pelanggan) with a
	// temporary draft code.
	CreateCustomerRefund(ctx context.Context, by uuid.UUID, draft CustomerRefundDraft) (CustomerRefund, error)
	// CustomerRefunds lists the Customer Refunds matching filter, latest document date first, with the
	// total number of matches.
	CustomerRefunds(ctx context.Context, filter CustomerRefundFilter, page core.Page) (CustomerRefundPage, error)
	// CustomerRefund reads one Customer Refund; ErrCustomerRefundNotFound when there is none.
	CustomerRefund(ctx context.Context, id uuid.UUID) (CustomerRefund, error)
	// UpdateCustomerRefund replaces a DRAFT, provided version is still current.
	UpdateCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CustomerRefundDraft, version int) (CustomerRefund, error)
	// DeleteCustomerRefund removes a DRAFT, provided version is still current.
	DeleteCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error
	// SubmitCustomerRefund moves a DRAFT to SUBMITTED in one transaction once the amount is within the
	// Customer Credit available on the document's date.
	SubmitCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerRefund, error)
	// PostCustomerRefund moves a SUBMITTED document to POSTED in one transaction: every submit check runs
	// again with the credit sources locked and the Cash Account FOR UPDATE, the document gets its number
	// from its Cash Account's sequence, its Journal Entry is written, and the credit it draws is recorded
	// per source, oldest first. Two refunds posting together never draw the same credit twice.
	PostCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerRefund, error)
	// VoidCustomerRefund voids a POSTED document with a Jurnal Pembalik on void.Date, which gives the credit
	// it drew back to its sources.
	VoidCustomerRefund(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (CustomerRefund, error)
	// ReturnCustomerRefundToDraft sends a SUBMITTED document back to DRAFT.
	ReturnCustomerRefundToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (CustomerRefund, error)
	// CustomerRefundFormOptions lists what a Customer Refund form may choose.
	CustomerRefundFormOptions(ctx context.Context) (CustomerRefundFormOptions, error)
	// CustomerRefundFilterOptions lists what the Customer Refund list may filter by.
	CustomerRefundFilterOptions(ctx context.Context) (CustomerRefundFilterOptions, error)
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
