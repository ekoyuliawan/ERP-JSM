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

var ErrOpeningReceivableNotFound = core.NotFound("saldo awal piutang tidak ditemukan")

// OpeningReceivableDraft is what a User fills in for a draft Opening Receivable, on create and on
// every change. Lines are numbered in the order given.
type OpeningReceivableDraft struct {
	DocumentDate time.Time
	Notes        string
	Lines        []OpeningReceivableLineInput
}

// OpeningReceivableLineInput is one old invoice still outstanding at Go-Live.
type OpeningReceivableLineInput struct {
	CustomerID uuid.UUID
	// InvoiceNumber is the old invoice's number exactly as the old system had it.
	InvoiceNumber string
	InvoiceDate   time.Time
	DueDate       time.Time
	// OutstandingAmount is what the Customer still owes on the invoice.
	OutstandingAmount decimal.Decimal
	// EstimatedPPh23 is what the Customer is expected to withhold when paying it: 0 or more,
	// and less than OutstandingAmount.
	EstimatedPPh23 decimal.Decimal
}

// OpeningReceivable is an Opening Receivable (GLOSSARY: Opening Receivable, label Saldo Awal
// Piutang).
type OpeningReceivable struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the document is POSTED.
	Number *string
	Status finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	DocumentDate  time.Time
	Notes         string
	Currency      finance.Currency
	ExchangeRate  decimal.Decimal
	Lines         []OpeningReceivableLine
	// Total is Σ OutstandingAmount.
	Total   decimal.Decimal
	Version int32
	Trail   finance.DocumentTrail
}

type OpeningReceivableLine struct {
	// ID names the old invoice when a Customer Payment settles it.
	ID                uuid.UUID
	LineNo            int32
	Customer          CustomerRef
	InvoiceNumber     string
	InvoiceDate       time.Time
	DueDate           time.Time
	OutstandingAmount decimal.Decimal
	EstimatedPPh23    decimal.Decimal
	// Settlement is what is left of the old invoice and who settled the rest; nil until the
	// document is POSTED.
	Settlement *Settlement
}

var openingReceivableSortKeys = []string{"code", "date", "total", "due_date"}

// openingReceivableQueues are those of Saldo Awal Piutang: its old invoices are owed, and none
// waits for a Faktur Pajak.
var openingReceivableQueues = []finance.DocumentQueue{finance.QueueOpen, finance.QueueOverdue, finance.QueueAwaitingApproval, finance.QueueSubmitted}

// OpeningReceivableFilter keeps the Opening Receivables matching every field set; nil fields keep
// all. Date ranges are inclusive.
type OpeningReceivableFilter struct {
	Own      finance.OwnFilter
	Status   *finance.DocumentStatus
	DateFrom *time.Time
	DateTo   *time.Time
	// Search keeps those whose number, draft code, or a Customer or old invoice number of a row holds it,
	// or whose Total it writes. While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue.
	Queue *finance.DocumentQueue
	// Sort is one of openingReceivableSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

// OpeningReceivableSummary is one row of the Opening Receivable list.
type OpeningReceivableSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned  bool
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	DocumentDate  time.Time
	Currency      finance.Currency
	Total         decimal.Decimal
	LineCount     int64
	// DaysOverdue is how long past due its oldest old invoice still owed is, of a POSTED one.
	DaysOverdue *int
}

// Total counts every match of the filter, not just this page.
type OpeningReceivablePage struct {
	Items   []OpeningReceivableSummary
	Total   int64
	Summary finance.ListSummary
}

// OpeningReceivableFormOptions is what an Opening Receivable form may choose: the Base Currency
// and the active Customers, ordered by code.
type OpeningReceivableFormOptions struct {
	Currency  finance.Currency
	Customers []CustomerRef
}

// OpeningReceivables are the Saldo Awal Piutang, as Service gives them out. Submit moves a DRAFT to
// SUBMITTED once it has a row, each Customer is active, no old invoice number is one a POSTED
// Opening Receivable already holds for the Customer, AR_TRADE and OPENING_BALANCE_EQUITY are mapped,
// and its journal passes every Posting Engine rule; any failure is one *finance.PostingRejectedError
// naming them all. Post runs every submit check again with the Customers locked, takes the
// SAP/{YYYY}/{SEQ:4} number and writes the Journal Entry.
type OpeningReceivables interface {
	finance.DocumentKind[OpeningReceivable, OpeningReceivableFilter, OpeningReceivablePage, OpeningReceivableFormOptions, OpeningReceivableDraft]
}

type openingReceivables struct {
	*service
	finance.DocumentSteps[OpeningReceivable]
}

func (s *service) OpeningReceivables() OpeningReceivables {
	docs := openingReceivables{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceOpeningReceivable, docs.Get)
	return docs
}

