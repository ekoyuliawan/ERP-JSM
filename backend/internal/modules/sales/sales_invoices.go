package sales

import (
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

var ErrSalesInvoiceNotFound = errors.New("faktur penjualan tidak ditemukan")

// SalesInvoiceStatus is the Document Status of a Sales Invoice: DRAFT → SUBMITTED → POSTED →
// VOIDED. Only a DRAFT may be changed or deleted.
type SalesInvoiceStatus string

const (
	SalesInvoiceStatusDraft     SalesInvoiceStatus = "DRAFT"
	SalesInvoiceStatusSubmitted SalesInvoiceStatus = "SUBMITTED"
	SalesInvoiceStatusPosted    SalesInvoiceStatus = "POSTED"
	SalesInvoiceStatusVoided    SalesInvoiceStatus = "VOIDED"
)

// CustomerRef identifies a Customer where a Sales Invoice names it.
type CustomerRef struct {
	ID   uuid.UUID
	Code string
	Name string
}

// SalesInvoiceDraft is what a User fills in for a draft Sales Invoice, on create and on every
// change. Lines are numbered in the order given.
type SalesInvoiceDraft struct {
	CustomerID        uuid.UUID
	InvoiceDate       time.Time
	DueDate           time.Time
	CustomerReference string
	Notes             string
	Lines             []SalesInvoiceLineInput
}

type SalesInvoiceLineInput struct {
	ItemID      uuid.UUID
	Description string
	Quantity    decimal.Decimal
	UnitPrice   decimal.Decimal
	// TaxCodeID is nil for a line that bears no PPN, e.g. a reimbursement (ADR 0004).
	TaxCodeID    *uuid.UUID
	CostCenterID *uuid.UUID
}

// SalesInvoice is a Sales Invoice (GLOSSARY: Sales Invoice, label Faktur Penjualan) with every
// amount as the server worked it out.
type SalesInvoice struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the invoice is POSTED.
	Number            *string
	Status            SalesInvoiceStatus
	Customer          CustomerRef
	InvoiceDate       time.Time
	DueDate           time.Time
	CustomerReference string
	Notes             string
	Currency          finance.Currency
	ExchangeRate      decimal.Decimal
	Lines             []SalesInvoiceLine
	// Subtotal is Σ Amount, TotalDPP Σ DPPAmount, TotalPPN Σ PPNAmount, and Total
	// Subtotal + TotalPPN.
	Subtotal decimal.Decimal
	TotalDPP decimal.Decimal
	TotalPPN decimal.Decimal
	Total    decimal.Decimal
	// BilledCustomer is nil while the invoice is a DRAFT.
	BilledCustomer *BilledCustomer
	Version        int32
	CreatedAt      time.Time
	CreatedBy      core.UserRef
	UpdatedAt      time.Time
	UpdatedBy      core.UserRef
	// SubmittedAt and SubmittedBy are nil while the invoice is a DRAFT.
	SubmittedAt *time.Time
	SubmittedBy *core.UserRef
	// PostedAt, PostedBy and JournalEntry are nil until the invoice is POSTED.
	PostedAt     *time.Time
	PostedBy     *core.UserRef
	JournalEntry *finance.JournalEntry
	// The void and its Reversing Journal Entry are nil, and VoidReason empty, until the invoice
	// is VOIDED.
	VoidedAt             *time.Time
	VoidedBy             *core.UserRef
	VoidDate             *time.Time
	VoidReason           string
	ReversalJournalEntry *finance.JournalEntry
}

type SalesInvoiceLine struct {
	LineNo      int32
	Item        core.ItemRef
	Description string
	Quantity    decimal.Decimal
	// Unit and RevenueAccount are copied from the Item on every save of a draft.
	Unit      string
	UnitPrice decimal.Decimal
	// Amount is Quantity × UnitPrice rounded half-up to the currency's minor unit.
	Amount         decimal.Decimal
	TaxCode        *finance.TaxCodeRef
	DPPAmount      decimal.Decimal
	PPNAmount      decimal.Decimal
	RevenueAccount finance.AccountRef
	CostCenter     *core.CostCenterRef
}

