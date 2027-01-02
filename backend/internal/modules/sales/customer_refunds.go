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

var ErrCustomerRefundNotFound = core.NotFound("pengembalian dana pelanggan tidak ditemukan")

// CustomerRefundDraft is what a User fills in for a draft Customer Refund, on create and on every change.
type CustomerRefundDraft struct {
	CustomerID    uuid.UUID
	CashAccountID uuid.UUID
	DocumentDate  time.Time
	// Amount (Nominal) is the cash paid back, at most the Customer Credit available on the date.
	Amount    decimal.Decimal
	Reference string
	Notes     string
}

// CustomerRefund is a Customer Refund (GLOSSARY: Customer Refund, label Pengembalian Dana Pelanggan).
type CustomerRefund struct {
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
	Amount        decimal.Decimal
	Reference     string
	Notes         string
	Currency      finance.Currency
	ExchangeRate  decimal.Decimal
	// CreditSources are the sources of Customer Credit a POSTED refund drew, oldest first.
	CreditSources []RefundCreditSource
	// AvailableCredit is the Customer Credit available on the refund's date now. Once the refund is
	// POSTED or VOIDED it is nil and PendingRefunds is empty.
	AvailableCredit *decimal.Decimal
	// PendingRefunds are the other SUBMITTED refunds of the Customer.
	PendingRefunds []PendingRefund
	Version        int32
	Trail          finance.DocumentTrail
}

// RefundCreditSource is the part of one source's credit (a Customer Payment's overpayment or a Credit
// Note's excess) a refund drew.
type RefundCreditSource struct {
	// Kind is JournalSourceCustomerPayment or JournalSourceCreditNote.
	Kind       finance.JournalSourceType
	DocumentID uuid.UUID
	Number     string
	Amount     decimal.Decimal
}

// PendingRefund is a SUBMITTED Customer Refund's claim on its Customer's credit: nothing is drawn until
// it is posted, but paying the credit back again meanwhile would pay it twice.
type PendingRefund struct {
	CustomerRefundID uuid.UUID
	DraftCode        string
	Approved         bool
	Amount           decimal.Decimal
}

// pendingRefunds are the SUBMITTED refunds of a Customer other than excludedID, by their draft codes.
func pendingRefunds(ctx context.Context, q *store.Queries, excludedID, customerID uuid.UUID) ([]PendingRefund, error) {
	rows, err := q.PendingRefundsOfCustomer(ctx, store.PendingRefundsOfCustomerParams{CustomerID: customerID, ExcludedDocumentID: excludedID})
	if err != nil {
		return nil, fmt.Errorf("read the refunds waiting on the customer's credit: %w", err)
	}
	pending := make([]PendingRefund, 0, len(rows))
	for _, r := range rows {
		pending = append(pending, PendingRefund{CustomerRefundID: r.CustomerRefundID, DraftCode: r.DraftCode, Approved: r.Approved, Amount: r.Amount})
	}
	return pending, nil
}

// CustomerRefundFilter keeps the Customer Refunds matching every field set; nil fields keep all.
// Date ranges are inclusive.
type CustomerRefundFilter struct {
	Own           finance.OwnFilter
	Status        *finance.DocumentStatus
	CustomerID    *uuid.UUID
	CashAccountID *uuid.UUID
	DateFrom      *time.Time
	DateTo        *time.Time
	// Search keeps those whose number, draft code, Customer or referensi holds it, or whose Nominal it writes.
	// While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *finance.DocumentQueue
	// Sort is one of partyDocumentSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

// CustomerRefundSummary is one row of the Customer Refund list.
type CustomerRefundSummary struct {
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
	Amount        decimal.Decimal
}

// CustomerRefundPage counts every match of the filter, not just this page.
type CustomerRefundPage struct {
	Items   []CustomerRefundSummary
	Total   int64
	Summary finance.ListSummary
}

// CustomerRefundFormOptions is what a Customer Refund form may choose, as a Customer Payment's does.
type CustomerRefundFormOptions CustomerPaymentFormOptions

// CustomerRefundFilterOptions is what the Customer Refund list may filter by, as a Customer Payment's does.
type CustomerRefundFilterOptions CustomerPaymentFilterOptions

// CustomerRefunds are the Pengembalian Dana Pelanggan, as Service gives them out. Submit moves a
// DRAFT to SUBMITTED once the amount is within the Customer Credit available on the document's date.
// Post runs every submit check again with the credit sources locked and the Cash Account FOR UPDATE,
// numbers the document from its Cash Account's sequence, writes its Journal Entry and records the
// credit it draws per source, oldest first, so two refunds posting together never draw the same credit
// twice. Void gives the credit it drew back to its sources.
type CustomerRefunds interface {
	finance.DocumentKind[CustomerRefund, CustomerRefundFilter, CustomerRefundPage, CustomerRefundFormOptions, CustomerRefundDraft]
	// FilterOptions lists what the Customer Refund list may filter by.
	FilterOptions(ctx context.Context) (CustomerRefundFilterOptions, error)
}

type customerRefunds struct {
	*service
	finance.DocumentSteps[CustomerRefund]
}

func (s *service) CustomerRefunds() CustomerRefunds {
	docs := customerRefunds{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceCustomerRefund, docs.Get)
	return docs
}

// Create saves draft as a new DRAFT with a temporary draft code.
func (s customerRefunds) Create(ctx context.Context, by uuid.UUID, draft CustomerRefundDraft) (CustomerRefund, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		if err := s.validateCustomerRefundDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return err
		}
		n, err := q.NextCustomerRefundDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCustomerRefund(ctx, store.InsertCustomerRefundParams{
			DraftCode: finance.DraftCode(n), CustomerID: draft.CustomerID, CashAccountID: draft.CashAccountID,
			DocumentDate: draft.DocumentDate, Amount: draft.Amount, Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes),
			CurrencyCode: currency.Code, ExchangeRate: currency.ExchangeRate, Now: s.now(), By: by,
		})
		if err != nil {
			return fmt.Errorf("insert customer refund: %w", err)
		}
		return nil
	})
	if err != nil {
		return CustomerRefund{}, fmt.Errorf("create customer refund: %w", err)
	}
	return s.Get(ctx, id)
}

