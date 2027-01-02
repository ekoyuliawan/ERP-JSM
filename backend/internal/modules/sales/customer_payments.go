package sales

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

var ErrCustomerPaymentNotFound = core.NotFound("penerimaan pelanggan tidak ditemukan")

// InvoiceKind says which book an open invoice is in.
type InvoiceKind string

const (
	// InvoiceKindSales is a Sales Invoice, named by its id.
	InvoiceKindSales InvoiceKind = "SALES_INVOICE"
	// InvoiceKindDeposit is a Uang Muka Pelanggan, named by its id and settled as a Sales Invoice is,
	// without early payment discount.
	InvoiceKindDeposit InvoiceKind = "CUSTOMER_DEPOSIT"
	// InvoiceKindOld is one old invoice of an Opening Receivable, named by the id of its row.
	InvoiceKindOld InvoiceKind = "OPENING_RECEIVABLE"
)

// noun is what a message calls one open item of the kind.
func (k InvoiceKind) noun() string {
	if k == InvoiceKindDeposit {
		return customerDepositDocument.noun
	}
	return salesInvoiceDocument.noun
}

// CustomerPaymentDraft is what a User fills in for a draft Customer Payment, on create and on
// every change. Allocations are numbered in the order given.
type CustomerPaymentDraft struct {
	CustomerID    uuid.UUID
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	// CashReceived (Tunai diterima) is the money that came into the Cash Account.
	CashReceived decimal.Decimal
	Reference    string
	Notes        string
	Allocations  []AllocationInput
}

// AllocationInput is the part of a payment that settles one open invoice. Settled (Dilunasi) is
// the sum of its four components; CreditUsed (Kredit dipakai) is drawn from the Customer's Customer
// Credit, oldest source first, when the payment is POSTED.
type AllocationInput struct {
	InvoiceKind   InvoiceKind
	InvoiceID     uuid.UUID
	Cash          decimal.Decimal
	Discount      decimal.Decimal
	PPh23Withheld decimal.Decimal
	CreditUsed    decimal.Decimal
}

// InvoiceRef names the open invoice an allocation settles as the invoice names itself.
type InvoiceRef struct {
	Kind InvoiceKind
	ID   uuid.UUID
	// Number is the official number of a Sales Invoice, or the number the old system gave an old invoice.
	Number      string
	InvoiceDate time.Time
	DueDate     time.Time
}

// CustomerPayment is a Customer Payment (GLOSSARY: Customer Payment, label Penerimaan Pelanggan).
type CustomerPayment struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the document is POSTED.
	Number *string
	Status finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	Customer      CustomerRef
	CashAccount   finance.CashAccountRef
	DocumentDate  time.Time
	CashReceived  decimal.Decimal
	Reference     string
	Notes         string
	Currency      finance.Currency
	ExchangeRate  decimal.Decimal
	Allocations   []PaymentAllocation
	// TotalSettled is Σ Settled of the allocations.
	TotalSettled decimal.Decimal
	// Overpayment (Lebih bayar) is the cash received beyond Σ Cash of the allocations: once POSTED, the
	// Customer's Customer Credit. Negative in a draft whose cash does not reach its allocations.
	Overpayment decimal.Decimal
	Version     int32
	Trail       finance.DocumentTrail
}

type PaymentAllocation struct {
	LineNo        int32
	Invoice       InvoiceRef
	Cash          decimal.Decimal
	Discount      decimal.Decimal
	PPh23Withheld decimal.Decimal
	CreditUsed    decimal.Decimal
	// Settled (Dilunasi) is Cash + Discount + PPh23Withheld + CreditUsed.
	Settled decimal.Decimal
	// Outstanding is what POSTED documents have left of the invoice now. Once the payment is POSTED or
	// VOIDED it is nil and PendingPayments is empty.
	Outstanding *decimal.Decimal
	// PendingPayments are the other SUBMITTED payments naming the invoice.
	PendingPayments []PendingPayment
}

// partyDocumentSortKeys are what the lists of a Customer's money documents sort by.
var partyDocumentSortKeys = []string{"code", "customer", "date", "total"}