func (s *service) CreateSalesInvoice(ctx context.Context, by uuid.UUID, draft SalesInvoiceDraft) (SalesInvoice, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.invoiceCurrency(ctx, tx)
		if err != nil {
			return err
		}
		lines, err := s.priceDraft(ctx, q, &draft, currency, nil)
		if err != nil {
			return err
		}
		n, err := q.NextSalesInvoiceDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		params := store.InsertSalesInvoiceParams{
			DraftCode:         fmt.Sprintf("DRAFT-%04d", n),
			CustomerID:        draft.CustomerID,
			InvoiceDate:       draft.InvoiceDate,
			DueDate:           draft.DueDate,
			CustomerReference: optional(draft.CustomerReference),
			Notes:             optional(draft.Notes),
			CurrencyCode:      currency.Code,
			// Slice 3 invoices only in the Base Currency, whose rate to itself is 1 (ADR 0003).
			ExchangeRate: "1",
			Now:          s.now(),
			By:           by,
		}
		params.Subtotal, params.TotalDpp, params.TotalPpn, params.Total = totalsOf(lines, pricedParts).columns()
		id, err = q.InsertSalesInvoice(ctx, params)
		if err != nil {
			return fmt.Errorf("insert sales invoice: %w", err)
		}
		return insertInvoiceLines(ctx, q, id, lines)
	})
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("create sales invoice: %w", err)
	}
	return s.SalesInvoice(ctx, id)
}

func (s *service) UpdateSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, draft SalesInvoiceDraft, version int) (SalesInvoice, error) {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := lockInvoice(ctx, q, id)
		if err != nil {
			return err
		}
		currency, err := s.invoiceCurrency(ctx, tx)
		if err != nil {
			return err
		}
		lines, err := s.priceDraft(ctx, q, &draft, currency, core.VersionViolations(version))
		if err != nil {
			return err
		}
		// A DRAFT with another version, or an invoice no longer a DRAFT (moving on from DRAFT
		// bumps the version too), was changed since it was read.
		if !core.IsCurrentVersion(version, locked.Version) || SalesInvoiceStatus(locked.Status) != SalesInvoiceStatusDraft {
			return ErrVersionConflict
		}
		params := store.UpdateSalesInvoiceParams{
			ID:                id,
			Version:           locked.Version,
			CustomerID:        draft.CustomerID,
			InvoiceDate:       draft.InvoiceDate,
			DueDate:           draft.DueDate,
			CustomerReference: optional(draft.CustomerReference),
			Notes:             optional(draft.Notes),
			Now:               s.now(),
			By:                by,
		}
		params.Subtotal, params.TotalDpp, params.TotalPpn, params.Total = totalsOf(lines, pricedParts).columns()
		rows, err := q.UpdateSalesInvoice(ctx, params)
		if err != nil {
			return fmt.Errorf("update sales invoice: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		if err := q.DeleteSalesInvoiceLines(ctx, id); err != nil {
			return fmt.Errorf("delete sales invoice lines: %w", err)
		}
		return insertInvoiceLines(ctx, q, id, lines)
	})
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("save sales invoice: %w", err)
	}
	return s.SalesInvoice(ctx, id)
}

// lockInvoice locks the invoice id FOR UPDATE; ErrSalesInvoiceNotFound if there is none.
func lockInvoice(ctx context.Context, q *store.Queries, id uuid.UUID) (store.LockSalesInvoiceRow, error) {
	locked, err := q.LockSalesInvoice(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return locked, ErrSalesInvoiceNotFound
	}
	if err != nil {
		return locked, fmt.Errorf("lock sales invoice: %w", err)
	}
	return locked, nil
}

