package sales

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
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

var ErrInvoiceHandoverNotFound = core.NotFound("tanda terima faktur tidak ditemukan")

// activeHandoverKey is the unique index that keeps an invoice in one Invoice Handover that is
// not cancelled.
const activeHandoverKey = "sls_invoice_handover_invoices_active_key"

// HandoverStatus is where an Invoice Handover stands.
type HandoverStatus string

const (
	HandoverAwaiting  HandoverStatus = "AWAITING"
	HandoverReceived  HandoverStatus = "RECEIVED"
	HandoverCancelled HandoverStatus = "CANCELLED"
)

// HandoverEnclosure is a paper handed over with the invoices, ticked from a fixed list.
type HandoverEnclosure string

// handoverEnclosures are every HandoverEnclosure, in the order they are stored and printed.
var handoverEnclosures = []HandoverEnclosure{"INVOICE", "TAX_INVOICE", "RECEIPT", "CONTRACT", "WORK_REPORT"}

// HandoverKinds are the kinds of bill, JournalSourceSalesInvoice and JournalSourceCustomerDeposit,
// a User may read. Only those are offered to a new Invoice Handover, and accepted by it.
type HandoverKinds []finance.JournalSourceType

func (k HandoverKinds) strings() []string {
	out := make([]string, 0, len(k))
	for _, kind := range k {
		out = append(out, string(kind))
	}
	return out
}

// InvoiceHandoverDraft is what a User fills in to make an Invoice Handover.
type InvoiceHandoverDraft struct {
	CustomerID      uuid.UUID
	HandoverDate    time.Time
	InvoiceIDs      []uuid.UUID
	Enclosures      []HandoverEnclosure
	OtherEnclosures string
	Notes           string
}

// HandoverReceiptInput is who received the papers of an Invoice Handover, and when.
type HandoverReceiptInput struct {
	RecipientName string
	ReceivedDate  time.Time
}

// InvoiceHandover is the record that Sales Invoices were handed to their Customer (GLOSSARY:
// Invoice Handover, label Tanda Terima Faktur). It touches neither the ledger nor its invoices.
type InvoiceHandover struct {
	ID     uuid.UUID
	Number string
	Status HandoverStatus
	// Customer is named as it was when the handover was made, as is BillingAddress.
	Customer        CustomerRef
	BillingAddress  string
	HandoverDate    time.Time
	Enclosures      []HandoverEnclosure
	OtherEnclosures string
	Notes           string
	// Receipt is nil until one is recorded; a cancelled handover keeps the one it had.
	Receipt      *HandoverReceipt
	Cancellation *HandoverCancellation
	Invoices     []HandoverInvoice
	// Total is Σ the Total of the invoices not VOIDED since.
	Total     decimal.Decimal
	Currency  finance.Currency
	Version   int32
	CreatedAt time.Time
	CreatedBy core.UserRef
}

// HandoverReceipt is the recorded receipt of an Invoice Handover, and who recorded it.
type HandoverReceipt struct {
	RecipientName string
	ReceivedDate  time.Time
	RecordedAt    time.Time
	RecordedBy    core.UserRef
}

// HandoverCancellation is why an Invoice Handover was cancelled, and by whom.
type HandoverCancellation struct {
	Reason string
	At     time.Time
	By     core.UserRef
}

// HandoverInvoice is a Sales Invoice or Customer Deposit as an Invoice Handover lists it, read from
// the document.
type HandoverInvoice struct {
	ID     uuid.UUID
	Kind   finance.JournalSourceType
	Number string
	// Status is POSTED, or VOIDED when the invoice was voided after it was handed over.
	Status      finance.DocumentStatus
	InvoiceDate time.Time
	DueDate     time.Time
	// TaxInvoiceNumber is empty until a Faktur Pajak is recorded.
	TaxInvoiceNumber string
	Total            decimal.Decimal
}

