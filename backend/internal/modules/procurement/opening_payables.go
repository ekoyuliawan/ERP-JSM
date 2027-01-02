package procurement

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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

var ErrOpeningPayableNotFound = core.NotFound("saldo awal utang tidak ditemukan")

// OpeningPayableDraft is what a User fills in for a draft Opening Payable, on create and on every
// change. Lines are numbered in the order given.
type OpeningPayableDraft struct {
	DocumentDate time.Time
	Notes        string
	Lines        []OpeningPayableLineInput
}

// OpeningPayableLineInput is one old bill still outstanding at Go-Live.
type OpeningPayableLineInput struct {
	VendorID uuid.UUID
	// VendorBillNumber is the number on the Vendor's old invoice, kept as typed.
	VendorBillNumber string
	BillDate         time.Time
	DueDate          time.Time
	// OutstandingAmount is what is still owed on the bill, net of any PPh 23 already withheld.
	OutstandingAmount decimal.Decimal
}

// OpeningPayable is an Opening Payable (GLOSSARY: Opening Payable, label Saldo Awal Utang).
type OpeningPayable struct {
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
	Lines         []OpeningPayableLine
	// Total is Σ OutstandingAmount.
	Total   decimal.Decimal
	Version int32
	Trail   finance.DocumentTrail
}

type OpeningPayableLine struct {
	// ID names the old bill when a Vendor Payment settles it.
	ID                uuid.UUID
	LineNo            int32
	Vendor            VendorRef
	VendorBillNumber  string
	BillDate          time.Time
	DueDate           time.Time
	OutstandingAmount decimal.Decimal
	// Settlement is what is left of the old bill and who settled the rest; nil until the document
	// is POSTED.
	Settlement *Settlement
}

// OpeningPayableFilter keeps the Opening Payables matching every field set; nil fields keep all.
// Date ranges are inclusive.
type OpeningPayableFilter struct {
	Own      finance.OwnFilter
	Status   *finance.DocumentStatus
	DateFrom *time.Time
	DateTo   *time.Time
	// Search keeps those whose number, draft code, or the Vendor or bill number of a row holds it, or
	// whose Total it writes. While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *finance.DocumentQueue
	// Sort is one of openingSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

var openingSortKeys = []string{"code", "date", "total"}

// OpeningPayableSummary is one row of the Opening Payable list.
type OpeningPayableSummary struct {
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
}

// Total counts every match of the filter, not just this page.
type OpeningPayablePage struct {
	Items   []OpeningPayableSummary
	Total   int64
	Summary finance.ListSummary
}

// OpeningPayableFormOptions is what an Opening Payable form may choose: the Base Currency and the
// active Vendors, ordered by code.
type OpeningPayableFormOptions struct {
	Currency finance.Currency
	Vendors  []VendorRef
}

// OpeningPayables are the Saldo Awal Utang, as Service gives them out. Their Document Status steps run
// the checks and write the Journal Entry of the document (finance.SourceDocumentLifecycle).
type OpeningPayables interface {
	finance.DocumentKind[OpeningPayable, OpeningPayableFilter, OpeningPayablePage, OpeningPayableFormOptions, OpeningPayableDraft]
}

type openingPayables struct {
	*service
	finance.DocumentSteps[OpeningPayable]
}

func (s *service) OpeningPayables() OpeningPayables {
	docs := openingPayables{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceOpeningPayable, docs.Get)
	return docs
}

// Create saves a new DRAFT.
func (s openingPayables) Create(ctx context.Context, by uuid.UUID, draft OpeningPayableDraft) (OpeningPayable, error) {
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
		n, err := q.NextOpeningPayableDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertOpeningPayable(ctx, store.InsertOpeningPayableParams{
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
			return fmt.Errorf("insert opening payable: %w", err)
		}
		return insertOpeningLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return OpeningPayable{}, fmt.Errorf("create opening payable: %w", err)
	}
	return s.Get(ctx, id)
}

// Update replaces a DRAFT at version; finance.ErrVersionConflict otherwise.
func (s openingPayables) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft OpeningPayableDraft, version int) (OpeningPayable, error) {
	// The draft is validated once the document is locked at its current version, so a stale edit
	// is a version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, openingPayableRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		total, err := validateOpeningDraft(ctx, q, &draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		rows, err := q.UpdateOpeningPayable(ctx, store.UpdateOpeningPayableParams{
			ID: id, Version: w.Version, DocumentDate: draft.DocumentDate, Notes: core.OptionalText(draft.Notes),
			Total: total, Now: w.At, By: w.By,
		})
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteOpeningPayableLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete opening payable lines: %w", err)
		}
		return rows, insertOpeningLines(ctx, q, id, draft.Lines)
	})
	if err != nil {
		return OpeningPayable{}, err
	}
	return s.Get(ctx, id)
}

