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
	// InvoiceKindOld is one old invoice of an Opening Receivable, named by the id of its row.
	InvoiceKindOld InvoiceKind = "OPENING_RECEIVABLE"
)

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
	Number       *string
	Status       finance.DocumentStatus
	Customer     CustomerRef
	CashAccount  finance.CashAccountRef
	DocumentDate time.Time
	CashReceived decimal.Decimal
	Reference    string
	Notes        string
	Currency     finance.Currency
	ExchangeRate decimal.Decimal
	Allocations  []PaymentAllocation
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
}

// CustomerPaymentFilter keeps the Customer Payments matching every field set; nil fields keep
// all. Date ranges are inclusive.
type CustomerPaymentFilter struct {
	Status        *finance.DocumentStatus
	CustomerID    *uuid.UUID
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
}

// CustomerPaymentSummary is one row of the Customer Payment list.
type CustomerPaymentSummary struct {
	ID           uuid.UUID
	DraftCode    string
	Number       *string
	Status       finance.DocumentStatus
	Customer     CustomerRef
	CashAccount  finance.CashAccountRef
	DocumentDate time.Time
	Currency     finance.Currency
	CashReceived decimal.Decimal
	TotalSettled decimal.Decimal
}

// Total counts every match of the filter, not just this page.
type CustomerPaymentPage struct {
	Items []CustomerPaymentSummary
	Total int64
}

// CustomerPaymentFormOptions is what a Customer Payment form may choose: the Base Currency, the
// active Customers and the active Cash Accounts, ordered by code.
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
}

func (s *service) CreateCustomerPayment(ctx context.Context, by uuid.UUID, draft CustomerPaymentDraft) (CustomerPayment, error) {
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
			Reference:     optional(draft.Reference),
			Notes:         optional(draft.Notes),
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
	return s.CustomerPayment(ctx, id)
}

func (s *service) UpdateCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CustomerPaymentDraft, version int) (CustomerPayment, error) {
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
			Reference: optional(draft.Reference), Notes: optional(draft.Notes), Now: w.At, By: w.By,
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
	return s.paymentAfter(ctx, id, err)
}

func insertAllocations(ctx context.Context, q *store.Queries, id uuid.UUID, allocations []AllocationInput) error {
	for i, a := range allocations {
		params := store.InsertCustomerPaymentAllocationParams{
			CustomerPaymentID: id,
			LineNo:            int32(i + 1), //nolint:gosec // a draft holds far fewer allocations than int32.
			Cash:              a.Cash, Discount: a.Discount, Pph23Withheld: a.PPh23Withheld, CreditUsed: a.CreditUsed,
		}
		if a.InvoiceKind == InvoiceKindSales {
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
	fields = append(fields, amountFieldErrors("cash_received", draft.CashReceived, currency)...)
	if draft.CustomerID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "customer_id", Message: "wajib diisi"})
	} else {
		customers, err := q.LockOpeningCustomersShared(ctx, []uuid.UUID{draft.CustomerID})
		if err != nil {
			return fmt.Errorf("lock customer: %w", err)
		}
		switch {
		case len(customers) == 0:
			fields = append(fields, core.FieldError{Field: "customer_id", Message: "harus Pelanggan yang terdaftar"})
		case !customers[0].IsActive:
			fields = append(fields, core.FieldError{Field: "customer_id", Message: "harus Pelanggan yang aktif"})
		}
	}
	if draft.CashAccountID == uuid.Nil {
		fields = append(fields, core.FieldError{Field: "cash_account_id", Message: "wajib diisi"})
	} else {
		found, err := s.finance.LockCashAccountRefs(ctx, tx, []uuid.UUID{draft.CashAccountID})
		if err != nil {
			return err
		}
		if _, ok := found[draft.CashAccountID]; !ok {
			fields = append(fields, core.FieldError{Field: "cash_account_id", Message: finance.ErrCashAccountNotFound.Error()})
		}
	}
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
		case InvoiceKindSales:
			salesIDs = append(salesIDs, a.InvoiceID)
		case InvoiceKindOld:
			oldIDs = append(oldIDs, a.InvoiceID)
		}
	}
	exists := map[InvoiceKind]map[uuid.UUID]bool{InvoiceKindSales: {}, InvoiceKindOld: {}}
	sales, err := q.ExistingSalesInvoiceIDs(ctx, salesIDs)
	if err != nil {
		return nil, fmt.Errorf("find sales invoices: %w", err)
	}
	for _, id := range sales {
		exists[InvoiceKindSales][id] = true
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
		case a.InvoiceKind != InvoiceKindSales && a.InvoiceKind != InvoiceKindOld:
			fields = append(fields, core.FieldError{Field: at("invoice_kind"), Message: "harus SALES_INVOICE atau OPENING_RECEIVABLE"})
		case !exists[a.InvoiceKind][a.InvoiceID]:
			fields = append(fields, core.FieldError{Field: at("invoice_id"), Message: "harus faktur yang terdaftar"})
		case seen[invoiceKey{a.InvoiceKind, a.InvoiceID}]:
			fields = append(fields, core.FieldError{Field: at("invoice_id"), Message: "faktur ini sudah ada di dokumen ini"})
		}
		seen[invoiceKey{a.InvoiceKind, a.InvoiceID}] = true
		fields = append(fields, amountFieldErrors(at("cash"), a.Cash, currency)...)
		fields = append(fields, amountFieldErrors(at("discount"), a.Discount, currency)...)
		fields = append(fields, amountFieldErrors(at("pph23_withheld"), a.PPh23Withheld, currency)...)
		fields = append(fields, amountFieldErrors(at("credit_used"), a.CreditUsed, currency)...)
		if a.Cash.IsZero() && a.Discount.IsZero() && a.PPh23Withheld.IsZero() && a.CreditUsed.IsZero() {
			fields = append(fields, core.FieldError{Field: at("cash"), Message: "harus lebih dari 0"})
		}
	}
	return fields, nil
}