// CustomerPaymentFilter keeps the Customer Payments matching every field set; nil fields keep
// all. Date ranges are inclusive.
type CustomerPaymentFilter struct {
	Own           finance.OwnFilter
	Status        *finance.DocumentStatus
	CustomerID    *uuid.UUID
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
	// Search keeps those whose number, draft code, Customer, referensi, or an invoice or Faktur Pajak number they
	// settle holds it, or whose Tunai diterima it writes.
	// While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *finance.DocumentQueue
	// Sort is one of partyDocumentSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

// CustomerPaymentSummary is one row of the Customer Payment list.
type CustomerPaymentSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned  bool
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	Customer      CustomerRef
	CashAccount   finance.CashAccountRef
	DocumentDate  time.Time
	Currency      finance.Currency
	CashReceived  decimal.Decimal
	TotalSettled  decimal.Decimal
}

// Total counts every match of the filter, not just this page.
type CustomerPaymentPage struct {
	Items   []CustomerPaymentSummary
	Total   int64
	Summary finance.ListSummary
}

// CustomerPaymentFormOptions is what a Customer Payment form may choose: the Base Currency, the
// Customers that are active or still owe something, and the active Cash Accounts, ordered by code.
type CustomerPaymentFormOptions struct {
	Currency     finance.Currency
	Customers    []CustomerRef
	CashAccounts []finance.CashAccountRef
}

// CustomerPaymentFilterOptions is what the Customer Payment list may filter by: every Customer
// and every Cash Account, active or not, ordered by code.
type CustomerPaymentFilterOptions struct {
	Customers    []CustomerRef
	CashAccounts []finance.CashAccountRef
}

// OpenInvoice is a POSTED Sales Invoice or old invoice (Faktur terbuka) of a Customer that still
// owes something on a date.
type OpenInvoice struct {
	Kind        InvoiceKind
	ID          uuid.UUID
	Number      string
	InvoiceDate time.Time
	DueDate     time.Time
	Total       decimal.Decimal
	Outstanding decimal.Decimal
	// EstimatedPPh23 is what is left of the invoice's Estimated PPh 23 after the PPh 23 withheld in
	// POSTED payments, never below 0; 0 for a Customer that does not withhold.
	EstimatedPPh23 decimal.Decimal
	// Discount is the early payment discount (Diskon pelunasan) the invoice's frozen Payment Term gives on
	// the date asked: its percent of Outstanding up to the last discount day, and 0 after it, for an
	// invoice whose term has no discount, and for an old invoice.
	Discount decimal.Decimal
	// PendingPayments are the SUBMITTED payments already naming the invoice.
	PendingPayments []PendingPayment
}

// CustomerPayments are the Penerimaan Pelanggan, as Service gives them out. Submit moves a DRAFT to
// SUBMITTED once it settles at least one invoice, each invoice is a POSTED one of the Customer dated
// by the receipt with at least the settled amount left, the cash allocated is the cash received, the
// Customer and Cash Account are active, AR_TRADE is mapped, and its journal passes every Posting
// Engine rule; any failure is one *finance.PostingRejectedError naming them all. Post runs every
// submit check again with the invoices locked, takes the PP/{kode}/{YYYY}/{MM}/{SEQ:4} number from
// the Cash Account's sequence and writes the Journal Entry: of two payments posting the same invoice
// at once, the one that would settle more than is left fails. Void's Jurnal Pembalik may not leave
// the Cash Account below zero, and gives the invoices it settled their balance back.
type CustomerPayments interface {
	finance.DocumentKind[CustomerPayment, CustomerPaymentFilter, CustomerPaymentPage, CustomerPaymentFormOptions, CustomerPaymentDraft]
	// FilterOptions lists what the Customer Payment list may filter by.
	FilterOptions(ctx context.Context) (CustomerPaymentFilterOptions, error)
}

type customerPayments struct {
	*service
	finance.DocumentSteps[CustomerPayment]
}

func (s *service) CustomerPayments() CustomerPayments {
	docs := customerPayments{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceCustomerPayment, docs.Get)
	return docs
}