// InvoiceHandoverFilter keeps the Invoice Handovers matching every field set; nil fields keep all.
// Number matches any part of the number, and the date range, inclusive, is of the handover date.
var handoverSortKeys = []string{"code", "customer", "date", "total"}

type InvoiceHandoverFilter struct {
	Status         *HandoverStatus
	CustomerID     *uuid.UUID
	SalesInvoiceID *uuid.UUID
	DateFrom       *time.Time
	DateTo         *time.Time
	// Search keeps those whose number, Customer, recipient, or an invoice or Faktur Pajak number on it
	// holds it, or whose Total it writes. While searching, the dates are not applied.
	Search string
	// Queue keeps those of one queue, which is Menunggu diterima only.
	Queue *HandoverStatus
	// Sort is one of handoverSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

// InvoiceHandoverSummary is one row of the Invoice Handover list.
type InvoiceHandoverSummary struct {
	ID            uuid.UUID
	Number        string
	Status        HandoverStatus
	Customer      CustomerRef
	HandoverDate  time.Time
	ReceivedDate  *time.Time
	RecipientName string
	Total         decimal.Decimal
	Currency      finance.Currency
}

// InvoiceHandoverPage counts every match of the filter, not just this page.
// HandoverListSummary is what the list of Tanda Terima adds up over every page of its filters.
type HandoverListSummary struct {
	// All and Awaiting count the handovers of each queue, whichever queue is shown.
	All, Awaiting int64
	// Counted and Total are of those of the queue shown that are not Dibatalkan.
	Counted int64
	Total   decimal.Decimal
}

type InvoiceHandoverPage struct {
	Items   []InvoiceHandoverSummary
	Total   int64
	Summary HandoverListSummary
}

// InvoiceHandoverFormOptions is what an Invoice Handover form may choose: the Customers with a
// posted bill no handover has, and those bills of the Customer asked for.
type InvoiceHandoverFormOptions struct {
	Currency  finance.Currency
	Customers []CustomerRef
	Invoices  []HandoverInvoice
}

func (s *service) CreateInvoiceHandover(ctx context.Context, by uuid.UUID, kinds HandoverKinds, draft InvoiceHandoverDraft) (InvoiceHandover, error) {
	draft.OtherEnclosures, draft.Notes = strings.TrimSpace(draft.OtherEnclosures), strings.TrimSpace(draft.Notes)
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		checked, err := checkHandoverDraft(ctx, q, kinds, draft)
		if err != nil {
			return err
		}
		number, err := s.core.NextDocumentNumber(ctx, tx, core.DocumentTypeInvoiceHandover, draft.HandoverDate)
		if err != nil {
			return err
		}
		enclosures := make([]string, 0, len(draft.Enclosures))
		for _, enclosure := range handoverEnclosures {
			if slices.Contains(draft.Enclosures, enclosure) {
				enclosures = append(enclosures, string(enclosure))
			}
		}
		id, err = q.InsertInvoiceHandover(ctx, store.InsertInvoiceHandoverParams{
			Number: number, CustomerID: draft.CustomerID, CustomerName: checked.customerName,
			BillingAddress: checked.billingAddress, HandoverDate: draft.HandoverDate, Enclosures: enclosures,
			OtherEnclosures: core.OptionalText(draft.OtherEnclosures), Notes: core.OptionalText(draft.Notes),
			Now: s.now(), By: by,
		})
		if err != nil {
			return fmt.Errorf("insert invoice handover: %w", err)
		}
		for i, invoiceID := range checked.invoiceIDs {
			err := q.InsertInvoiceHandoverInvoice(ctx, store.InsertInvoiceHandoverInvoiceParams{
				HandoverID: id, LineNo: int32(i + 1), SalesInvoiceID: invoiceID, //nolint:gosec // bounded by MaxDocumentLines.
			})
			// Another handover took the invoice since it was checked.
			if db.IsUniqueViolation(err, activeHandoverKey) {
				return core.InvalidField("invoice_ids", "sudah ada dokumen yang masuk Tanda Terima lain; muat ulang pilihan dokumen")
			}
			if err != nil {
				return fmt.Errorf("insert invoice handover invoice %d: %w", i+1, err)
			}
		}
		return nil
	})
	if err != nil {
		return InvoiceHandover{}, fmt.Errorf("create invoice handover: %w", err)
	}
	return s.InvoiceHandover(ctx, id)
}