// amountFieldErrors is what refuses amount at field as an amount of a payment: not negative, no
// finer than the currency's minor unit, and not beyond what a number may hold.
func amountFieldErrors(field string, amount decimal.Decimal, currency finance.Currency) []core.FieldError {
	minor := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0-4.
	switch {
	case amount.IsNegative():
		return []core.FieldError{{Field: field, Message: "tidak boleh negatif"}}
	case !amount.Equal(amount.Truncate(minor)):
		return []core.FieldError{{Field: field, Message: fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)}}
	case core.IsAmountTooLarge(amount):
		return []core.FieldError{{Field: field, Message: "terlalu besar"}}
	}
	return nil
}

func (s *service) CustomerPayment(ctx context.Context, id uuid.UUID) (CustomerPayment, error) {
	var (
		row  store.GetCustomerPaymentRow
		rows []store.ListCustomerPaymentAllocationsRow
	)
	trail, err := s.readWithTrail(ctx, "customer payment", func(q *store.Queries) (finance.DocumentTrailRecord, error) {
		var err error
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
		invoice := InvoiceRef{Kind: InvoiceKindSales, Number: a.InvoiceNumber, InvoiceDate: a.InvoiceDate, DueDate: a.DueDate}
		if a.SalesInvoiceID != nil {
			invoice.ID = *a.SalesInvoiceID
		} else if a.OpeningReceivableLineID != nil {
			invoice.Kind, invoice.ID = InvoiceKindOld, *a.OpeningReceivableLineID
		}
		allocations = append(allocations, PaymentAllocation{
			LineNo: a.LineNo, Invoice: invoice, Cash: a.Cash, Discount: a.Discount, PPh23Withheld: a.Pph23Withheld,
			CreditUsed: a.CreditUsed, Settled: a.Settled,
		})
		total = total.Add(a.Settled)
		cash = cash.Add(a.Cash)
	}
	return CustomerPayment{
		ID:           row.ID,
		DraftCode:    row.DraftCode,
		Number:       row.Number,
		Status:       finance.DocumentStatus(row.Status),
		Customer:     CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		CashAccount:  cashAccount,
		DocumentDate: row.DocumentDate,
		CashReceived: row.CashReceived,
		Reference:    textOf(row.Reference),
		Notes:        textOf(row.Notes),
		Currency:     currency,
		ExchangeRate: row.ExchangeRate,
		Allocations:  allocations,
		TotalSettled: total,
		Overpayment:  row.CashReceived.Sub(cash),
		Version:      row.Version,
		Trail:        trail,
	}, nil
}

func (s *service) CustomerPayments(ctx context.Context, filter CustomerPaymentFilter, page core.Page) (CustomerPaymentPage, error) {
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return CustomerPaymentPage{}, err
	}
	var status *string
	if filter.Status != nil {
		value := string(*filter.Status)
		status = &value
	}
	var (
		rows  []store.ListCustomerPaymentsRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListCustomerPayments(ctx, store.ListCustomerPaymentsParams{
			Status: status, CustomerID: filter.CustomerID, CashAccountID: filter.CashAccountID,
			DateFrom: filter.DateFrom, DateTo: filter.DateTo,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list customer payments: %w", err)
		}
		if total, err = q.CountCustomerPayments(ctx, store.CountCustomerPaymentsParams{
			Status: status, CustomerID: filter.CustomerID, CashAccountID: filter.CashAccountID,
			DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		}); err != nil {
			return fmt.Errorf("count customer payments: %w", err)
		}
		return nil
	})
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
			ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status),
			Customer:    CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			CashAccount: cashAccount, DocumentDate: row.DocumentDate, Currency: currency,
			CashReceived: row.CashReceived, TotalSettled: row.TotalSettled,
		})
	}
	return CustomerPaymentPage{Items: items, Total: total}, nil
}