// invoiceCurrency is the Base Currency, the only one a Slice 3 invoice is in (ADR 0003).
func (s *service) invoiceCurrency(ctx context.Context, tx pgx.Tx) (finance.Currency, error) {
	code, err := s.core.BaseCurrencyCode(ctx, tx)
	if err != nil {
		return finance.Currency{}, err
	}
	return finance.CurrencyOf(code)
}

func insertInvoiceLines(ctx context.Context, q *store.Queries, id uuid.UUID, lines []store.InsertSalesInvoiceLineParams) error {
	for _, l := range lines {
		l.SalesInvoiceID = id
		if err := q.InsertSalesInvoiceLine(ctx, l); err != nil {
			return fmt.Errorf("insert sales invoice line %d: %w", l.LineNo, err)
		}
	}
	return nil
}

// priceDraft trims draft, rejects what no draft may hold with every problem at once, and works
// out each line as it is stored: its unit and Revenue Account copied from the Item, and its
// amount, DPP and PPN rounded to currency's minor unit. Whether the Customer, Items, Tax Codes
// and Cost Centers are still active waits for submit.
func (s *service) priceDraft(ctx context.Context, q *store.Queries, draft *SalesInvoiceDraft, currency finance.Currency, fields []core.FieldError) ([]store.InsertSalesInvoiceLineParams, error) {
	draft.CustomerReference, draft.Notes = strings.TrimSpace(draft.CustomerReference), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "customer_reference", draft.CustomerReference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
	}
	header, err := headerViolations(ctx, q, *draft)
	fields = append(fields, header...)
	if err != nil {
		return nil, err
	}
	refs, err := s.lineRefs(ctx, q, draft.Lines)
	if err != nil {
		return nil, err
	}
	minorUnit := int32(currency.MinorUnit) //nolint:gosec // ISO 4217 minor units are 0 to 4.
	lines := make([]store.InsertSalesInvoiceLineParams, 0, len(draft.Lines))
	for i, l := range draft.Lines {
		l.Description = strings.TrimSpace(l.Description)
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		item, isItem := refs.items[l.ItemID]
		revenueAccountID, sold := refs.revenueOf[l.ItemID]
		switch {
		case !isItem:
			fields = append(fields, core.FieldError{Field: at("item_id"), Message: "harus Barang/Jasa yang terdaftar"})
		case !sold:
			fields = append(fields, core.FieldError{Field: at("item_id"), Message: "belum punya Akun Pendapatan"})
		}
		if l.Description == "" {
			fields = append(fields, core.FieldError{Field: at("description"), Message: "wajib diisi"})
		} else {
			fields = core.AppendTooLong(fields, at("description"), l.Description, core.MaxLongText)
		}
		if !l.Quantity.IsPositive() {
			fields = append(fields, core.FieldError{Field: at("quantity"), Message: "harus lebih dari 0"})
		}
		amount := l.Quantity.Mul(l.UnitPrice).Round(minorUnit)
		switch {
		case l.UnitPrice.IsNegative():
			fields = append(fields, core.FieldError{Field: at("unit_price"), Message: "tidak boleh negatif"})
		case core.IsAmountTooLarge(amount):
			fields = append(fields, core.FieldError{Field: at("unit_price"), Message: "Jumlah baris (kuantitas × harga satuan) terlalu besar"})
		}
		var tax finance.LineTax
		if l.TaxCodeID != nil {
			taxCode, found := refs.taxCodes[*l.TaxCodeID]
			if found {
				tax = taxCode.Apply(amount, minorUnit)
			} else {
				fields = append(fields, core.FieldError{Field: at("tax_code_id"), Message: "harus Kode Pajak yang terdaftar"})
			}
		}
		if l.CostCenterID != nil {
			if _, found := refs.costCenters[*l.CostCenterID]; !found {
				fields = append(fields, core.FieldError{Field: at("cost_center_id"), Message: "harus Pusat Biaya yang terdaftar"})
			}
		}
		lines = append(lines, store.InsertSalesInvoiceLineParams{
			LineNo:           int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			ItemID:           l.ItemID,
			Description:      l.Description,
			Quantity:         l.Quantity.String(),
			Unit:             item.Unit,
			UnitPrice:        l.UnitPrice.String(),
			Amount:           amount.String(),
			TaxCodeID:        l.TaxCodeID,
			DppAmount:        tax.DPP.String(),
			PpnAmount:        tax.PPN.String(),
			RevenueAccountID: revenueAccountID,
			CostCenterID:     l.CostCenterID,
		})
	}
	if len(fields) > 0 {
		return nil, &core.ValidationError{Fields: fields}
	}
	return lines, nil
}