// Create saves draft as a new DRAFT with a temporary DRAFT-xxxx code, in the Base Currency at
// rate 1, its total worked out by the server.
func (s openingReceivables) Create(ctx context.Context, by uuid.UUID, draft OpeningReceivableDraft) (OpeningReceivable, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		total, err := validateOpeningDraft(ctx, q, &draft, currency.Currency)
		if err != nil {
			return err
		}
		n, err := q.NextOpeningReceivableDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertOpeningReceivable(ctx, store.InsertOpeningReceivableParams{
			DraftCode:    finance.DraftCode(n),
			DocumentDate: draft.DocumentDate,
			Notes:        core.OptionalText(draft.Notes),
			CurrencyCode: currency.Code,
			ExchangeRate: currency.ExchangeRate,
			Total:        total,
			Now:          s.now(),
			By:           by,
		})
		if err != nil {
			return fmt.Errorf("insert opening receivable: %w", err)
		}
		return insertOpeningLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return OpeningReceivable{}, fmt.Errorf("create opening receivable: %w", err)
	}
	return s.Get(ctx, id)
}

// Update replaces the header and every line of a DRAFT, provided version is still current;
// otherwise it fails with ErrVersionConflict, before draft is validated.
func (s openingReceivables) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft OpeningReceivableDraft, version int) (OpeningReceivable, error) {
	// The draft is validated once the document is locked at its current version, so a stale edit
	// is a version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, openingRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		total, err := validateOpeningDraft(ctx, q, &draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		rows, err := q.UpdateOpeningReceivable(ctx, store.UpdateOpeningReceivableParams{
			ID: id, Version: w.Version, DocumentDate: draft.DocumentDate, Notes: core.OptionalText(draft.Notes),
			Total: total, Now: w.At, By: w.By,
		})
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteOpeningReceivableLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete opening receivable lines: %w", err)
		}
		return rows, insertOpeningLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return OpeningReceivable{}, err
	}
	return s.Get(ctx, id)
}

func insertOpeningLines(ctx context.Context, q *store.Queries, id uuid.UUID, lines []OpeningReceivableLineInput) error {
	for i, l := range lines {
		err := q.InsertOpeningReceivableLine(ctx, store.InsertOpeningReceivableLineParams{
			OpeningReceivableID: id,
			LineNo:              int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			CustomerID:          l.CustomerID,
			InvoiceNumber:       l.InvoiceNumber,
			InvoiceDate:         l.InvoiceDate,
			DueDate:             l.DueDate,
			OutstandingAmount:   l.OutstandingAmount,
			EstimatedPph23:      l.EstimatedPPh23,
		})
		if err != nil {
			return fmt.Errorf("insert opening receivable line %d: %w", i+1, err)
		}
	}
	return nil
}

// validateOpeningDraft trims draft and rejects, with every problem at once, what no draft may
// hold: a Customer that is not an active one, a date or amount the old invoice cannot have, or
// an old invoice number twice for one Customer. It answers the total of the lines. Whether the
// Customers stay active, and whether another document already holds an old invoice number, wait
// for submit and post.
func validateOpeningDraft(ctx context.Context, q *store.Queries, draft *OpeningReceivableDraft, currency finance.Currency) (decimal.Decimal, error) {
	var fields []core.FieldError
	draft.Notes = strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
	}
	customers, err := activeCustomers(ctx, q, draft.Lines)
	if err != nil {
		return decimal.Zero, err
	}
	type oldInvoice struct {
		customer uuid.UUID
		number   string
	}
	seen := map[oldInvoice]bool{}
	total := decimal.Zero
	for i := range draft.Lines {
		l := &draft.Lines[i]
		l.InvoiceNumber = strings.TrimSpace(l.InvoiceNumber)
		at := func(field string) string { return finance.LineField(i, field) }
		switch active, found := customers[l.CustomerID]; {
		case !found:
			fields = append(fields, core.FieldError{Field: at("customer_id"), Message: "harus Pelanggan yang terdaftar"})
		case !active:
			fields = append(fields, core.FieldError{Field: at("customer_id"), Message: "harus Pelanggan yang aktif"})
		}
		if l.InvoiceNumber == "" {
			fields = append(fields, core.FieldError{Field: at("invoice_number"), Message: "wajib diisi"})
		} else {
			fields = core.AppendTooLong(fields, at("invoice_number"), l.InvoiceNumber, core.MaxShortText)
			key := oldInvoice{l.CustomerID, l.InvoiceNumber}
			if seen[key] {
				fields = append(fields, core.FieldError{Field: at("invoice_number"), Message: "nomor faktur lama ini sudah ada di dokumen ini untuk Pelanggan yang sama"})
			}
			seen[key] = true
		}
		fields = append(fields, openingDateViolations(l, draft.DocumentDate, at)...)
		fields = append(fields, openingAmountViolations(l, currency, at)...)
		total = total.Add(l.OutstandingAmount)
	}
	if core.IsAmountTooLarge(total) {
		fields = append(fields, core.FieldError{Field: "lines", Message: "total terlalu besar"})
	}
	if len(fields) > 0 {
		return decimal.Zero, &core.ValidationError{Fields: fields}
	}
	return total, nil
}