func (s *service) CustomerPaymentFormOptions(ctx context.Context) (CustomerPaymentFormOptions, error) {
	var (
		currency  finance.Currency
		customers []store.ListActiveCustomerRefsRow
	)
	// One snapshot, so the currency and the Customers on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("customer payment currency: %w", err)
		}
		currency = documentCurrency.Currency
		if customers, err = s.q.WithTx(tx).ListActiveCustomerRefs(ctx); err != nil {
			return fmt.Errorf("list active customers: %w", err)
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

func (s *service) CustomerPaymentFilterOptions(ctx context.Context) (CustomerPaymentFilterOptions, error) {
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
			Total: r.Total, Outstanding: r.Outstanding, Discount: earlyPaymentDiscount(r, asOf, currency),
		}
		if customer.WithholdsPph23 {
			estimate := r.EstimatedPph23
			if r.Kind == string(InvoiceKindSales) {
				estimate = estimates[r.ID]
			}
			invoice.EstimatedPPh23 = decimal.Min(decimal.Max(estimate.Sub(r.Withheld), decimal.Zero), r.Outstanding)
		}
		invoices = append(invoices, invoice)
	}
	return invoices, nil
}

// earlyPaymentDiscount is the discount the frozen term of invoice gives for a payment dated asOf: the
// term's percent of what is left of the invoice, rounded half up to the minor unit, while asOf is no
// later than the invoice date plus the discount days.
func earlyPaymentDiscount(invoice store.ListOpenInvoicesRow, asOf time.Time, currency finance.Currency) decimal.Decimal {
	if !invoice.TermDiscountPercent.Valid || !invoice.TermDiscountDays.Valid {
		return decimal.Zero
	}
	lastDay := invoice.InvoiceDate.AddDate(0, 0, int(invoice.TermDiscountDays.Int32))
	if asOf.After(lastDay) {
		return decimal.Zero
	}
	return invoice.Outstanding.Mul(invoice.TermDiscountPercent.Decimal).Div(hundred).Round(int32(currency.MinorUnit)) //nolint:gosec // ISO 4217 minor units are 0 to 4.
}

func salesInvoiceIDs(rows []store.ListOpenInvoicesRow) []uuid.UUID {
	var ids []uuid.UUID
	for _, r := range rows {
		if r.Kind == string(InvoiceKindSales) {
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
	estimates := map[uuid.UUID]decimal.Decimal{}
	for _, l := range lines {
		estimates[l.SalesInvoiceID] = estimates[l.SalesInvoiceID].Add(taxCodes[*l.TaxCodeID].EstimatePPh23(l.Amount.Sub(l.Cancelled), currency))
	}
	return estimates, nil
}

func paymentTrailRecord(row store.GetCustomerPaymentRow) finance.DocumentTrailRecord {
	return finance.DocumentTrailRecord{
		CreatedAt: row.CreatedAt, CreatedByUserID: row.CreatedByUserID,
		UpdatedAt: row.UpdatedAt, UpdatedByUserID: row.UpdatedByUserID,
		SubmittedAt: row.SubmittedAt, SubmittedByUserID: row.SubmittedByUserID,
		PostedAt: row.PostedAt, PostedByUserID: row.PostedByUserID, JournalEntryID: row.JournalEntryID,
		VoidedAt: row.VoidedAt, VoidedByUserID: row.VoidedByUserID, VoidDate: row.VoidDate, VoidReason: row.VoidReason,
		ReversalJournalEntryID: row.ReversalJournalEntryID,
	}
}