func headerViolations(ctx context.Context, q *store.Queries, draft SalesInvoiceDraft) ([]core.FieldError, error) {
	var fields []core.FieldError
	switch active, err := q.LockCustomerActivity(ctx, draft.CustomerID); {
	case errors.Is(err, pgx.ErrNoRows):
		fields = append(fields, core.FieldError{Field: "customer_id", Message: "harus Pelanggan yang terdaftar"})
	case err != nil:
		return nil, fmt.Errorf("lock customer: %w", err)
	case !active:
		fields = append(fields, core.FieldError{Field: "customer_id", Message: "harus Pelanggan yang aktif"})
	}
	if draft.InvoiceDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "invoice_date", Message: "wajib diisi"})
	}
	switch {
	case draft.DueDate.IsZero():
		fields = append(fields, core.FieldError{Field: "due_date", Message: "wajib diisi"})
	case !draft.InvoiceDate.IsZero() && draft.DueDate.Before(draft.InvoiceDate):
		fields = append(fields, core.FieldError{Field: "due_date", Message: "tidak boleh lebih awal dari tanggal faktur"})
	}
	return fields, nil
}

// invoiceLineRefs is what the lines of a draft name, as they exist now. Ids of nothing are
// absent.
type invoiceLineRefs struct {
	items       map[uuid.UUID]core.ItemRef
	revenueOf   map[uuid.UUID]uuid.UUID
	taxCodes    map[uuid.UUID]finance.TaxCodeRef
	costCenters map[uuid.UUID]core.CostCenterRef
}

func (s *service) lineRefs(ctx context.Context, q *store.Queries, lines []SalesInvoiceLineInput) (invoiceLineRefs, error) {
	var itemIDs, taxCodeIDs, costCenterIDs []uuid.UUID
	for _, l := range lines {
		itemIDs = append(itemIDs, l.ItemID)
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
		if l.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.CostCenterID)
		}
	}
	refs := invoiceLineRefs{revenueOf: map[uuid.UUID]uuid.UUID{}}
	var err error
	if refs.items, err = s.core.ItemRefs(ctx, itemIDs); err != nil {
		return refs, fmt.Errorf("resolve items: %w", err)
	}
	settings, err := q.ListItemSalesSettings(ctx, itemIDs)
	if err != nil {
		return refs, fmt.Errorf("read item sales settings: %w", err)
	}
	for _, row := range settings {
		refs.revenueOf[row.ItemID] = row.RevenueAccountID
	}
	if refs.taxCodes, err = s.finance.TaxCodeRefs(ctx, taxCodeIDs); err != nil {
		return refs, fmt.Errorf("resolve tax codes: %w", err)
	}
	if refs.costCenters, err = s.core.CostCenterRefs(ctx, costCenterIDs); err != nil {
		return refs, fmt.Errorf("resolve cost centers: %w", err)
	}
	return refs, nil
}

type invoiceTotals struct {
	subtotal, dpp, ppn decimal.Decimal
}

// columns is the Subtotal, total DPP, total PPN and Total as the invoice's row stores them.
func (t invoiceTotals) columns() (subtotal, dpp, ppn, total string) {
	return t.subtotal.String(), t.dpp.String(), t.ppn.String(), t.subtotal.Add(t.ppn).String()
}