// Create saves draft as a new DRAFT with a temporary DRAFT-xxxx code, in the Base Currency at
// rate 1.
func (s customerPayments) Create(ctx context.Context, by uuid.UUID, draft CustomerPaymentDraft) (CustomerPayment, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		if err := s.validateCustomerPaymentDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return err
		}
		n, err := q.NextCustomerPaymentDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCustomerPayment(ctx, store.InsertCustomerPaymentParams{
			DraftCode:     finance.DraftCode(n),
			CustomerID:    draft.CustomerID,
			CashAccountID: draft.CashAccountID,
			DocumentDate:  draft.DocumentDate,
			CashReceived:  draft.CashReceived,
			Reference:     core.OptionalText(draft.Reference),
			Notes:         core.OptionalText(draft.Notes),
			CurrencyCode:  currency.Code,
			ExchangeRate:  currency.ExchangeRate,
			Now:           s.now(),
			By:            by,
		})
		if err != nil {
			return fmt.Errorf("insert customer payment: %w", err)
		}
		return insertAllocations(ctx, q, id, draft.Allocations)
	})
	if err != nil {
		return CustomerPayment{}, fmt.Errorf("create customer payment: %w", err)
	}
	return s.Get(ctx, id)
}

// Update replaces the header and every allocation of a DRAFT, provided version is still
// current; otherwise it fails with ErrVersionConflict, before draft is validated.
func (s customerPayments) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CustomerPaymentDraft, version int) (CustomerPayment, error) {
	// The draft is validated once the document is locked at its current version, so a stale edit
	// is a version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, paymentRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		if err := s.validateCustomerPaymentDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return 0, err
		}
		rows, err := q.UpdateCustomerPayment(ctx, store.UpdateCustomerPaymentParams{
			ID: id, Version: w.Version, CustomerID: draft.CustomerID, CashAccountID: draft.CashAccountID,
			DocumentDate: draft.DocumentDate, CashReceived: draft.CashReceived,
			Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes), Now: w.At, By: w.By,
		})
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteCustomerPaymentAllocations(ctx, id); err != nil {
			return 0, fmt.Errorf("delete customer payment allocations: %w", err)
		}
		return rows, insertAllocations(ctx, q, id, draft.Allocations)
	})
	if err != nil {
		return CustomerPayment{}, err
	}
	return s.Get(ctx, id)
}

func insertAllocations(ctx context.Context, q *store.Queries, id uuid.UUID, allocations []AllocationInput) error {
	for i, a := range allocations {
		params := store.InsertCustomerPaymentAllocationParams{
			CustomerPaymentID: id,
			LineNo:            int32(i + 1), //nolint:gosec // a draft holds far fewer allocations than int32.
			Cash:              a.Cash, Discount: a.Discount, Pph23Withheld: a.PPh23Withheld, CreditUsed: a.CreditUsed,
		}
		if a.InvoiceKind != InvoiceKindOld {
			params.SalesInvoiceID = &a.InvoiceID
		} else {
			params.OpeningReceivableLineID = &a.InvoiceID
		}
		if err := q.InsertCustomerPaymentAllocation(ctx, params); err != nil {
			return fmt.Errorf("insert customer payment allocation %d: %w", i+1, err)
		}
	}
	return nil
}

// partyFieldErrors is what refuses the Customer and the Cash Account of a draft of money in or out; an
// inactive Customer only where activeCustomer asks for an active one, as money paid back does. Both
// stay as they are until tx ends. The account is locked first, as posting and voiding lock it before the
// Customer: a save that held the Customer and waited for the account would deadlock with one of them.
func (s *service) partyFieldErrors(ctx context.Context, tx pgx.Tx, customerID, cashAccountID uuid.UUID, activeCustomer bool) ([]core.FieldError, error) {
	var cashFields []core.FieldError
	if cashAccountID == uuid.Nil {
		cashFields = []core.FieldError{{Field: "cash_account_id", Message: "wajib diisi"}}
	} else {
		found, err := s.finance.LockCashAccountRefs(ctx, tx, []uuid.UUID{cashAccountID})
		if err != nil {
			return nil, err
		}
		if _, ok := found[cashAccountID]; !ok {
			cashFields = []core.FieldError{{Field: "cash_account_id", Message: finance.ErrCashAccountNotFound.Error()}}
		}
	}
	fields, err := customerFieldErrors(ctx, s.q.WithTx(tx), customerID, activeCustomer)
	if err != nil {
		return nil, err
	}
	return append(fields, cashFields...), nil
}