// activeCustomers is whether each Customer the lines name is active, locking them FOR SHARE so
// none is deactivated while the draft is saved. Customers that do not exist are absent.
func activeCustomers(ctx context.Context, q *store.Queries, lines []OpeningReceivableLineInput) (map[uuid.UUID]bool, error) {
	ids := make([]uuid.UUID, 0, len(lines))
	for _, l := range lines {
		ids = append(ids, l.CustomerID)
	}
	rows, err := q.LockOpeningCustomersShared(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock customers: %w", err)
	}
	active := make(map[uuid.UUID]bool, len(rows))
	for _, row := range rows {
		active[row.ID] = row.IsActive
	}
	return active, nil
}

func openingDateViolations(l *OpeningReceivableLineInput, documentDate time.Time, at func(string) string) []core.FieldError {
	var fields []core.FieldError
	switch {
	case l.InvoiceDate.IsZero():
		fields = append(fields, core.FieldError{Field: at("invoice_date"), Message: "wajib diisi"})
	case !documentDate.IsZero() && l.InvoiceDate.After(documentDate):
		fields = append(fields, core.FieldError{Field: at("invoice_date"), Message: "tidak boleh sesudah tanggal dokumen"})
	}
	switch {
	case l.DueDate.IsZero():
		fields = append(fields, core.FieldError{Field: at("due_date"), Message: "wajib diisi"})
	case !l.InvoiceDate.IsZero() && l.DueDate.Before(l.InvoiceDate):
		fields = append(fields, core.FieldError{Field: at("due_date"), Message: "tidak boleh lebih awal dari tanggal faktur lama"})
	}
	return fields
}

func openingAmountViolations(l *OpeningReceivableLineInput, currency finance.Currency, at func(string) string) []core.FieldError {
	var fields []core.FieldError
	minor := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0-4.
	switch {
	case !l.OutstandingAmount.IsPositive():
		fields = append(fields, core.FieldError{Field: at("outstanding_amount"), Message: "harus lebih dari 0"})
	case !l.OutstandingAmount.Equal(l.OutstandingAmount.Truncate(minor)):
		fields = append(fields, core.FieldError{Field: at("outstanding_amount"), Message: fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)})
	case core.IsAmountTooLarge(l.OutstandingAmount):
		fields = append(fields, core.FieldError{Field: at("outstanding_amount"), Message: "terlalu besar"})
	}
	switch {
	case l.EstimatedPPh23.IsNegative():
		fields = append(fields, core.FieldError{Field: at("estimated_pph23"), Message: "tidak boleh negatif"})
	case !l.EstimatedPPh23.Equal(l.EstimatedPPh23.Truncate(minor)):
		fields = append(fields, core.FieldError{Field: at("estimated_pph23"), Message: fmt.Sprintf("paling banyak %d desimal untuk %s", currency.MinorUnit, currency.Code)})
	// Against an outstanding amount already refused, the comparison would only repeat it.
	case l.OutstandingAmount.IsPositive() && l.EstimatedPPh23.GreaterThanOrEqual(l.OutstandingAmount):
		fields = append(fields, core.FieldError{Field: at("estimated_pph23"), Message: "harus kurang dari sisa piutang"})
	}
	return fields
}