// totalsOf sums the amount, DPP and PPN of lines, each read by parts as stored.
func totalsOf[Line any](lines []Line, parts func(Line) (amount, dpp, ppn string)) invoiceTotals {
	var t invoiceTotals
	for _, l := range lines {
		amount, dpp, ppn := parts(l)
		t.subtotal = t.subtotal.Add(decimal.RequireFromString(amount))
		t.dpp = t.dpp.Add(decimal.RequireFromString(dpp))
		t.ppn = t.ppn.Add(decimal.RequireFromString(ppn))
	}
	return t
}

func pricedParts(l store.InsertSalesInvoiceLineParams) (amount, dpp, ppn string) {
	return l.Amount, l.DppAmount, l.PpnAmount
}

func storedParts(l store.ListSalesInvoiceLinesRow) (amount, dpp, ppn string) {
	return l.Amount, l.DppAmount, l.PpnAmount
}

func (s *service) SalesInvoice(ctx context.Context, id uuid.UUID) (SalesInvoice, error) {
	var (
		row  store.GetSalesInvoiceRow
		rows []store.ListSalesInvoiceLinesRow
	)
	// One snapshot, so the header, its totals and audit, and its lines are of the same save.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		row, err = q.GetSalesInvoice(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSalesInvoiceNotFound
		}
		if err != nil {
			return fmt.Errorf("read sales invoice: %w", err)
		}
		if rows, err = q.ListSalesInvoiceLines(ctx, id); err != nil {
			return fmt.Errorf("read sales invoice lines: %w", err)
		}
		return nil
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	lines, err := s.toInvoiceLines(ctx, rows)
	if err != nil {
		return SalesInvoice{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return SalesInvoice{}, err
	}
	userIDs := []uuid.UUID{row.CreatedByUserID, row.UpdatedByUserID}
	for _, id := range []*uuid.UUID{row.SubmittedByUserID, row.PostedByUserID, row.VoidedByUserID} {
		if id != nil {
			userIDs = append(userIDs, *id)
		}
	}
	users, err := s.core.UserRefs(ctx, userIDs)
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("resolve sales invoice users: %w", err)
	}
	invoice := SalesInvoice{
		ID:                row.ID,
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		Status:            SalesInvoiceStatus(row.Status),
		Customer:          CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		InvoiceDate:       row.InvoiceDate,
		DueDate:           row.DueDate,
		CustomerReference: textOf(row.CustomerReference),
		Notes:             textOf(row.Notes),
		Currency:          currency,
		ExchangeRate:      decimal.RequireFromString(row.ExchangeRate),
		Lines:             lines,
		Subtotal:          decimal.RequireFromString(row.Subtotal),
		TotalDPP:          decimal.RequireFromString(row.TotalDpp),
		TotalPPN:          decimal.RequireFromString(row.TotalPpn),
		Total:             decimal.RequireFromString(row.Total),
		Version:           row.Version,
		CreatedAt:         row.CreatedAt,
		CreatedBy:         users[row.CreatedByUserID],
		UpdatedAt:         row.UpdatedAt,
		UpdatedBy:         users[row.UpdatedByUserID],
		BilledCustomer:    billedCustomerOf(row),
		SubmittedAt:       row.SubmittedAt,
		SubmittedBy:       userRefOf(users, row.SubmittedByUserID),
		PostedAt:          row.PostedAt,
		PostedBy:          userRefOf(users, row.PostedByUserID),
		VoidedAt:          row.VoidedAt,
		VoidedBy:          userRefOf(users, row.VoidedByUserID),
		VoidDate:          row.VoidDate,
		VoidReason:        textOf(row.VoidReason),
	}
	if invoice.JournalEntry, err = s.journalEntryOf(ctx, row.JournalEntryID); err != nil {
		return SalesInvoice{}, fmt.Errorf("read sales invoice journal entry: %w", err)
	}
	if invoice.ReversalJournalEntry, err = s.journalEntryOf(ctx, row.ReversalJournalEntryID); err != nil {
		return SalesInvoice{}, fmt.Errorf("read sales invoice reversal: %w", err)
	}
	return invoice, nil
}

