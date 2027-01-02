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

var ErrSalesInvoiceNotFound = core.NotFound("faktur penjualan tidak ditemukan")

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
	// Subject (Hal) and ServicePeriod are words of a Faktur Penjualan's bill; a Uang Muka Pelanggan
	// takes neither.
	Subject       string
	ServicePeriod ServicePeriod
	Lines         []SalesInvoiceLineInput
	// Deposits are the Uang Muka Pelanggan a Faktur Penjualan deducts; a Uang Muka Pelanggan takes none.
	Deposits []CustomerDepositInput
	// PPNCollectedByCustomer says the Customer pays the invoice's PPN itself; kept as false on one
	// without PPN.
	PPNCollectedByCustomer bool
}

// ServicePeriod is the months a bill's service was given in. Read back, each is its first day and To
// is From for one month. Given to a write, each may be any day of its month, the zero time is a month
// not given, and a To left out is the From.
type ServicePeriod struct {
	From, To time.Time
}

type SalesInvoiceLineInput struct {
	// ItemID is uuid.Nil while the line has no Item yet. Quantity and UnitPrice are invalid while
	// not filled in.
	ItemID      uuid.UUID
	Description string
	Quantity    decimal.NullDecimal
	UnitPrice   decimal.NullDecimal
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
	Number *string
	// Status is DRAFT → SUBMITTED → POSTED → VOIDED; only a DRAFT may be changed or deleted.
	Status finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState     finance.ApprovalState
	Customer          CustomerRef
	InvoiceDate       time.Time
	DueDate           time.Time
	CustomerReference string
	Notes             string
	Subject           string
	// ServicePeriod is nil on a document without one.
	ServicePeriod *ServicePeriod
	Currency      finance.Currency
	ExchangeRate  decimal.Decimal
	Lines         []SalesInvoiceLine
	// Provisional says a DRAFT is not complete yet, so its totals are those of its complete lines.
	Provisional bool
	// Subtotal is Σ Amount, TotalDPP Σ DPPAmount, TotalPPN Σ PPNAmount, and Total
	// Subtotal + TotalPPN.
	Subtotal decimal.Decimal
	TotalDPP decimal.Decimal
	TotalPPN decimal.Decimal
	Total    decimal.Decimal
	// Deposits are what a Faktur Penjualan deducts of Uang Muka Pelanggan, TotalDeposit their value,
	// TotalDepositPPN their PPN, and NetTotal (Tagihan bersih) is Total less both and less
	// PPNCollected: what the Customer owes.
	Deposits        []SalesInvoiceDeposit
	TotalDeposit    decimal.Decimal
	TotalDepositPPN decimal.Decimal
	NetTotal        decimal.Decimal
	// VATCollector is whom the Customer collects PPN for: as frozen on submit, and as it is now on a
	// DRAFT. PPNCollected is the PPN it pays to the state itself, zero unless PPNCollectedByCustomer.
	VATCollector           VATCollector
	PPNCollectedByCustomer bool
	PPNCollected           decimal.Decimal
	// Balance is what is left of a POSTED Uang Muka Pelanggan; nil for anything else.
	Balance *DepositBalance
	// EstimatedPPh23 is the PPh 23 the Customer may withhold when paying: Σ of each line's
	// Amount × its Tax Code's PPh 23 rate, rounded per line. Information only, it is not in Total
	// and not journalled. Nil unless the Customer withholds PPh 23.
	EstimatedPPh23 *decimal.Decimal
	// BilledCustomer and PaymentTerm are nil while the invoice is a DRAFT.
	BilledCustomer *BilledCustomer
	PaymentTerm    *InvoiceTerm
	TaxInvoice     *finance.TaxInvoice
	// Settlement is what is left of the invoice and who settled the rest; nil until it is POSTED.
	Settlement *Settlement
	// TotalAfterCreditNotes is NetTotal less the NetTotal of every POSTED Credit Note over the invoice, never
	// below zero, what a Kuitansi (GLOSSARY: Official Receipt) printed from it states; nil until it is POSTED.
	TotalAfterCreditNotes *decimal.Decimal
	Version               int32
	Trail                 finance.DocumentTrail
}

// InvoiceTerm is the Payment Term as the invoice froze it when it was submitted: the due date is
// the invoice date plus NetDays.
type InvoiceTerm struct {
	NetDays int32
	// Discount is nil when the invoice has none, as every invoice submitted before terms were
	// masters.
	Discount *InvoiceDiscount
}

// InvoiceDiscount is the discount for paying an invoice early, printed on it: Percent off when
// paid by Deadline, the invoice date plus Days.
type InvoiceDiscount struct {
	Percent  decimal.Decimal
	Days     int32
	Deadline time.Time
}