// Update replaces a DRAFT, provided version is still current.
func (s customerRefunds) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CustomerRefundDraft, version int) (CustomerRefund, error) {
	// The draft is validated once the document is locked at its current version, so a stale edit
	// is a version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, refundRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		if err := s.validateCustomerRefundDraft(ctx, tx, &draft, currency.Currency); err != nil {
			return 0, err
		}
		// The lifecycle reads any row count but one as a version conflict.
		return s.q.WithTx(tx).UpdateCustomerRefund(ctx, store.UpdateCustomerRefundParams{
			ID: id, Version: w.Version, CustomerID: draft.CustomerID, CashAccountID: draft.CashAccountID,
			DocumentDate: draft.DocumentDate, Amount: draft.Amount,
			Reference: core.OptionalText(draft.Reference), Notes: core.OptionalText(draft.Notes), Now: w.At, By: w.By,
		})
	})
	if err != nil {
		return CustomerRefund{}, err
	}
	return s.Get(ctx, id)
}

// validateCustomerRefundDraft trims draft and rejects, with every problem at once, what no draft may
// hold: a Customer or Cash Account that is not a registered one, an amount no refund can have. Whether
// the Cash Account is active and the credit suffices wait for submit and post. Customer and Cash
// Account stay as they are until tx ends.
func (s *service) validateCustomerRefundDraft(ctx context.Context, tx pgx.Tx, draft *CustomerRefundDraft, currency finance.Currency) error {
	var fields []core.FieldError
	draft.Reference, draft.Notes = strings.TrimSpace(draft.Reference), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "reference", draft.Reference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	if amountFields := finance.AmountFieldErrors("amount", draft.Amount, currency); len(amountFields) > 0 {
		fields = append(fields, amountFields...)
	} else if !draft.Amount.IsPositive() {
		fields = append(fields, core.FieldError{Field: "amount", Message: "harus lebih dari 0"})
	}
	partyFields, err := s.partyFieldErrors(ctx, tx, draft.CustomerID, draft.CashAccountID, true)
	if err != nil {
		return err
	}
	fields = append(fields, partyFields...)
	if len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return nil
}

// customerFieldErrors is what refuses the Customer id of a draft: none given, not a registered Customer,
// or, where activeCustomer asks, not an active one. The Customer stays as it is until tx ends.
func customerFieldErrors(ctx context.Context, q *store.Queries, customerID uuid.UUID, activeCustomer bool) ([]core.FieldError, error) {
	if customerID == uuid.Nil {
		return []core.FieldError{{Field: "customer_id", Message: "wajib diisi"}}, nil
	}
	customers, err := q.LockOpeningCustomersShared(ctx, []uuid.UUID{customerID})
	if err != nil {
		return nil, fmt.Errorf("lock customer: %w", err)
	}
	switch {
	case len(customers) == 0:
		return []core.FieldError{{Field: "customer_id", Message: "harus Pelanggan yang terdaftar"}}, nil
	case activeCustomer && !customers[0].IsActive:
		return []core.FieldError{{Field: "customer_id", Message: "harus Pelanggan yang aktif"}}, nil
	}
	return nil, nil
}