// journalEntryOf reads the Journal Entry id names, or none while id is nil.
func (s *service) journalEntryOf(ctx context.Context, id *uuid.UUID) (*finance.JournalEntry, error) {
	if id == nil {
		return nil, nil
	}
	entry, err := s.finance.JournalEntry(ctx, *id)
	if err != nil {
		return nil, err
	}
	return &entry, nil
}

// toInvoiceLines resolves what each line names through core and finance, in one call each.
func (s *service) toInvoiceLines(ctx context.Context, rows []store.ListSalesInvoiceLinesRow) ([]SalesInvoiceLine, error) {
	var itemIDs, taxCodeIDs, accountIDs, costCenterIDs []uuid.UUID
	for _, row := range rows {
		itemIDs = append(itemIDs, row.ItemID)
		accountIDs = append(accountIDs, row.RevenueAccountID)
		if row.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *row.TaxCodeID)
		}
		if row.CostCenterID != nil {
			costCenterIDs = append(costCenterIDs, *row.CostCenterID)
		}
	}
	items, err := s.core.ItemRefs(ctx, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve items: %w", err)
	}
	taxCodes, err := s.finance.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	accounts, err := s.finance.PostingAccountRefs(ctx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve revenue accounts: %w", err)
	}
	costCenters, err := s.core.CostCenterRefs(ctx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve cost centers: %w", err)
	}
	lines := make([]SalesInvoiceLine, 0, len(rows))
	for _, row := range rows {
		l := SalesInvoiceLine{
			LineNo:         row.LineNo,
			Item:           items[row.ItemID],
			Description:    row.Description,
			Quantity:       decimal.RequireFromString(row.Quantity),
			Unit:           row.Unit,
			UnitPrice:      decimal.RequireFromString(row.UnitPrice),
			Amount:         decimal.RequireFromString(row.Amount),
			DPPAmount:      decimal.RequireFromString(row.DppAmount),
			PPNAmount:      decimal.RequireFromString(row.PpnAmount),
			RevenueAccount: accounts[row.RevenueAccountID].AccountRef,
		}
		if row.TaxCodeID != nil {
			taxCode := taxCodes[*row.TaxCodeID]
			l.TaxCode = &taxCode
		}
		if row.CostCenterID != nil {
			costCenter := costCenters[*row.CostCenterID]
			l.CostCenter = &costCenter
		}
		lines = append(lines, l)
	}
	return lines, nil
}