type SalesInvoiceLine struct {
	LineNo int32
	// Item is the zero value on a line without one, which only a DRAFT and a Uang Muka Pelanggan have.
	Item        core.ItemRef
	Description string
	Quantity    decimal.NullDecimal
	// Unit and RevenueAccount are copied from the Item on every save of a draft.
	Unit      string
	UnitPrice decimal.NullDecimal
	// Amount is Quantity × UnitPrice rounded half-up to the currency's minor unit. It and the two
	// amounts of its Tax Code are invalid on an incomplete line.
	Amount         decimal.NullDecimal
	TaxCode        *finance.TaxCodeRef
	DPPAmount      decimal.NullDecimal
	PPNAmount      decimal.NullDecimal
	Incomplete     bool
	RevenueAccount finance.AccountRef
	CostCenter     *core.CostCenterRef
	// Cancelled is the Nilai dibatalkan of the line by POSTED Credit Notes; zero on an invoice that is not POSTED.
	Cancelled decimal.Decimal
}

func (s invoiceDocuments) Create(ctx context.Context, by uuid.UUID, draft SalesInvoiceDraft) (SalesInvoice, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		priced, err := s.priceDraft(ctx, q, &draft, currency.Currency)
		if err != nil {
			return err
		}
		n, err := s.doc.nextDraftNumber(ctx, q)
		if err != nil {
			return err
		}
		params := store.InsertSalesInvoiceParams{
			Kind:              s.doc.kind(),
			DraftCode:         finance.DraftCode(n),
			CustomerID:        draft.CustomerID,
			InvoiceDate:       draft.InvoiceDate,
			DueDate:           draft.DueDate,
			CustomerReference: core.OptionalText(draft.CustomerReference),
			Notes:             core.OptionalText(draft.Notes),
			Subject:           core.OptionalText(draft.Subject),
			ServicePeriodFrom: optionalTime(draft.ServicePeriod.From),
			ServicePeriodTo:   optionalTime(draft.ServicePeriod.To),
			CurrencyCode:      currency.Code,
			ExchangeRate:      currency.ExchangeRate,
			Subtotal:          priced.totals.Subtotal,
			TotalDpp:          priced.totals.TotalDPP,
			TotalPpn:          priced.totals.TotalPPN,
			Total:             priced.totals.Total,

			PpnCollectedByCustomer: collects(draft, priced),
			Now:                    s.now(),
			By:                     by,
		}
		id, err = q.InsertSalesInvoice(ctx, params)
		if err != nil {
			return fmt.Errorf("insert sales invoice: %w", err)
		}
		if err := insertInvoiceLines(ctx, q, id, priced.lines); err != nil {
			return err
		}
		return s.saveDeposits(ctx, q, id, priced)
	})
	if err != nil {
		return SalesInvoice{}, fmt.Errorf("create %s: %w", s.doc.noun, err)
	}
	return s.Get(ctx, id)
}

func (s invoiceDocuments) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft SalesInvoiceDraft, version int) (SalesInvoice, error) {
	// The draft is priced once the invoice is locked at its current version, so a stale edit is a
	// version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, s.doc.ref(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		priced, err := s.priceDraft(ctx, q, &draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		params := store.UpdateSalesInvoiceParams{
			ID:                id,
			Kind:              s.doc.kind(),
			Version:           w.Version,
			CustomerID:        draft.CustomerID,
			InvoiceDate:       draft.InvoiceDate,
			DueDate:           draft.DueDate,
			CustomerReference: core.OptionalText(draft.CustomerReference),
			Notes:             core.OptionalText(draft.Notes),
			Subject:           core.OptionalText(draft.Subject),
			ServicePeriodFrom: optionalTime(draft.ServicePeriod.From),
			ServicePeriodTo:   optionalTime(draft.ServicePeriod.To),
			Subtotal:          priced.totals.Subtotal,
			TotalDpp:          priced.totals.TotalDPP,
			TotalPpn:          priced.totals.TotalPPN,
			Total:             priced.totals.Total,

			PpnCollectedByCustomer: collects(draft, priced),
			Now:                    w.At,
			By:                     w.By,
		}
		rows, err := q.UpdateSalesInvoice(ctx, params)
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteSalesInvoiceLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete sales invoice lines: %w", err)
		}
		if err := insertInvoiceLines(ctx, q, id, priced.lines); err != nil {
			return 0, err
		}
		return rows, s.saveDeposits(ctx, q, id, priced)
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.Get(ctx, id)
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

// collects says whether the document is stored as one whose PPN the Customer collects: only one with PPN
// is, and an incomplete one keeps the choice until its PPN is known. Whether its Customer is a VAT
// Collector waits for submit.
func collects(draft SalesInvoiceDraft, priced pricedDraft) bool {
	return draft.PPNCollectedByCustomer && (priced.totals.TotalPPN.IsPositive() || priced.incomplete)
}