// validateCustomerPaymentDraft trims draft and rejects, with every problem at once, what no draft
// may hold: a Customer or Cash Account that is not a registered one, an invoice that does not
// exist or is named twice, an amount no payment can have. Whether the invoices are open and the
// Customer's, whether the cash adds up and whether the Cash Account is active wait for submit
// and post. Customer and Cash Account stay as they are until tx ends.
func (s *service) validateCustomerPaymentDraft(ctx context.Context, tx pgx.Tx, draft *CustomerPaymentDraft, currency finance.Currency) error {
	q := s.q.WithTx(tx)
	var fields []core.FieldError
	draft.Reference, draft.Notes = strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	fields = append(fields, finance.AmountFieldErrors("cash_received", draft.CashReceived, currency)...)
	partyFields, err := s.partyFieldErrors(ctx, tx, draft.CustomerID, draft.CashAccountID, false)
	if err != nil {
		return err
	}
	fields = append(fields, partyFields...)
	if len(draft.Allocations) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "allocations", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return &core.ValidationError{Fields: fields}
	}
	allocationFields, err := allocationFieldErrors(ctx, q, draft.Allocations, currency)
	if err != nil {
		return err
	}
	if fields = append(fields, allocationFields...); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

func allocationFieldErrors(ctx context.Context, q *store.Queries, allocations []AllocationInput, currency finance.Currency) ([]core.FieldError, error) {
	var fields []core.FieldError
	var salesIDs, oldIDs []uuid.UUID
	for _, a := range allocations {
		switch a.InvoiceKind {
		case InvoiceKindSales, InvoiceKindDeposit:
			salesIDs = append(salesIDs, a.InvoiceID)
		case InvoiceKindOld:
			oldIDs = append(oldIDs, a.InvoiceID)
		}
	}
	exists := map[InvoiceKind]map[uuid.UUID]bool{InvoiceKindSales: {}, InvoiceKindDeposit: {}, InvoiceKindOld: {}}
	sales, err := q.ExistingSalesInvoiceIDs(ctx, salesIDs)
	if err != nil {
		return nil, fmt.Errorf("find sales invoices: %w", err)
	}
	for _, row := range sales {
		exists[InvoiceKind(row.Kind)][row.ID] = true
	}
	old, err := q.ExistingOldInvoiceIDs(ctx, oldIDs)
	if err != nil {
		return nil, fmt.Errorf("find old invoices: %w", err)
	}
	for _, id := range old {
		exists[InvoiceKindOld][id] = true
	}
	type invoiceKey struct {
		kind InvoiceKind
		id   uuid.UUID
	}
	seen := map[invoiceKey]bool{}
	for i, a := range allocations {
		at := func(field string) string { return fmt.Sprintf("allocations.%d.%s", i, field) }
		switch {
		case exists[a.InvoiceKind] == nil:
			fields = append(fields, core.FieldError{Field: at("invoice_kind"), Message: "harus SALES_INVOICE, CUSTOMER_DEPOSIT, atau OPENING_RECEIVABLE"})
		case !exists[a.InvoiceKind][a.InvoiceID]:
			fields = append(fields, core.FieldError{Field: at("invoice_id"), Message: "harus " + a.InvoiceKind.noun() + " yang terdaftar"})
		case seen[invoiceKey{a.InvoiceKind, a.InvoiceID}]:
			fields = append(fields, core.FieldError{Field: at("invoice_id"), Message: a.InvoiceKind.noun() + " ini sudah ada di dokumen ini"})
		}
		seen[invoiceKey{a.InvoiceKind, a.InvoiceID}] = true
		fields = append(fields, finance.AmountFieldErrors(at("cash"), a.Cash, currency)...)
		fields = append(fields, finance.AmountFieldErrors(at("discount"), a.Discount, currency)...)
		if a.InvoiceKind == InvoiceKindDeposit && a.Discount.IsPositive() {
			fields = append(fields, core.FieldError{Field: at("discount"), Message: "Uang Muka Pelanggan tidak dapat diberi diskon pelunasan"})
		}
		fields = append(fields, finance.AmountFieldErrors(at("pph23_withheld"), a.PPh23Withheld, currency)...)
		fields = append(fields, finance.AmountFieldErrors(at("credit_used"), a.CreditUsed, currency)...)
		if a.Cash.IsZero() && a.Discount.IsZero() && a.PPh23Withheld.IsZero() && a.CreditUsed.IsZero() {
			fields = append(fields, core.FieldError{Field: at("cash"), Message: "harus lebih dari 0"})
		}
	}
	return fields, nil
}

// invoiceStanding is how an invoice stands for a payment not posted yet.
type invoiceStanding struct {
	outstanding decimal.Decimal
	pending     []PendingPayment
}