// checkedHandover is what a draft that may be saved takes from its Customer and invoices.
type checkedHandover struct {
	customerName   string
	billingAddress string
	// invoiceIDs are in the order the handover lists them: by invoice date, then number.
	invoiceIDs []uuid.UUID
}

// checkHandoverDraft rejects, with every problem at once, what no Invoice Handover may hold.
func checkHandoverDraft(ctx context.Context, q *store.Queries, kinds HandoverKinds, draft InvoiceHandoverDraft) (checkedHandover, error) {
	var (
		checked checkedHandover
		fields  []core.FieldError
	)
	refuse := func(field, message string) {
		fields = append(fields, core.FieldError{Field: field, Message: message})
	}
	switch customer, err := q.GetHandoverCustomer(ctx, draft.CustomerID); {
	case draft.CustomerID == uuid.Nil:
		refuse("customer_id", "wajib diisi")
	case errors.Is(err, pgx.ErrNoRows):
		refuse("customer_id", "harus Pelanggan yang terdaftar")
	case err != nil:
		return checked, fmt.Errorf("lock customer: %w", err)
	default:
		checked.customerName, checked.billingAddress = customer.Name, customer.BillingAddress
	}
	if draft.HandoverDate.IsZero() {
		refuse("handover_date", "wajib diisi")
	}
	for _, enclosure := range draft.Enclosures {
		if !slices.Contains(handoverEnclosures, enclosure) {
			refuse("enclosures", "berisi kelengkapan yang tidak dikenal")
			break
		}
	}
	fields = core.AppendTooLong(fields, "other_enclosures", draft.OtherEnclosures, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)

	ids := slices.Clone(draft.InvoiceIDs)
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	switch {
	case len(ids) == 0:
		refuse("invoice_ids", "pilih minimal satu Faktur Penjualan atau Uang Muka Pelanggan")
	case len(ids) > core.MaxDocumentLines:
		refuse("invoice_ids", fmt.Sprintf("paling banyak %d dokumen", core.MaxDocumentLines))
	case len(slices.Compact(slices.Clone(ids))) != len(ids):
		refuse("invoice_ids", "satu dokumen hanya boleh dipilih sekali")
	default:
		rows, err := q.ListHandoverInvoiceCandidates(ctx, store.ListHandoverInvoiceCandidatesParams{Ids: ids, Kinds: kinds.strings()})
		if err != nil {
			return checked, fmt.Errorf("lock sales invoices: %w", err)
		}
		if len(rows) != len(ids) {
			refuse("invoice_ids", "harus Faktur Penjualan atau Uang Muka Pelanggan yang terdaftar")
		}
		slices.SortFunc(rows, func(a, b store.ListHandoverInvoiceCandidatesRow) int {
			return cmp.Or(a.InvoiceDate.Compare(b.InvoiceDate), strings.Compare(db.TextOf(a.Number), db.TextOf(b.Number)))
		})
		// One message for them all: the form shows one per field.
		var refused []string
		for _, row := range rows {
			code := cmp.Or(db.TextOf(row.Number), row.DraftCode)
			switch {
			case row.CustomerID != draft.CustomerID:
				refused = append(refused, code+" bukan milik Pelanggan ini")
			case finance.DocumentStatus(row.Status) != finance.DocumentPosted:
				refused = append(refused, code+" belum Diposting atau sudah di-Void")
			case row.HandoverNumber != nil:
				refused = append(refused, code+" sudah ada di Tanda Terima "+*row.HandoverNumber)
			}
			checked.invoiceIDs = append(checked.invoiceIDs, row.ID)
		}
		if len(refused) > 0 {
			refuse("invoice_ids", strings.Join(refused, "; "))
		}
	}
	if len(fields) > 0 {
		return checked, &core.ValidationError{Fields: fields}
	}
	return checked, nil
}