// Get reads one with its lines; ErrOpeningReceivableNotFound if none.
func (s openingReceivables) Get(ctx context.Context, id uuid.UUID) (OpeningReceivable, error) {
	var (
		row      store.GetOpeningReceivableRow
		rows     []store.ListOpeningReceivableLinesRow
		paid     map[uuid.UUID][]finance.Reduction
		pending  map[uuid.UUID][]PendingPayment
		required bool
	)
	trail, err := s.readWithTrail(ctx, "opening receivable", func(tx pgx.Tx, q *store.Queries) (finance.DocumentTrailRecord, error) {
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceOpeningReceivable); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetOpeningReceivable(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return finance.DocumentTrailRecord{}, ErrOpeningReceivableNotFound
		}
		if err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read opening receivable: %w", err)
		}
		if rows, err = q.ListOpeningReceivableLines(ctx, id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read opening receivable lines: %w", err)
		}
		if row.Status == string(finance.DocumentPosted) {
			if paid, err = invoiceReductions(ctx, q, uuid.Nil, openingLineIDs(rows)...); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
			if pending, err = pendingPayments(ctx, q, uuid.Nil, openingLineIDs(rows)...); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
		}
		return openingTrailRecord(row), nil
	})
	if err != nil {
		return OpeningReceivable{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return OpeningReceivable{}, err
	}
	lines := make([]OpeningReceivableLine, 0, len(rows))
	for _, l := range rows {
		var settlement *Settlement
		if row.Status == string(finance.DocumentPosted) {
			value := settlementOf(l.OutstandingAmount, paid[l.ID])
			value.PendingPayments = pending[l.ID]
			settlement = &value
		}
		lines = append(lines, OpeningReceivableLine{
			ID:                l.ID,
			Settlement:        settlement,
			LineNo:            l.LineNo,
			Customer:          CustomerRef{ID: l.CustomerID, Code: l.CustomerCode, Name: l.CustomerName},
			InvoiceNumber:     l.InvoiceNumber,
			InvoiceDate:       l.InvoiceDate,
			DueDate:           l.DueDate,
			OutstandingAmount: l.OutstandingAmount,
			EstimatedPPh23:    l.EstimatedPph23,
		})
	}
	return OpeningReceivable{
		ID:            row.ID,
		DraftCode:     row.DraftCode,
		Number:        row.Number,
		Status:        finance.DocumentStatus(row.Status),
		ApprovalState: finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		DocumentDate:  row.DocumentDate,
		Notes:         db.TextOf(row.Notes),
		Currency:      currency,
		ExchangeRate:  row.ExchangeRate,
		Lines:         lines,
		Total:         row.Total,
		Version:       row.Version,
		Trail:         trail,
	}, nil
}

// List is the Opening Receivables matching filter, latest document date first, one page at a
// time.
func (s openingReceivables) List(ctx context.Context, filter OpeningReceivableFilter, page core.Page) (OpeningReceivablePage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return OpeningReceivablePage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, openingReceivableQueues, filter.Sort, openingReceivableSortKeys...); err != nil {
		return OpeningReceivablePage{}, err
	}
	match := store.SummarizeOpeningReceivablesParams{
		DateFrom: filter.DateFrom, DateTo: filter.DateTo, SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
		Today: core.Today(s.now()),
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		match.Status = &status
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	listed := store.ListOpeningReceivablesParams{
		Status: match.Status, DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
		SearchAmount: match.SearchAmount,
		CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Today: match.Today, Sort: filter.Sort,
		PageOffset: page.Offset(),
		PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := readList(ctx, s.service, "opening receivables",
		(*store.Queries).ListOpeningReceivables, &listed,
		(*store.Queries).SummarizeOpeningReceivables, &match,
		s.queueRulesOfKind(ctx, JournalSourceOpeningReceivable,
			[]*bool{&listed.ApprovalRequired, &match.ApprovalRequired},
			[]*bool{&listed.ForbidOwnPosting, &match.ForbidOwnPosting}),
	)
	if err != nil {
		return OpeningReceivablePage{}, fmt.Errorf("read opening receivable page: %w", err)
	}
	items := make([]OpeningReceivableSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return OpeningReceivablePage{}, err
		}
		items = append(items, OpeningReceivableSummary{
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			DocumentDate: row.DocumentDate, Currency: currency, Total: row.Total, LineCount: row.LineCount,
			DaysOverdue: daysPastDue(row.DaysOverdue),
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Open: summary.OpenCount, Overdue: summary.OverdueCount, Submitted: summary.SubmittedCount,
		Posted: summary.PostedCount, Total: summary.PostedTotal, Outstanding: summary.PostedOutstanding,
	}
	return OpeningReceivablePage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// daysPastDue is the days a list row says, where the query says 0 for none.
func daysPastDue(days int32) *int {
	if days <= 0 {
		return nil
	}
	n := int(days)
	return &n
}

// FormOptions lists what an Opening Receivable form may choose.
func (s openingReceivables) FormOptions(ctx context.Context) (OpeningReceivableFormOptions, error) {
	var (
		currency  finance.Currency
		customers []store.ListActiveCustomerRefsRow
	)
	// One snapshot, so the currency and the Customers on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("opening receivable currency: %w", err)
		}
		currency = documentCurrency.Currency
		if customers, err = s.q.WithTx(tx).ListActiveCustomerRefs(ctx); err != nil {
			return fmt.Errorf("list active customers: %w", err)
		}
		return nil
	})
	if err != nil {
		return OpeningReceivableFormOptions{}, err
	}
	options := OpeningReceivableFormOptions{Currency: currency, Customers: make([]CustomerRef, 0, len(customers))}
	for _, row := range customers {
		options.Customers = append(options.Customers, CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name})
	}
	return options, nil
}

func openingTrailRecord(row store.GetOpeningReceivableRow) finance.DocumentTrailRecord {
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