func insertOpeningLines(ctx context.Context, q *store.Queries, id uuid.UUID, lines []OpeningPayableLineInput) error {
	for i, l := range lines {
		err := q.InsertOpeningPayableLine(ctx, store.InsertOpeningPayableLineParams{
			OpeningPayableID:  id,
			LineNo:            int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			VendorID:          l.VendorID,
			VendorBillNumber:  l.VendorBillNumber,
			BillDate:          l.BillDate,
			DueDate:           l.DueDate,
			OutstandingAmount: l.OutstandingAmount,
		})
		if err != nil {
			return fmt.Errorf("insert opening payable line %d: %w", i+1, err)
		}
	}
	return nil
}

// billNumberKey is a Vendor's bill number as uniqueness reads it: whatever its case.
type billNumberKey struct {
	vendor uuid.UUID
	number string
}

func billNumberKeyOf(vendor uuid.UUID, number string) billNumberKey {
	return billNumberKey{vendor, strings.ToLower(number)}
}

// validateOpeningDraft trims draft and rejects, with every problem at once, what no draft may hold:
// a Vendor that is not an active one, a date or amount the old bill cannot have, or a bill number
// twice for one Vendor. It answers the total of the lines. Whether the Vendors stay active, and
// whether another document already holds a bill number, wait for submit and post.
func validateOpeningDraft(ctx context.Context, q *store.Queries, draft *OpeningPayableDraft, currency finance.Currency) (decimal.Decimal, error) {
	var fields []core.FieldError
	draft.Notes = strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return decimal.Zero, &core.ValidationError{Fields: fields}
	}
	ids := make([]uuid.UUID, 0, len(draft.Lines))
	for _, l := range draft.Lines {
		ids = append(ids, l.VendorID)
	}
	rows, err := q.LockVendorsOfOpeningPayable(ctx, ids)
	if err != nil {
		return decimal.Zero, fmt.Errorf("lock vendors: %w", err)
	}
	active := make(map[uuid.UUID]bool, len(rows))
	for _, row := range rows {
		active[row.ID] = row.IsActive
	}
	seen := map[billNumberKey]bool{}
	total := decimal.Zero
	for i := range draft.Lines {
		l := &draft.Lines[i]
		l.VendorBillNumber = strings.TrimSpace(l.VendorBillNumber)
		at := func(field string) string { return finance.LineField(i, field) }
		switch isActive, found := active[l.VendorID]; {
		case !found:
			fields = append(fields, core.FieldError{Field: at("vendor_id"), Message: "harus Vendor yang terdaftar"})
		case !isActive:
			fields = append(fields, core.FieldError{Field: at("vendor_id"), Message: "harus Vendor yang aktif"})
		}
		if l.VendorBillNumber == "" {
			fields = append(fields, core.FieldError{Field: at("vendor_bill_number"), Message: "wajib diisi"})
		} else {
			fields = core.AppendTooLong(fields, at("vendor_bill_number"), l.VendorBillNumber, core.MaxShortText)
			key := billNumberKeyOf(l.VendorID, l.VendorBillNumber)
			if seen[key] {
				fields = append(fields, core.FieldError{Field: at("vendor_bill_number"), Message: "nomor tagihan lama ini sudah ada di dokumen ini untuk Vendor yang sama"})
			}
			seen[key] = true
		}
		fields = append(fields, openingDateViolations(l, draft.DocumentDate, at)...)
		amount := finance.AmountFieldErrors(at("outstanding_amount"), l.OutstandingAmount, currency)
		if len(amount) == 0 && !l.OutstandingAmount.IsPositive() {
			amount = []core.FieldError{{Field: at("outstanding_amount"), Message: "harus lebih dari 0"}}
		}
		fields = append(fields, amount...)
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

func openingDateViolations(l *OpeningPayableLineInput, documentDate time.Time, at func(string) string) []core.FieldError {
	var fields []core.FieldError
	switch {
	case l.BillDate.IsZero():
		fields = append(fields, core.FieldError{Field: at("bill_date"), Message: "wajib diisi"})
	case !documentDate.IsZero() && l.BillDate.After(documentDate):
		fields = append(fields, core.FieldError{Field: at("bill_date"), Message: "tidak boleh sesudah tanggal dokumen"})
	}
	switch {
	case l.DueDate.IsZero():
		fields = append(fields, core.FieldError{Field: at("due_date"), Message: "wajib diisi"})
	case !l.BillDate.IsZero() && l.DueDate.Before(l.BillDate):
		fields = append(fields, core.FieldError{Field: at("due_date"), Message: "tidak boleh lebih awal dari tanggal tagihan lama"})
	}
	return fields
}

// Get reads one with its lines.
func (s openingPayables) Get(ctx context.Context, id uuid.UUID) (OpeningPayable, error) {
	var (
		row      store.GetOpeningPayableRow
		rows     []store.ListOpeningPayableLinesRow
		paid     map[uuid.UUID][]finance.Reduction
		pending  map[uuid.UUID][]PendingPayment
		required bool
	)
	trail, err := finance.ReadWithTrail(ctx, s.pool, s.finance, "opening payable", func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		var none finance.DocumentTrailRecord
		q := s.q.WithTx(tx)
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceOpeningPayable); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetOpeningPayable(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return none, ErrOpeningPayableNotFound
		}
		if err != nil {
			return none, fmt.Errorf("read opening payable: %w", err)
		}
		if rows, err = q.ListOpeningPayableLines(ctx, id); err != nil {
			return none, fmt.Errorf("read opening payable lines: %w", err)
		}
		if row.Status == string(finance.DocumentPosted) {
			if paid, err = billReductions(ctx, q, uuid.Nil, openingLineIDs(rows)...); err != nil {
				return none, fmt.Errorf("opening payable: %w", err)
			}
			if pending, err = pendingPayments(ctx, q, uuid.Nil, openingLineIDs(rows)); err != nil {
				return none, fmt.Errorf("opening payable: %w", err)
			}
		}
		return openingPayableTrailRecord(row), nil
	})
	if err != nil {
		return OpeningPayable{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return OpeningPayable{}, err
	}
	lines := make([]OpeningPayableLine, 0, len(rows))
	for _, l := range rows {
		var settlement *Settlement
		if row.Status == string(finance.DocumentPosted) {
			value := settlementOf(l.OutstandingAmount, paid[l.ID])
			value.PendingPayments = pending[l.ID]
			settlement = &value
		}
		lines = append(lines, OpeningPayableLine{
			ID:                l.ID,
			LineNo:            l.LineNo,
			Vendor:            VendorRef{ID: l.VendorID, Code: l.VendorCode, Name: l.VendorName},
			VendorBillNumber:  l.VendorBillNumber,
			BillDate:          l.BillDate,
			DueDate:           l.DueDate,
			OutstandingAmount: l.OutstandingAmount,
			Settlement:        settlement,
		})
	}
	return OpeningPayable{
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

// List is the Opening Payables matching filter, newest first, one page at a time.
func (s openingPayables) List(ctx context.Context, filter OpeningPayableFilter, page core.Page) (OpeningPayablePage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return OpeningPayablePage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.UnowedQueues, filter.Sort, openingSortKeys...); err != nil {
		return OpeningPayablePage{}, err
	}
	match := store.SummarizeOpeningPayablesParams{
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
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListOpeningPayablesRow, error) {
			var err error
			if match.ApprovalRequired, match.ForbidOwnPosting, err = s.finance.QueueRulesIn(ctx, tx, JournalSourceOpeningPayable); err != nil {
				return nil, err
			}
			rows, err := s.q.WithTx(tx).ListOpeningPayables(ctx, store.ListOpeningPayablesParams{
				ApprovalRequired: match.ApprovalRequired,
				Status:           match.Status, DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
				SearchAmount: match.SearchAmount,
				CreatedBy:    match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list opening payables: %w", err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeOpeningPayablesRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeOpeningPayables(ctx, match)
			if err != nil {
				return summary, fmt.Errorf("summarize opening payables: %w", err)
			}
			return summary, nil
		},
	)
	if err != nil {
		return OpeningPayablePage{}, fmt.Errorf("read opening payable page: %w", err)
	}
	items := make([]OpeningPayableSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return OpeningPayablePage{}, err
		}
		items = append(items, OpeningPayableSummary{
			Returned: row.Returned,
			ID:       row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			DocumentDate: row.DocumentDate, Currency: currency, Total: row.Total, LineCount: row.LineCount,
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return OpeningPayablePage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// FormOptions lists what an Opening Payable form may choose.
func (s openingPayables) FormOptions(ctx context.Context) (OpeningPayableFormOptions, error) {
	var (
		currency finance.Currency
		vendors  []VendorRef
	)
	// One snapshot, so the currency and the Vendors on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("opening payable currency: %w", err)
		}
		currency = documentCurrency.Currency
		rows, err := s.q.WithTx(tx).ListActiveVendorRefs(ctx)
		if err != nil {
			return fmt.Errorf("list active vendors: %w", err)
		}
		vendors = make([]VendorRef, 0, len(rows))
		for _, row := range rows {
			vendors = append(vendors, VendorRef(row))
		}
		return nil
	})
	if err != nil {
		return OpeningPayableFormOptions{}, err
	}
	return OpeningPayableFormOptions{Currency: currency, Vendors: vendors}, nil
}

func openingPayableTrailRecord(row store.GetOpeningPayableRow) finance.DocumentTrailRecord {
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