func (s *service) RecordInvoiceHandoverReceipt(ctx context.Context, by uuid.UUID, id uuid.UUID, in HandoverReceiptInput, version int) (InvoiceHandover, error) {
	in.RecipientName = strings.TrimSpace(in.RecipientName)
	err := s.changeHandover(ctx, id, version, func(q *store.Queries, locked store.LockInvoiceHandoverRow) error {
		var fields []core.FieldError
		if in.RecipientName == "" {
			fields = append(fields, core.FieldError{Field: "recipient_name", Message: "wajib diisi"})
		} else {
			fields = core.AppendTooLong(fields, "recipient_name", in.RecipientName, core.MaxShortText)
		}
		switch {
		case in.ReceivedDate.IsZero():
			fields = append(fields, core.FieldError{Field: "received_date", Message: "wajib diisi"})
		case in.ReceivedDate.Before(locked.HandoverDate):
			fields = append(fields, core.FieldError{Field: "received_date", Message: "tidak boleh lebih awal dari tanggal penyerahan"})
		case in.ReceivedDate.After(core.Today(s.now())):
			fields = append(fields, core.FieldError{Field: "received_date", Message: "tidak boleh di masa depan"})
		}
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		return q.RecordInvoiceHandoverReceipt(ctx, store.RecordInvoiceHandoverReceiptParams{
			ID: id, RecipientName: &in.RecipientName, ReceivedDate: &in.ReceivedDate, Now: s.now(), By: by,
		})
	})
	if err != nil {
		return InvoiceHandover{}, fmt.Errorf("record invoice handover receipt: %w", err)
	}
	return s.InvoiceHandover(ctx, id)
}

func (s *service) CancelInvoiceHandover(ctx context.Context, by uuid.UUID, id uuid.UUID, reason string, version int) (InvoiceHandover, error) {
	reason = strings.TrimSpace(reason)
	err := s.changeHandover(ctx, id, version, func(q *store.Queries, _ store.LockInvoiceHandoverRow) error {
		if reason == "" {
			return core.InvalidField("reason", "wajib diisi")
		}
		if fields := core.AppendTooLong(nil, "reason", reason, core.MaxLongText); len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		if err := q.CancelInvoiceHandover(ctx, store.CancelInvoiceHandoverParams{ID: id, Reason: &reason, Now: s.now(), By: by}); err != nil {
			return fmt.Errorf("cancel: %w", err)
		}
		return q.ReleaseInvoiceHandoverInvoices(ctx, id)
	})
	if err != nil {
		return InvoiceHandover{}, fmt.Errorf("cancel invoice handover: %w", err)
	}
	return s.InvoiceHandover(ctx, id)
}

// changeHandover runs change on the handover locked at version, unless it is cancelled.
func (s *service) changeHandover(ctx context.Context, id uuid.UUID, version int, change func(*store.Queries, store.LockInvoiceHandoverRow) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := q.LockInvoiceHandover(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrInvoiceHandoverNotFound
		}
		if err != nil {
			return fmt.Errorf("lock invoice handover: %w", err)
		}
		if int(locked.Version) != version {
			return core.ErrVersionConflict
		}
		if HandoverStatus(locked.Status) == HandoverCancelled {
			return core.InvalidField("status", "Tanda Terima ini sudah dibatalkan")
		}
		return change(q, locked)
	})
}