// Get reads one; ErrCustomerRefundNotFound when there is none.
func (s customerRefunds) Get(ctx context.Context, id uuid.UUID) (CustomerRefund, error) {
	var (
		row       store.GetCustomerRefundRow
		draws     []store.ListCreditDrawnByRefundRow
		required  bool
		available *decimal.Decimal
		pending   []PendingRefund
	)
	trail, err := s.readWithTrail(ctx, "customer refund", func(tx pgx.Tx, q *store.Queries) (finance.DocumentTrailRecord, error) {
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceCustomerRefund); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetCustomerRefund(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return finance.DocumentTrailRecord{}, ErrCustomerRefundNotFound
		}
		if err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read customer refund: %w", err)
		}
		if draws, err = q.ListCreditDrawnByRefund(ctx, &id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read the credit drawn by customer refund: %w", err)
		}
		if status := finance.DocumentStatus(row.Status); status == finance.DocumentDraft || status == finance.DocumentSubmitted {
			sources, err := creditSources(ctx, q, row.CustomerID, &row.DocumentDate)
			if err != nil {
				return finance.DocumentTrailRecord{}, err
			}
			available = new(totalAvailable(sources))
			if pending, err = pendingRefunds(ctx, q, id, row.CustomerID); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
		}
		return refundTrailRecord(row), nil
	})
	if err != nil {
		return CustomerRefund{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CustomerRefund{}, err
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, []uuid.UUID{row.CashAccountID})
	if err != nil {
		return CustomerRefund{}, fmt.Errorf("read the cash account of customer refund %s: %w", id, err)
	}
	cashAccount, ok := cashAccounts[row.CashAccountID]
	if !ok {
		return CustomerRefund{}, fmt.Errorf("customer refund %s: %w", id, finance.ErrCashAccountNotFound)
	}
	sources := make([]RefundCreditSource, 0, len(draws))
	for _, d := range draws {
		sources = append(sources, RefundCreditSource{Kind: finance.JournalSourceType(d.Kind), DocumentID: d.SourceID, Number: d.SourceNumber, Amount: d.Amount})
	}
	return CustomerRefund{
		ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		Customer:    CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		CashAccount: cashAccount, DocumentDate: row.DocumentDate, Amount: row.Amount,
		Reference: db.TextOf(row.Reference), Notes: db.TextOf(row.Notes), Currency: currency, ExchangeRate: row.ExchangeRate,
		CreditSources: sources, AvailableCredit: available, PendingRefunds: pending, Version: row.Version, Trail: trail,
	}, nil
}

// List is the Customer Refunds matching filter, latest document date first, with the total
// number of matches.
func (s customerRefunds) List(ctx context.Context, filter CustomerRefundFilter, page core.Page) (CustomerRefundPage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return CustomerRefundPage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.UnowedQueues, filter.Sort, partyDocumentSortKeys...); err != nil {
		return CustomerRefundPage{}, err
	}
	match := store.SummarizeCustomerRefundsParams{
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
	listed := store.ListCustomerRefundsParams{
		Status: match.Status, CustomerID: match.CustomerID, CashAccountID: match.CashAccountID,
		DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
		SearchAmount: match.SearchAmount,
		CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
		PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := readList(ctx, s.service, "customer refunds",
		(*store.Queries).ListCustomerRefunds, &listed,
		(*store.Queries).SummarizeCustomerRefunds, &match,
		s.queueRulesOfKind(ctx, JournalSourceCustomerRefund,
			[]*bool{&listed.ApprovalRequired, &match.ApprovalRequired},
			[]*bool{&listed.ForbidOwnPosting, &match.ForbidOwnPosting}),
	)
	if err != nil {
		return CustomerRefundPage{}, fmt.Errorf("read customer refund page: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.CashAccountID)
	}
	cashAccounts, err := s.finance.CashAccountRefs(ctx, ids)
	if err != nil {
		return CustomerRefundPage{}, fmt.Errorf("read the cash accounts of customer refunds: %w", err)
	}
	items := make([]CustomerRefundSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CustomerRefundPage{}, err
		}
		cashAccount, ok := cashAccounts[row.CashAccountID]
		if !ok {
			return CustomerRefundPage{}, fmt.Errorf("customer refund %s: %w", row.ID, finance.ErrCashAccountNotFound)
		}
		items = append(items, CustomerRefundSummary{
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Customer:    CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			CashAccount: cashAccount, DocumentDate: row.DocumentDate, Currency: currency, Amount: row.Amount,
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return CustomerRefundPage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// FormOptions lists what a Customer Refund form may choose.
func (s customerRefunds) FormOptions(ctx context.Context) (CustomerRefundFormOptions, error) {
	options, err := s.CustomerPayments().FormOptions(ctx)
	return CustomerRefundFormOptions(options), err
}

func (s customerRefunds) FilterOptions(ctx context.Context) (CustomerRefundFilterOptions, error) {
	options, err := s.CustomerPayments().FilterOptions(ctx)
	return CustomerRefundFilterOptions(options), err
}

func refundTrailRecord(row store.GetCustomerRefundRow) finance.DocumentTrailRecord {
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