// allocationInvoiceID is the invoice an allocation names, a Sales Invoice or an old invoice.
func allocationInvoiceID(a store.ListCustomerPaymentAllocationsRow) uuid.UUID {
	if a.SalesInvoiceID != nil {
		return *a.SalesInvoiceID
	}
	if a.OpeningReceivableLineID != nil {
		return *a.OpeningReceivableLineID
	}
	return uuid.Nil
}

// invoiceStandings is how each invoice the allocations name stands for the payment paymentID.
func invoiceStandings(
	ctx context.Context, q *store.Queries, paymentID uuid.UUID, allocations []store.ListCustomerPaymentAllocationsRow,
) (map[uuid.UUID]invoiceStanding, error) {
	ids := make([]uuid.UUID, 0, len(allocations))
	for _, a := range allocations {
		ids = append(ids, allocationInvoiceID(a))
	}
	reductions, err := invoiceReductions(ctx, q, paymentID, ids...)
	if err != nil {
		return nil, err
	}
	pending, err := pendingPayments(ctx, q, paymentID, ids...)
	if err != nil {
		return nil, err
	}
	standings := make(map[uuid.UUID]invoiceStanding, len(allocations))
	for _, a := range allocations {
		id := allocationInvoiceID(a)
		standings[id] = invoiceStanding{outstanding: a.InvoiceTotal.Sub(finance.PostedTotal(reductions[id])), pending: pending[id]}
	}
	return standings, nil
}

// Get reads one with its allocations; ErrCustomerPaymentNotFound if none.
func (s customerPayments) Get(ctx context.Context, id uuid.UUID) (CustomerPayment, error) {
	var (
		row      store.GetCustomerPaymentRow
		rows     []store.ListCustomerPaymentAllocationsRow
		required bool
		standing map[uuid.UUID]invoiceStanding
	)
	trail, err := s.readWithTrail(ctx, "customer payment", func(tx pgx.Tx, q *store.Queries) (finance.DocumentTrailRecord, error) {
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceCustomerPayment); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetCustomerPayment(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return finance.DocumentTrailRecord{}, ErrCustomerPaymentNotFound
		}
		if err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read customer payment: %w", err)
		}
		if rows, err = q.ListCustomerPaymentAllocations(ctx, id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read customer payment allocations: %w", err)
		}
		if status := finance.DocumentStatus(row.Status); status == finance.DocumentDraft || status == finance.DocumentSubmitted {
			if standing, err = invoiceStandings(ctx, q, id, rows); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
		}
		return paymentTrailRecord(row), nil
	})
	if err != nil {
		return CustomerPayment{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CustomerPayment{}, err
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, []uuid.UUID{row.CashAccountID})
	if err != nil {
		return CustomerPayment{}, fmt.Errorf("read the cash account of customer payment %s: %w", id, err)
	}
	cashAccount, ok := cashAccounts[row.CashAccountID]
	if !ok {
		return CustomerPayment{}, fmt.Errorf("customer payment %s: %w", id, finance.ErrCashAccountNotFound)
	}
	allocations := make([]PaymentAllocation, 0, len(rows))
	total, cash := decimal.Zero, decimal.Zero
	for _, a := range rows {
		invoice := InvoiceRef{Kind: InvoiceKind(a.InvoiceKind), ID: allocationInvoiceID(a), Number: a.InvoiceNumber, InvoiceDate: a.InvoiceDate, DueDate: a.DueDate}
		allocation := PaymentAllocation{
			LineNo: a.LineNo, Invoice: invoice, Cash: a.Cash, Discount: a.Discount, PPh23Withheld: a.Pph23Withheld,
			CreditUsed: a.CreditUsed, Settled: a.Settled,
		}
		if found, ok := standing[invoice.ID]; ok {
			allocation.Outstanding, allocation.PendingPayments = &found.outstanding, found.pending
		}
		allocations = append(allocations, allocation)
		total = total.Add(a.Settled)
		cash = cash.Add(a.Cash)
	}
	return CustomerPayment{
		ID:            row.ID,
		DraftCode:     row.DraftCode,
		Number:        row.Number,
		Status:        finance.DocumentStatus(row.Status),
		ApprovalState: finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		Customer:      CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		CashAccount:   cashAccount,
		DocumentDate:  row.DocumentDate,
		CashReceived:  row.CashReceived,
		Reference:     db.TextOf(row.Reference),
		Notes:         db.TextOf(row.Notes),
		Currency:      currency,
		ExchangeRate:  row.ExchangeRate,
		Allocations:   allocations,
		TotalSettled:  total,
		Overpayment:   row.CashReceived.Sub(cash),
		Version:       row.Version,
		Trail:         trail,
	}, nil
}