func (s *service) InvoiceHandover(ctx context.Context, id uuid.UUID) (InvoiceHandover, error) {
	var (
		row   store.GetInvoiceHandoverRow
		rows  []store.ListInvoiceHandoverInvoicesRow
		users map[uuid.UUID]core.UserRef
	)
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		row, err = q.GetInvoiceHandover(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrInvoiceHandoverNotFound
		}
		if err != nil {
			return fmt.Errorf("read invoice handover: %w", err)
		}
		if rows, err = q.ListInvoiceHandoverInvoices(ctx, id); err != nil {
			return fmt.Errorf("read invoice handover invoices: %w", err)
		}
		ids := []uuid.UUID{row.CreatedByUserID}
		for _, user := range []*uuid.UUID{row.ReceiptRecordedByUserID, row.CancelledByUserID} {
			if user != nil {
				ids = append(ids, *user)
			}
		}
		if users, err = s.core.UserRefsIn(ctx, tx, ids); err != nil {
			return fmt.Errorf("resolve users: %w", err)
		}
		return nil
	})
	if err != nil {
		return InvoiceHandover{}, err
	}
	handover := InvoiceHandover{
		ID: row.ID, Number: row.Number, Status: HandoverStatus(row.Status),
		Customer:       CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		BillingAddress: row.BillingAddress, HandoverDate: row.HandoverDate,
		Enclosures:      make([]HandoverEnclosure, 0, len(row.Enclosures)),
		OtherEnclosures: db.TextOf(row.OtherEnclosures), Notes: db.TextOf(row.Notes),
		Invoices: make([]HandoverInvoice, 0, len(rows)),
		Version:  row.Version, CreatedAt: row.CreatedAt, CreatedBy: users[row.CreatedByUserID],
	}
	for _, enclosure := range row.Enclosures {
		handover.Enclosures = append(handover.Enclosures, HandoverEnclosure(enclosure))
	}
	if row.ReceivedDate != nil {
		handover.Receipt = &HandoverReceipt{
			RecipientName: db.TextOf(row.RecipientName), ReceivedDate: *row.ReceivedDate,
			RecordedAt: *row.ReceiptRecordedAt, RecordedBy: users[*row.ReceiptRecordedByUserID],
		}
	}
	if row.CancelledAt != nil {
		handover.Cancellation = &HandoverCancellation{
			Reason: db.TextOf(row.CancelReason), At: *row.CancelledAt, By: users[*row.CancelledByUserID],
		}
	}
	for _, r := range rows {
		invoice := handoverInvoiceOf(r)
		if invoice.Status != finance.DocumentVoided {
			handover.Total = handover.Total.Add(invoice.Total)
		}
		if handover.Currency, err = finance.CurrencyOf(r.CurrencyCode); err != nil {
			return InvoiceHandover{}, err
		}
		handover.Invoices = append(handover.Invoices, invoice)
	}
	return handover, nil
}

func handoverInvoiceOf(row store.ListInvoiceHandoverInvoicesRow) HandoverInvoice {
	return HandoverInvoice{
		ID: row.ID, Kind: finance.JournalSourceType(row.Kind), Number: cmp.Or(db.TextOf(row.Number), row.DraftCode), Status: finance.DocumentStatus(row.Status),
		InvoiceDate: row.InvoiceDate, DueDate: row.DueDate,
		TaxInvoiceNumber: db.TextOf(row.TaxInvoiceNumber), Total: row.Total,
	}
}