// pricedDraft is a draft as it is stored: its lines and deductions, and the totals its header carries.
type pricedDraft struct {
	lines    []store.InsertSalesInvoiceLineParams
	totals   finance.DocumentTotals
	deposits pricedDeposits
	// incomplete says the draft has no line, or one that lacks something.
	incomplete bool
}

func (s invoiceDocuments) saveDeposits(ctx context.Context, q *store.Queries, id uuid.UUID, priced pricedDraft) error {
	if s.doc.deposit {
		return nil
	}
	return writeDeposits(ctx, q, id, priced.deposits)
}

// priceDraft trims draft, rejects what no draft may hold with every problem at once, and works
// out each line as it is stored: its unit and Revenue Account copied from the Item, and its
// amount, DPP and PPN priced by finance in currency. Whether the Customer, Items, Tax Codes and
// Cost Centers are still active waits for submit.
func (s invoiceDocuments) priceDraft(ctx context.Context, q *store.Queries, draft *SalesInvoiceDraft, currency finance.Currency) (pricedDraft, error) {
	var fields []core.FieldError
	draft.CustomerReference, draft.Notes = strings.TrimSpace(draft.CustomerReference), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "customer_reference", draft.CustomerReference, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	draft.Subject = strings.TrimSpace(draft.Subject)
	fields = core.AppendTooLong(fields, "subject", draft.Subject, core.MaxShortText)
	period, problems := servicePeriodOf(draft.ServicePeriod)
	draft.ServicePeriod, fields = period, append(fields, problems...)
	if !s.doc.deposit && len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
	}
	header, err := headerViolations(ctx, q, s.doc, *draft)
	fields = append(fields, header...)
	if err != nil {
		return pricedDraft{}, err
	}
	refs, err := s.lineRefs(ctx, q, draft.Lines)
	if err != nil {
		return pricedDraft{}, err
	}
	pricing := make([]finance.DraftPricingLine, 0, len(draft.Lines))
	for i := range draft.Lines {
		l := &draft.Lines[i]
		l.Description = strings.TrimSpace(l.Description)
		values := lineValues{description: l.Description, quantity: l.Quantity, unitPrice: l.UnitPrice}
		if l.ItemID != uuid.Nil {
			values.itemID = &l.ItemID
		}
		line := finance.DraftPricingLine{Quantity: l.Quantity, UnitPrice: l.UnitPrice, Incomplete: len(s.doc.missing(values)) > 0}
		if l.TaxCodeID != nil {
			if taxCode, found := refs.taxCodes[*l.TaxCodeID]; found {
				line.Tax = &taxCode.TaxRule
			}
		}
		pricing = append(pricing, line)
	}
	priced := finance.PriceDraftLines(pricing, currency)
	out := pricedDraft{lines: make([]store.InsertSalesInvoiceLineParams, 0, len(draft.Lines)), totals: priced.Totals}
	for i, l := range draft.Lines {
		if isBlank(l) {
			continue
		}
		at := func(field string) string { return s.doc.lineField(i, field) }
		item, isItem := refs.items[l.ItemID]
		revenueAccountID, sold := refs.revenueOf[l.ItemID]
		switch {
		case s.doc.deposit || l.ItemID == uuid.Nil:
		case !isItem:
			fields = append(fields, core.FieldError{Field: at("item_id"), Message: "harus Barang/Jasa yang terdaftar"})
		case !sold:
			fields = append(fields, core.FieldError{Field: at("item_id"), Message: "belum punya Akun Pendapatan"})
		}
		fields = core.AppendTooLong(fields, at("description"), l.Description, core.MaxLongText)
		fields = append(fields, s.doc.pricingViolations(i, priced.LineViolations(i))...)
		if l.TaxCodeID != nil && pricing[i].Tax == nil {
			fields = append(fields, core.FieldError{Field: at("tax_code_id"), Message: "harus Kode Pajak yang terdaftar"})
		}
		if l.CostCenterID != nil {
			if _, found := refs.costCenters[*l.CostCenterID]; !found {
				fields = append(fields, core.FieldError{Field: at("cost_center_id"), Message: "harus Pusat Biaya yang terdaftar"})
			}
		}
		params := store.InsertSalesInvoiceLineParams{
			LineNo:       int32(len(out.lines) + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			Description:  core.OptionalText(l.Description),
			Quantity:     l.Quantity,
			Unit:         item.Unit,
			UnitPrice:    l.UnitPrice,
			TaxCodeID:    l.TaxCodeID,
			CostCenterID: l.CostCenterID,
		}
		if pricing[i].Incomplete {
			out.incomplete = true
		} else {
			params.Amount = decimal.NewNullDecimal(priced.Lines[i].Amount)
			params.DppAmount = decimal.NewNullDecimal(priced.Lines[i].DPP)
			params.PpnAmount = decimal.NewNullDecimal(priced.Lines[i].PPN)
		}
		if !s.doc.deposit && l.ItemID != uuid.Nil {
			params.ItemID, params.RevenueAccountID = &l.ItemID, &revenueAccountID
		}
		out.lines = append(out.lines, params)
	}
	out.incomplete = out.incomplete || len(out.lines) == 0
	if !s.doc.deposit {
		deposits, violations, err := s.priceDeposits(ctx, q, draft.CustomerID, draft.Deposits, currency)
		if err != nil {
			return pricedDraft{}, err
		}
		out.deposits, fields = deposits, append(fields, violations...)
	}
	if len(fields) > 0 {
		return pricedDraft{}, &core.ValidationError{Fields: fields}
	}
	return out, nil
}