// textOf is the text of a nullable column, "" for NULL.
func textOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (s *service) DeleteSalesInvoice(ctx context.Context, id uuid.UUID, version int) error {
	if fields := core.VersionViolations(version); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := lockInvoice(ctx, q, id)
		if err != nil {
			return err
		}
		if !core.IsCurrentVersion(version, locked.Version) || SalesInvoiceStatus(locked.Status) != SalesInvoiceStatusDraft {
			return ErrVersionConflict
		}
		rows, err := q.DeleteSalesInvoice(ctx, store.DeleteSalesInvoiceParams{ID: id, Version: locked.Version})
		if err != nil {
			return fmt.Errorf("delete sales invoice: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("delete sales invoice: %w", err)
	}
	return nil
}

// InvoiceCustomer is a Customer a Sales Invoice may still choose, with the Payment Term its due
// date starts from and the NPWP/NITKU its e-Faktur names (nil when not recorded).
type InvoiceCustomer struct {
	CustomerRef
	NPWP            *string
	NITKU           *string
	PaymentTermDays int32
}

// InvoiceItem is an Item a Sales Invoice line may still choose, with the Tax Code a new line of
// it starts with (nil for none).
type InvoiceItem struct {
	core.ItemRef
	DefaultTaxCodeID *uuid.UUID
}

// SalesInvoiceFormOptions is what a Sales Invoice form may choose: the Base Currency, and the
// active Customers, Items sold through sales, Tax Codes and Cost Centers, each ordered by code.
type SalesInvoiceFormOptions struct {
	Currency    finance.Currency
	Customers   []InvoiceCustomer
	Items       []InvoiceItem
	TaxCodes    []finance.TaxCodeRef
	CostCenters []core.CostCenterRef
}

func (s *service) SalesInvoiceFormOptions(ctx context.Context) (SalesInvoiceFormOptions, error) {
	// A short read-only tx of its own, so the currency is read the one way a saved invoice
	// reads it, without holding a connection while the other options are read.
	var currency finance.Currency
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		currency, err = s.invoiceCurrency(ctx, tx)
		return err
	})
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("invoice currency: %w", err)
	}
	customers, err := s.q.ListActiveCustomerRefs(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("list active customers: %w", err)
	}
	items, err := s.invoiceItems(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, err
	}
	taxCodes, err := s.finance.ActiveTaxCodes(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("list active tax codes: %w", err)
	}
	costCenters, err := s.core.ActiveCostCenters(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("list active cost centers: %w", err)
	}
	options := SalesInvoiceFormOptions{Currency: currency, Items: items, TaxCodes: taxCodes, CostCenters: costCenters}
	for _, row := range customers {
		options.Customers = append(options.Customers, InvoiceCustomer{
			CustomerRef:     CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name},
			NPWP:            row.Npwp,
			NITKU:           row.Nitku,
			PaymentTermDays: row.PaymentTermDays,
		})
	}
	return options, nil
}