func (s *service) InvoiceHandovers(ctx context.Context, filter InvoiceHandoverFilter, page core.Page) (InvoiceHandoverPage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if filter.Queue != nil && *filter.Queue != HandoverAwaiting {
		return InvoiceHandoverPage{}, core.InvalidField("queue", "harus "+string(HandoverAwaiting))
	}
	if err := finance.CheckListOrder(nil, nil, filter.Sort, handoverSortKeys...); err != nil {
		return InvoiceHandoverPage{}, err
	}
	match := store.SummarizeInvoiceHandoversParams{
		CustomerID: filter.CustomerID, SalesInvoiceID: filter.SalesInvoiceID,
		DateFrom: filter.DateFrom, DateTo: filter.DateTo, SearchPattern: pattern, SearchAmount: amount,
	}
	if filter.Status != nil {
		match.Status = new(string(*filter.Status))
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListInvoiceHandoversRow, error) {
			rows, err := s.q.WithTx(tx).ListInvoiceHandovers(ctx, store.ListInvoiceHandoversParams{
				Status: match.Status, CustomerID: match.CustomerID, SalesInvoiceID: match.SalesInvoiceID,
				DateFrom: match.DateFrom, DateTo: match.DateTo, SearchPattern: match.SearchPattern,
				SearchAmount: match.SearchAmount, Queue: match.Queue, Sort: filter.Sort, PageOffset: page.Offset(),
				PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list invoice handovers: %w", err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeInvoiceHandoversRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeInvoiceHandovers(ctx, match)
			if err != nil {
				return summary, fmt.Errorf("summarize invoice handovers: %w", err)
			}
			return summary, nil
		},
	)
	if err != nil {
		return InvoiceHandoverPage{}, fmt.Errorf("read invoice handover page: %w", err)
	}
	items := make([]InvoiceHandoverSummary, 0, len(rows))
	for _, r := range rows {
		currency, err := finance.CurrencyOf(r.CurrencyCode)
		if err != nil {
			return InvoiceHandoverPage{}, err
		}
		items = append(items, InvoiceHandoverSummary{
			ID: r.ID, Number: r.Number, Status: HandoverStatus(r.Status),
			Customer:     CustomerRef{ID: r.CustomerID, Code: r.CustomerCode, Name: r.CustomerName},
			HandoverDate: r.HandoverDate, ReceivedDate: r.ReceivedDate, RecipientName: db.TextOf(r.RecipientName),
			Total: r.Total, Currency: currency,
		})
	}
	totals := HandoverListSummary{
		All: summary.AllCount, Awaiting: summary.AwaitingCount, Counted: summary.Counted, Total: summary.CountedTotal,
	}
	shown := totals.All
	if filter.Queue != nil {
		shown = totals.Awaiting
	}
	return InvoiceHandoverPage{Items: items, Total: shown, Summary: totals}, nil
}

func (s *service) InvoiceHandoverFormOptions(ctx context.Context, kinds HandoverKinds, customerID *uuid.UUID) (InvoiceHandoverFormOptions, error) {
	var options InvoiceHandoverFormOptions
	// One snapshot, so the Customers on offer and the invoices of the one asked for agree.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("invoice handover currency: %w", err)
		}
		options.Currency = currency.Currency
		customers, err := q.ListHandoverCustomerRefs(ctx, kinds.strings())
		if err != nil {
			return fmt.Errorf("list customers with invoices to hand over: %w", err)
		}
		options.Customers = make([]CustomerRef, 0, len(customers))
		for _, row := range customers {
			options.Customers = append(options.Customers, CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name})
		}
		options.Invoices = []HandoverInvoice{}
		if customerID == nil {
			return nil
		}
		invoices, err := q.ListHandoverOpenInvoices(ctx, store.ListHandoverOpenInvoicesParams{CustomerID: *customerID, Kinds: kinds.strings()})
		if err != nil {
			return fmt.Errorf("list invoices to hand over: %w", err)
		}
		for _, row := range invoices {
			options.Invoices = append(options.Invoices, handoverInvoiceOf(store.ListInvoiceHandoverInvoicesRow(row)))
		}
		return nil
	})
	if err != nil {
		return InvoiceHandoverFormOptions{}, err
	}
	return options, nil
}

func (s *service) InvoiceHandoverCustomers(ctx context.Context) ([]CustomerRef, error) {
	rows, err := s.q.ListHandoverFilterCustomerRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list invoice handover customers: %w", err)
	}
	customers := make([]CustomerRef, 0, len(rows))
	for _, row := range rows {
		customers = append(customers, CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name})
	}
	return customers, nil
}