// List is the Customer Payments matching filter, latest document date first, one page at a time.
func (s customerPayments) List(ctx context.Context, filter CustomerPaymentFilter, page core.Page) (CustomerPaymentPage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return CustomerPaymentPage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.UnowedQueues, filter.Sort, partyDocumentSortKeys...); err != nil {
		return CustomerPaymentPage{}, err
	}
	match := store.SummarizeCustomerPaymentsParams{
		CustomerID: filter.CustomerID, CashAccountID: filter.CashAccountID,
		DateFrom: filter.DateFrom, DateTo: filter.DateTo, SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		match.Status = &status
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	listed := store.ListCustomerPaymentsParams{
		Status: match.Status, CustomerID: match.CustomerID, CashAccountID: match.CashAccountID,
		DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
		SearchAmount: match.SearchAmount,
		CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
		PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := readList(ctx, s.service, "customer payments",
		(*store.Queries).ListCustomerPayments, &listed,
		(*store.Queries).SummarizeCustomerPayments, &match,
		s.queueRulesOfKind(ctx, JournalSourceCustomerPayment,
			[]*bool{&listed.ApprovalRequired, &match.ApprovalRequired},
			[]*bool{&listed.ForbidOwnPosting, &match.ForbidOwnPosting}),
	)
	if err != nil {
		return CustomerPaymentPage{}, fmt.Errorf("read customer payment page: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.CashAccountID)
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, ids)
	if err != nil {
		return CustomerPaymentPage{}, fmt.Errorf("read the cash accounts of customer payments: %w", err)
	}
	items := make([]CustomerPaymentSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CustomerPaymentPage{}, err
		}
		cashAccount, ok := cashAccounts[row.CashAccountID]
		if !ok {
			return CustomerPaymentPage{}, fmt.Errorf("customer payment %s: %w", row.ID, finance.ErrCashAccountNotFound)
		}
		items = append(items, CustomerPaymentSummary{
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Customer:    CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			CashAccount: cashAccount, DocumentDate: row.DocumentDate, Currency: currency,
			CashReceived: row.CashReceived, TotalSettled: row.TotalSettled,
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return CustomerPaymentPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// FormOptions lists what a Customer Payment form may choose.
func (s customerPayments) FormOptions(ctx context.Context) (CustomerPaymentFormOptions, error) {
	var (
		currency  finance.Currency
		customers []store.ListReceivableCustomerRefsRow
	)
	// One snapshot, so the currency and the Customers on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("customer payment currency: %w", err)
		}
		currency = documentCurrency.Currency
		if customers, err = s.q.WithTx(tx).ListReceivableCustomerRefs(ctx); err != nil {
			return fmt.Errorf("list receivable customers: %w", err)
		}
		return nil
	})
	if err != nil {
		return CustomerPaymentFormOptions{}, err
	}
	cashAccounts, err := s.finance.ActiveCashAccounts(ctx)
	if err != nil {
		return CustomerPaymentFormOptions{}, fmt.Errorf("list active cash accounts: %w", err)
	}
	options := CustomerPaymentFormOptions{Currency: currency, Customers: make([]CustomerRef, 0, len(customers)), CashAccounts: cashAccounts}
	for _, row := range customers {
		options.Customers = append(options.Customers, CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name})
	}
	return options, nil
}

func (s customerPayments) FilterOptions(ctx context.Context) (CustomerPaymentFilterOptions, error) {
	customers, err := s.AllCustomers(ctx)
	if err != nil {
		return CustomerPaymentFilterOptions{}, err
	}
	cashAccounts, err := s.finance.AllCashAccounts(ctx)
	if err != nil {
		return CustomerPaymentFilterOptions{}, fmt.Errorf("list cash accounts: %w", err)
	}
	return CustomerPaymentFilterOptions{Customers: customers, CashAccounts: cashAccounts}, nil
}

func (s *service) OpenInvoices(ctx context.Context, customerID uuid.UUID, asOf time.Time) ([]OpenInvoice, error) {
	if asOf.IsZero() {
		return nil, &core.ValidationError{Fields: []core.FieldError{{Field: "date", Message: "wajib diisi"}}}
	}
	var (
		rows     []store.ListOpenInvoicesRow
		customer store.GetCustomerRow
		currency finance.Currency
		lines    []store.ListLinesOfSalesInvoicesRow
		pending  map[uuid.UUID][]PendingPayment
	)
	// One snapshot, so the invoices, what payments settled of them and their lines are of one moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		if customer, err = q.GetCustomer(ctx, customerID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("read customer: %w", err)
		}
		if rows, err = q.ListOpenInvoices(ctx, store.ListOpenInvoicesParams{CustomerID: customerID, AsOf: asOf}); err != nil {
			return fmt.Errorf("list open invoices: %w", err)
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, row := range rows {
			ids = append(ids, row.ID)
		}
		if pending, err = pendingPayments(ctx, q, uuid.Nil, ids...); err != nil {
			return err
		}
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("open invoice currency: %w", err)
		}
		currency = documentCurrency.Currency
		lines, err = q.ListLinesOfSalesInvoices(ctx, salesInvoiceIDs(rows))
		if err != nil {
			return fmt.Errorf("read the lines of the open sales invoices: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	// A Tax Code's rule never changes once made, so resolving it after the snapshot reads what the
	// snapshot's lines were priced with.
	estimates, err := s.salesInvoiceEstimates(ctx, lines, currency)
	if err != nil {
		return nil, err
	}
	invoices := make([]OpenInvoice, 0, len(rows))
	for _, r := range rows {
		invoice := OpenInvoice{
			Kind: InvoiceKind(r.Kind), ID: r.ID, Number: r.Number, InvoiceDate: r.InvoiceDate, DueDate: r.DueDate,
			Total: r.Total, Outstanding: r.Outstanding, Discount: finance.EarlyPaymentDiscountOn(r.Outstanding, r.TermDiscountPercent, r.TermDiscountDays, r.InvoiceDate, asOf, currency),
			PendingPayments: pending[r.ID],
		}
		if customer.WithholdsPph23 {
			estimate := r.EstimatedPph23
			if r.Kind != string(InvoiceKindOld) {
				estimate = afterDeposit(estimates[r.ID], r.DepositPph23)
			}
			invoice.EstimatedPPh23 = decimal.Min(decimal.Max(estimate.Sub(r.Withheld), decimal.Zero), r.Outstanding)
		}
		invoices = append(invoices, invoice)
	}
	return invoices, nil
}

func salesInvoiceIDs(rows []store.ListOpenInvoicesRow) []uuid.UUID {
	var ids []uuid.UUID
	for _, r := range rows {
		if r.Kind != string(InvoiceKindOld) {
			ids = append(ids, r.ID)
		}
	}
	return ids
}

// salesInvoiceEstimates is the Estimated PPh 23 of each Sales Invoice among lines, worked out as a
// draft is priced but on what POSTED Credit Notes left of each line: no invoice is read one line at a time.
func (s *service) salesInvoiceEstimates(ctx context.Context, lines []store.ListLinesOfSalesInvoicesRow, currency finance.Currency) (map[uuid.UUID]decimal.Decimal, error) {
	var taxCodeIDs []uuid.UUID
	for _, l := range lines {
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
	}
	taxCodes, err := s.finance.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	byInvoice := map[uuid.UUID][]pph23Line{}
	for _, l := range lines {
		taxCode := taxCodes[*l.TaxCodeID]
		byInvoice[l.SalesInvoiceID] = append(byInvoice[l.SalesInvoiceID], pph23Line{Rule: &taxCode.TaxRule, Amount: l.Amount, Cancelled: l.Cancelled})
	}
	estimates := make(map[uuid.UUID]decimal.Decimal, len(byInvoice))
	for id, invoiceLines := range byInvoice {
		estimates[id] = estimatedPPh23Of(invoiceLines, currency)
	}
	return estimates, nil
}

func paymentTrailRecord(row store.GetCustomerPaymentRow) finance.DocumentTrailRecord {
	return finance.DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		ApprovedAt: row.ApprovedAt, ApprovedByUserID: row.ApprovedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
		ReturnedAt:             row.ReturnedAt, ReturnedByUserID: row.ReturnedByUserID, ReturnReason: row.ReturnReason,
	}
}