// servicePeriodOf is in with each month as its first day and a To left out taken from From, or why it is
// no period.
func servicePeriodOf(in ServicePeriod) (ServicePeriod, []core.FieldError) {
	firstOfMonth := func(t time.Time) time.Time {
		if t.IsZero() {
			return t
		}
		return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
	}
	out := ServicePeriod{From: firstOfMonth(in.From), To: firstOfMonth(in.To)}
	switch {
	case out.From.IsZero() && !out.To.IsZero():
		return out, []core.FieldError{{Field: "service_period_from", Message: "wajib diisi bila bulan akhir diisi"}}
	case out.To.IsZero():
		out.To = out.From
	case out.To.Before(out.From):
		return out, []core.FieldError{{Field: "service_period_to", Message: "tidak boleh sebelum bulan awal"}}
	}
	return out, nil
}

// optionalTime is t, or nil for the zero time.
func optionalTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

func headerViolations(ctx context.Context, q *store.Queries, doc arDocument, draft SalesInvoiceDraft) ([]core.FieldError, error) {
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
		fields = append(fields, core.FieldError{Field: "due_date", Message: "tidak boleh lebih awal dari tanggal " + doc.noun})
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
		if l.ItemID != uuid.Nil {
			itemIDs = append(itemIDs, l.ItemID)
		}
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

func (s invoiceDocuments) Get(ctx context.Context, id uuid.UUID) (SalesInvoice, error) {
	var (
		row      store.GetSalesInvoiceRow
		rows     []store.ListSalesInvoiceLinesRow
		reduced  map[uuid.UUID][]finance.Reduction
		pending  map[uuid.UUID][]PendingPayment
		cuts     []store.ListSalesInvoiceCreditNotesRow
		toCancel []store.ListInvoiceLinesToCancelRow
		deposits []store.ListSalesInvoiceDepositsRow
		balance  *DepositBalance
		required bool
	)
	trail, err := finance.ReadWithTrail(ctx, s.pool, s.finance, s.doc.noun, func(tx pgx.Tx) (finance.DocumentTrailRecord, error) {
		var err error
		q := s.q.WithTx(tx)
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, s.doc.source); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetSalesInvoice(ctx, store.GetSalesInvoiceParams{ID: id, Kind: s.doc.kind()})
		if errors.Is(err, pgx.ErrNoRows) {
			return finance.DocumentTrailRecord{}, s.doc.notFound
		}
		if err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read sales invoice: %w", err)
		}
		if rows, err = q.ListSalesInvoiceLines(ctx, id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read sales invoice lines: %w", err)
		}
		if deposits, err = q.ListSalesInvoiceDeposits(ctx, id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read sales invoice deposits: %w", err)
		}
		if s.doc.deposit && row.Status == string(finance.DocumentPosted) {
			left, err := depositBalanceOf(ctx, q, id, row.Subtotal)
			if err != nil {
				return finance.DocumentTrailRecord{}, err
			}
			balance = &left
		}
		if row.Status == string(finance.DocumentPosted) {
			if reduced, err = invoiceReductions(ctx, q, uuid.Nil, id); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
			if pending, err = pendingPayments(ctx, q, uuid.Nil, id); err != nil {
				return finance.DocumentTrailRecord{}, err
			}
			if cuts, err = q.ListSalesInvoiceCreditNotes(ctx, id); err != nil {
				return finance.DocumentTrailRecord{}, fmt.Errorf("read sales invoice credit notes: %w", err)
			}
			if toCancel, err = q.ListInvoiceLinesToCancel(ctx, store.ListInvoiceLinesToCancelParams{SalesInvoiceID: id, ExcludedCreditNoteID: uuid.Nil}); err != nil {
				return finance.DocumentTrailRecord{}, fmt.Errorf("read what credit notes cancelled of the sales invoice lines: %w", err)
			}
		}
		return invoiceTrailRecord(row), nil
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	lines, err := s.toInvoiceLines(ctx, rows)
	if err != nil {
		return SalesInvoice{}, err
	}
	cancelled := make(map[int32]decimal.Decimal, len(toCancel))
	for _, l := range toCancel {
		cancelled[l.LineNo] = l.Cancelled
	}
	for i := range lines {
		lines[i].Cancelled = cancelled[lines[i].LineNo]
	}
	taxInvoice, err := finance.TaxInvoiceOf(ctx, s.core, row.TaxInvoiceNumber, row.TaxInvoiceDate, row.TaxInvoiceFirstDate, row.TaxInvoiceRecordedAt, row.TaxInvoiceRecordedByUserID)
	if err != nil {
		return SalesInvoice{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return SalesInvoice{}, err
	}
	settlement := invoiceSettlement(row, reduced[id], cuts)
	if settlement != nil {
		settlement.PendingPayments = pending[id]
	}
	estimated := invoiceEstimatedPPh23(row.CustomerWithholdsPph23, lines, currency)
	if estimated != nil {
		estimated = new(afterDeposit(*estimated, row.TotalDepositPph23))
	}
	collector := VATCollector(row.CurrentVatCollector)
	if row.Status != string(finance.DocumentDraft) {
		// Submitted before there were VAT Collectors, it was billed to none.
		collector = VATCollectorNone
		if row.BilledVatCollector != nil {
			collector = VATCollector(*row.BilledVatCollector)
		}
	}
	return SalesInvoice{
		Provisional:       isProvisional(finance.DocumentStatus(row.Status), lines),
		ID:                row.ID,
		ApprovalState:     finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		DraftCode:         row.DraftCode,
		Number:            row.Number,
		Status:            finance.DocumentStatus(row.Status),
		Customer:          CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		InvoiceDate:       row.InvoiceDate,
		DueDate:           row.DueDate,
		CustomerReference: db.TextOf(row.CustomerReference),
		Notes:             db.TextOf(row.Notes),
		Subject:           db.TextOf(row.Subject),
		ServicePeriod:     servicePeriodRead(row.ServicePeriodFrom, row.ServicePeriodTo),
		Currency:          currency,
		ExchangeRate:      row.ExchangeRate,
		Lines:             lines,
		Subtotal:          row.Subtotal,
		TotalDPP:          row.TotalDpp,
		TotalPPN:          row.TotalPpn,
		Total:             row.Total,
		Deposits:          toSalesInvoiceDeposits(deposits),
		TotalDeposit:      row.TotalDeposit,
		TotalDepositPPN:   row.TotalDepositPpn,
		NetTotal:          row.NetTotal,
		VATCollector:      collector,

		PPNCollectedByCustomer: row.PpnCollectedByCustomer,
		// Read back from Tagihan bersih, the one place that works it out.
		PPNCollected:          row.Total.Sub(row.TotalDeposit).Sub(row.TotalDepositPpn).Sub(row.NetTotal),
		Balance:               balance,
		EstimatedPPh23:        estimated,
		Version:               row.Version,
		BilledCustomer:        billedCustomerOf(row),
		PaymentTerm:           invoiceTermOf(row),
		TaxInvoice:            taxInvoice,
		Settlement:            settlement,
		TotalAfterCreditNotes: totalAfterCreditNotes(row.NetTotal, settlement),
		Trail:                 trail,
	}, nil
}

// invoiceSettlement is what is left of a POSTED invoice given what reduces it, listing cuts as its Credit
// Notes, or nil for any other.
func invoiceSettlement(row store.GetSalesInvoiceRow, reductions []finance.Reduction, cuts []store.ListSalesInvoiceCreditNotesRow) *Settlement {
	if row.Status != string(finance.DocumentPosted) {
		return nil
	}
	settlement := settlementOf(row.NetTotal, reductions)
	settlement.CreditNotes = creditNotesOf(cuts)
	return &settlement
}

// totalAfterCreditNotes is total less the NetTotal of each Credit Note of settlement, never below zero, or nil
// without one.
func totalAfterCreditNotes(total decimal.Decimal, settlement *Settlement) *decimal.Decimal {
	if settlement == nil {
		return nil
	}
	for _, note := range settlement.CreditNotes {
		total = total.Sub(note.NetTotal)
	}
	return new(decimal.Max(total, decimal.Zero))
}

func toSalesInvoiceDeposits(rows []store.ListSalesInvoiceDepositsRow) []SalesInvoiceDeposit {
	deposits := make([]SalesInvoiceDeposit, 0, len(rows))
	for _, r := range rows {
		deposits = append(deposits, SalesInvoiceDeposit{
			LineNo: r.LineNo, CustomerDepositID: r.CustomerDepositID, Number: r.Number,
			Amount: r.Amount, PPNAmount: r.PpnAmount, PPh23Amount: r.Pph23Amount,
			PPNCollectedByCustomer: r.PpnCollectedByCustomer,
		})
	}
	return deposits
}

// invoiceEstimatedPPh23 is what lines, as stored, estimate a Customer may withhold, or nil when the
// Customer does not withhold PPh 23. A Tax Code's rates never change, so the estimate is worked
// out as the draft was priced, from the stored amounts, less what POSTED Credit Notes cancelled.
func invoiceEstimatedPPh23(withholds bool, lines []SalesInvoiceLine, currency finance.Currency) *decimal.Decimal {
	if !withholds {
		return nil
	}
	estimated := make([]pph23Line, 0, len(lines))
	for _, l := range lines {
		if l.Incomplete {
			continue
		}
		line := pph23Line{Amount: l.Amount.Decimal, Cancelled: l.Cancelled}
		if l.TaxCode != nil {
			line.Rule = &l.TaxCode.TaxRule
		}
		estimated = append(estimated, line)
	}
	estimate := estimatedPPh23Of(estimated, currency)
	return &estimate
}

// toInvoiceLines resolves what each line names through core and finance, in one call each.
func (s *service) toInvoiceLines(ctx context.Context, rows []store.ListSalesInvoiceLinesRow) ([]SalesInvoiceLine, error) {
	var ids lineRefIDs
	for _, row := range rows {
		// A Uang Muka Pelanggan's line names no Item or Revenue Account: both stay the zero value.
		ids.add(valueOfID(row.ItemID), valueOfID(row.RevenueAccountID), row.TaxCodeID, row.CostCenterID)
	}
	refs, err := s.resolveLineRefs(ctx, ids)
	if err != nil {
		return nil, err
	}
	lines := make([]SalesInvoiceLine, 0, len(rows))
	for _, row := range rows {
		l := SalesInvoiceLine{
			LineNo:         row.LineNo,
			Item:           refs.items[valueOfID(row.ItemID)],
			Description:    db.TextOf(row.Description),
			Quantity:       row.Quantity,
			Unit:           row.Unit,
			UnitPrice:      row.UnitPrice,
			Amount:         row.Amount,
			DPPAmount:      row.DppAmount,
			PPNAmount:      row.PpnAmount,
			Incomplete:     !row.Amount.Valid,
			RevenueAccount: refs.accounts[valueOfID(row.RevenueAccountID)].AccountRef,
		}
		l.TaxCode, l.CostCenter = refs.taxCode(row.TaxCodeID), refs.costCenter(row.CostCenterID)
		lines = append(lines, l)
	}
	return lines, nil
}

// InvoiceCustomer is a Customer a Sales Invoice may still choose, with the Payment Term its due
// date starts from, the address it bills, and the NPWP/NITKU its e-Faktur names (nil when not
// recorded).
type InvoiceCustomer struct {
	CustomerRef
	NPWP           *string
	NITKU          *string
	BillingAddress string
	PaymentTerm    finance.PaymentTermRef
	// WithholdsPPh23 is whether a form shows the estimated PPh 23 of this Customer's invoice.
	WithholdsPPh23 bool
	// VATCollector is what a form fills PPN dipungut Pelanggan from.
	VATCollector VATCollector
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

func (s invoiceDocuments) FormOptions(ctx context.Context) (SalesInvoiceFormOptions, error) {
	// A short read-only tx of its own, so the currency is read the one way a saved invoice
	// reads it, without holding a connection while the other options are read.
	var currency finance.Currency
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		currency = documentCurrency.Currency
		return err
	})
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("invoice currency: %w", err)
	}
	customers, err := s.q.ListActiveCustomerRefs(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("list active customers: %w", err)
	}
	var (
		items       []InvoiceItem
		costCenters []core.CostCenterRef
	)
	// A Uang Muka Pelanggan's one value names neither an Item nor a Cost Center.
	if !s.doc.deposit {
		if items, err = s.invoiceItems(ctx); err != nil {
			return SalesInvoiceFormOptions{}, err
		}
		if costCenters, err = s.core.ActiveCostCenters(ctx); err != nil {
			return SalesInvoiceFormOptions{}, fmt.Errorf("list active cost centers: %w", err)
		}
	}
	taxCodes, err := s.finance.ActiveTaxCodes(ctx)
	if err != nil {
		return SalesInvoiceFormOptions{}, fmt.Errorf("list active tax codes: %w", err)
	}
	termIDs := make([]uuid.UUID, 0, len(customers))
	for _, row := range customers {
		termIDs = append(termIDs, row.PaymentTermID)
	}
	terms, err := finance.HeldPaymentTerms(ctx, s.finance, termIDs)
	if err != nil {
		return SalesInvoiceFormOptions{}, err
	}
	options := SalesInvoiceFormOptions{Currency: currency, Items: items, TaxCodes: taxCodes, CostCenters: costCenters}
	for _, row := range customers {
		options.Customers = append(options.Customers, InvoiceCustomer{
			CustomerRef:    CustomerRef{ID: row.ID, Code: row.Code, Name: row.Name},
			NPWP:           row.Npwp,
			NITKU:          row.Nitku,
			BillingAddress: row.BillingAddress,
			PaymentTerm:    terms[row.PaymentTermID],
			WithholdsPPh23: row.WithholdsPph23,
			VATCollector:   VATCollector(row.VatCollector),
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
	Own             finance.OwnFilter
	CustomerID      *uuid.UUID
	Status          *finance.DocumentStatus
	InvoiceDateFrom *time.Time
	InvoiceDateTo   *time.Time
	DueDateFrom     *time.Time
	DueDateTo       *time.Time
	// TaxInvoiceRecorded keeps the invoices whose Faktur Pajak is recorded (true) or still due
	// (false: POSTED and bearing PPN, without one).
	TaxInvoiceRecorded *bool
	// SettlementStatus keeps the POSTED invoices settled that far.
	SettlementStatus *finance.SettlementStatus
	// Search keeps those whose number, draft code, Customer, No. PO or Faktur Pajak number holds it,
	// or whose Total it writes. While searching, the date ranges are not applied.
	Search string
	// Queue keeps the documents of one queue.
	Queue *finance.DocumentQueue
	// Sort is one of invoiceSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

var invoiceSortKeys = []string{"code", "customer", "date", "due_date", "total", "outstanding"}

// SalesInvoiceSummary is one row of the Sales Invoice list.
type SalesInvoiceSummary struct {
	// Provisional says a DRAFT is not complete yet, so its Total is that of its complete lines.
	Provisional bool
	// Returned marks a Draf sent back and not submitted since.
	Returned  bool
	ID        uuid.UUID
	DraftCode string
	Number    *string
	Status    finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState    finance.ApprovalState
	Customer         CustomerRef
	InvoiceDate      time.Time
	DueDate          time.Time
	Currency         finance.Currency
	Total            decimal.Decimal
	TaxInvoiceNumber *string
	// AwaitingTaxInvoice marks the rows the filter TaxInvoiceRecorded = false keeps.
	AwaitingTaxInvoice bool
	// Settlement is nil unless the invoice is POSTED.
	Settlement *finance.SettlementStanding
	// DaysOverdue is nil unless the invoice has a Sisa past its due date.
	DaysOverdue *int
}

// Total counts every match of the filter, not just this page.
type SalesInvoicePage struct {
	Items   []SalesInvoiceSummary
	Total   int64
	Summary finance.ListSummary
}

func (s invoiceDocuments) List(ctx context.Context, filter SalesInvoiceFilter, page core.Page) (SalesInvoicePage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.InvoiceDateFrom, filter.InvoiceDateTo, filter.DueDateFrom, filter.DueDateTo = nil, nil, nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "invoice_date_from", ToField: "invoice_date_to", From: filter.InvoiceDateFrom, To: filter.InvoiceDateTo},
		finance.DateRangeFilter{FromField: "due_date_from", ToField: "due_date_to", From: filter.DueDateFrom, To: filter.DueDateTo},
	); err != nil {
		return SalesInvoicePage{}, err
	}
	if err := finance.CheckSettlementFilter(filter.SettlementStatus); err != nil {
		return SalesInvoicePage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.DocumentQueues, filter.Sort, invoiceSortKeys...); err != nil {
		return SalesInvoicePage{}, err
	}
	today := core.Today(s.now())
	params := store.SummarizeSalesInvoicesParams{
		Kind:               s.doc.kind(),
		CustomerID:         filter.CustomerID,
		InvoiceDateFrom:    filter.InvoiceDateFrom,
		InvoiceDateTo:      filter.InvoiceDateTo,
		DueDateFrom:        filter.DueDateFrom,
		DueDateTo:          filter.DueDateTo,
		TaxInvoiceRecorded: filter.TaxInvoiceRecorded,
		SearchPattern:      pattern,
		SearchAmount:       amount,
		CreatedBy:          filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
		Today: today,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		params.Status = &status
	}
	if filter.SettlementStatus != nil {
		settlementStatus := string(*filter.SettlementStatus)
		params.SettlementStatus = &settlementStatus
	}
	if filter.Queue != nil {
		params.Queue = string(*filter.Queue)
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := db.ReadPage(ctx, s.pool,
		func(tx pgx.Tx) ([]store.ListSalesInvoicesRow, error) {
			var err error
			if params.ApprovalRequired, params.ForbidOwnPosting, err = s.finance.QueueRulesIn(ctx, tx, s.doc.source); err != nil {
				return nil, err
			}
			rows, err := s.q.WithTx(tx).ListSalesInvoices(ctx, store.ListSalesInvoicesParams{
				ApprovalRequired:   params.ApprovalRequired,
				Kind:               params.Kind,
				CustomerID:         params.CustomerID,
				Status:             params.Status,
				InvoiceDateFrom:    params.InvoiceDateFrom,
				InvoiceDateTo:      params.InvoiceDateTo,
				DueDateFrom:        params.DueDateFrom,
				DueDateTo:          params.DueDateTo,
				TaxInvoiceRecorded: params.TaxInvoiceRecorded,
				SettlementStatus:   params.SettlementStatus,
				SearchPattern:      params.SearchPattern,
				SearchAmount:       params.SearchAmount,
				CreatedBy:          params.CreatedBy, OnlyReturned: params.OnlyReturned, Viewer: params.Viewer, ForbidOwnPosting: params.ForbidOwnPosting,
				Queue:      params.Queue,
				Today:      params.Today,
				Sort:       filter.Sort,
				PageOffset: page.Offset(),
				PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
			})
			if err != nil {
				return nil, fmt.Errorf("list %s: %w", s.doc.noun, err)
			}
			return rows, nil
		},
		func(tx pgx.Tx) (store.SummarizeSalesInvoicesRow, error) {
			summary, err := s.q.WithTx(tx).SummarizeSalesInvoices(ctx, params)
			if err != nil {
				return summary, fmt.Errorf("summarize %s: %w", s.doc.noun, err)
			}
			return summary, nil
		},
	)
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
			Returned:           row.Returned,
			Provisional:        row.Provisional,
			DaysOverdue:        finance.DaysOverdue(finance.DocumentStatus(row.Status), row.Outstanding, row.DueDate, today),
			ID:                 row.ID,
			DraftCode:          row.DraftCode,
			Number:             row.Number,
			Status:             finance.DocumentStatus(row.Status),
			ApprovalState:      finance.ApprovalStateOf(params.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Customer:           CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			InvoiceDate:        row.InvoiceDate,
			DueDate:            row.DueDate,
			Currency:           currency,
			Total:              row.Total,
			TaxInvoiceNumber:   row.TaxInvoiceNumber,
			AwaitingTaxInvoice: row.AwaitingTaxInvoice,
			Settlement:         finance.StandingOf(finance.DocumentStatus(row.Status), row.Outstanding, row.Settled),
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: params.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Open: summary.OpenCount, Overdue: summary.OverdueCount,
		Submitted: summary.SubmittedCount, NoTaxInvoice: summary.NoTaxInvoiceCount,
		Posted: summary.PostedCount, Total: summary.PostedTotal, Outstanding: summary.PostedOutstanding,
	}
	return SalesInvoicePage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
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

// servicePeriodRead is the period stored, or nil without one; the table holds both months or neither.
func servicePeriodRead(from, to *time.Time) *ServicePeriod {
	if from == nil || to == nil {
		return nil
	}
	return &ServicePeriod{From: *from, To: *to}
}

// invoiceTermOf is the Payment Term frozen on the invoice, or nil for a DRAFT.
func invoiceTermOf(row store.GetSalesInvoiceRow) *InvoiceTerm {
	if !row.TermNetDays.Valid {
		return nil
	}
	term := &InvoiceTerm{NetDays: row.TermNetDays.Int32}
	if row.TermDiscountPercent.Valid && row.TermDiscountDays.Valid {
		days := row.TermDiscountDays.Int32
		term.Discount = &InvoiceDiscount{
			Percent: row.TermDiscountPercent.Decimal, Days: days, Deadline: row.InvoiceDate.AddDate(0, 0, int(days)),
		}
	}
	return term
}

// billedCustomerOf is the Customer frozen on the invoice, or nil for a DRAFT.
func billedCustomerOf(row store.GetSalesInvoiceRow) *BilledCustomer {
	if row.BilledName == nil {
		return nil
	}
	return &BilledCustomer{Name: *row.BilledName, NPWP: row.BilledNpwp, NITKU: row.BilledNitku, BillingAddress: db.TextOf(row.BilledAddress)}
}

func invoiceTrailRecord(row store.GetSalesInvoiceRow) finance.DocumentTrailRecord {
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

// valueOfID is id, or uuid.Nil for none.
func valueOfID(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}