// invoiceItems lists the active Items with sales settings: one no sales form has saved has no
// Revenue Account for its lines.
func (s *service) invoiceItems(ctx context.Context) ([]InvoiceItem, error) {
	active, err := s.core.ActiveItems(ctx)
	if err != nil {
		return nil, fmt.Errorf("list active items: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(active))
	for _, item := range active {
		ids = append(ids, item.ID)
	}
	settings, err := s.q.ListItemSalesSettings(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("read item sales settings: %w", err)
	}
	defaultTaxOf := map[uuid.UUID]*uuid.UUID{}
	for _, row := range settings {
		defaultTaxOf[row.ItemID] = row.DefaultTaxCodeID
	}
	items := make([]InvoiceItem, 0, len(active))
	for _, item := range active {
		if taxCodeID, sold := defaultTaxOf[item.ID]; sold {
			items = append(items, InvoiceItem{ItemRef: item, DefaultTaxCodeID: taxCodeID})
		}
	}
	return items, nil
}

// SalesInvoiceFilter keeps the Sales Invoices matching every field set; nil fields keep all.
// Date ranges are inclusive.
type SalesInvoiceFilter struct {
	CustomerID      *uuid.UUID
	Status          *SalesInvoiceStatus
	InvoiceDateFrom *time.Time
	InvoiceDateTo   *time.Time
	DueDateFrom     *time.Time
	DueDateTo       *time.Time
}

// SalesInvoiceSummary is one row of the Sales Invoice list.
type SalesInvoiceSummary struct {
	ID          uuid.UUID
	DraftCode   string
	Number      *string
	Status      SalesInvoiceStatus
	Customer    CustomerRef
	InvoiceDate time.Time
	DueDate     time.Time
	Currency    finance.Currency
	Total       decimal.Decimal
}

// Total counts every match of the filter, not just this page.
type SalesInvoicePage struct {
	Items []SalesInvoiceSummary
	Total int64
}

var salesInvoiceStatuses = []SalesInvoiceStatus{
	SalesInvoiceStatusDraft, SalesInvoiceStatusSubmitted, SalesInvoiceStatusPosted, SalesInvoiceStatusVoided,
}

func (s *service) SalesInvoices(ctx context.Context, filter SalesInvoiceFilter, page core.Page) (SalesInvoicePage, error) {
	var fields []core.FieldError
	if st := filter.Status; st != nil && !slices.Contains(salesInvoiceStatuses, *st) {
		fields = append(fields, core.FieldError{Field: "status", Message: "harus DRAFT, SUBMITTED, POSTED, atau VOIDED"})
	}
	if filter.InvoiceDateFrom != nil && filter.InvoiceDateTo != nil && filter.InvoiceDateTo.Before(*filter.InvoiceDateFrom) {
		fields = append(fields, core.FieldError{Field: "invoice_date_to", Message: "tidak boleh sebelum invoice_date_from"})
	}
	if filter.DueDateFrom != nil && filter.DueDateTo != nil && filter.DueDateTo.Before(*filter.DueDateFrom) {
		fields = append(fields, core.FieldError{Field: "due_date_to", Message: "tidak boleh sebelum due_date_from"})
	}
	if len(fields) > 0 {
		return SalesInvoicePage{}, &core.ValidationError{Fields: fields}
	}
	params := store.CountSalesInvoicesParams{
		CustomerID:      filter.CustomerID,
		InvoiceDateFrom: filter.InvoiceDateFrom,
		InvoiceDateTo:   filter.InvoiceDateTo,
		DueDateFrom:     filter.DueDateFrom,
		DueDateTo:       filter.DueDateTo,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		params.Status = &status
	}
	var (
		rows  []store.ListSalesInvoicesRow
		total int64
	)
	// One snapshot for both queries, so the total always describes the listed items.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		var err error
		rows, err = q.ListSalesInvoices(ctx, store.ListSalesInvoicesParams{
			CustomerID:      params.CustomerID,
			Status:          params.Status,
			InvoiceDateFrom: params.InvoiceDateFrom,
			InvoiceDateTo:   params.InvoiceDateTo,
			DueDateFrom:     params.DueDateFrom,
			DueDateTo:       params.DueDateTo,
			PageOffset:      page.Offset(),
			PageSize:        int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list sales invoices: %w", err)
		}
		if total, err = q.CountSalesInvoices(ctx, params); err != nil {
			return fmt.Errorf("count sales invoices: %w", err)
		}
		return nil
	})
	if err != nil {
		return SalesInvoicePage{}, fmt.Errorf("read sales invoice page: %w", err)
	}
	items := make([]SalesInvoiceSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return SalesInvoicePage{}, err
		}
		items = append(items, SalesInvoiceSummary{
			ID:          row.ID,
			DraftCode:   row.DraftCode,
			Number:      row.Number,
			Status:      SalesInvoiceStatus(row.Status),
			Customer:    CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			InvoiceDate: row.InvoiceDate,
			DueDate:     row.DueDate,
			Currency:    currency,
			Total:       decimal.RequireFromString(row.Total),
		})
	}
	return SalesInvoicePage{Items: items, Total: total}, nil
}

func (s *service) AllCustomers(ctx context.Context) ([]CustomerRef, error) {
	rows, err := s.q.ListAllCustomerRefs(ctx)
	if err != nil {
		return nil, fmt.Errorf("list customers: %w", err)
	}
	refs := make([]CustomerRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, CustomerRef(row))
	}
	return refs, nil
}

// billedCustomerOf is the Customer frozen on the invoice, or nil for a DRAFT.
func billedCustomerOf(row store.GetSalesInvoiceRow) *BilledCustomer {
	if row.BilledName == nil {
		return nil
	}
	return &BilledCustomer{Name: *row.BilledName, NPWP: row.BilledNpwp, NITKU: row.BilledNitku, BillingAddress: textOf(row.BilledAddress)}
}

// userRefOf is the User id names among users, or nil when id is.
func userRefOf(users map[uuid.UUID]core.UserRef, id *uuid.UUID) *core.UserRef {
	if id == nil {
		return nil
	}
	user := users[*id]
	return &user
}
