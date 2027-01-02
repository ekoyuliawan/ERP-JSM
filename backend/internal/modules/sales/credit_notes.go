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

var ErrCreditNoteNotFound = core.NotFound("nota kredit tidak ditemukan")

// CreditNoteDraft is what a User fills in for a draft Credit Note, on create and on every change.
// Lines are numbered in the order given. The Customer is the invoice's, taken when the draft is saved.
type CreditNoteDraft struct {
	SalesInvoiceID uuid.UUID
	DocumentDate   time.Time
	// Reason (Alasan pembatalan) is why the services were cancelled.
	Reason string
	// BuyerNoteNumber and BuyerNoteDate are the number and date of the buyer's own cancellation note
	// (nota pembatalan); both or neither. Nil date means none.
	BuyerNoteNumber string
	BuyerNoteDate   *time.Time
	Notes           string
	Lines           []CreditNoteLineInput
}

// CreditNoteLineInput cancels Amount (Nilai dibatalkan) of the line of the invoice numbered InvoiceLineNo.
// Amount is invalid while not filled in, which only a Draf may be (ADR 0019).
type CreditNoteLineInput struct {
	InvoiceLineNo int32
	Amount        decimal.NullDecimal
}

// CreditNote is a Credit Note (GLOSSARY: Credit Note, label Nota Kredit) with every amount as the
// server worked it out.
type CreditNote struct {
	ID        uuid.UUID
	DraftCode string
	// Number is nil until the document is POSTED.
	Number *string
	Status finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState   finance.ApprovalState
	Customer        CustomerRef
	SalesInvoice    CreditNoteInvoice
	DocumentDate    time.Time
	Reason          string
	BuyerNoteNumber string
	BuyerNoteDate   *time.Time
	Notes           string
	Currency        finance.Currency
	ExchangeRate    decimal.Decimal
	Lines           []CreditNoteLine
	// Provisional says a DRAFT is not complete yet, so its totals are those of its complete lines.
	Provisional bool
	// Subtotal is Σ Amount, TotalDPP Σ DPPAmount, TotalPPN Σ PPNAmount, and Total Subtotal + TotalPPN.
	Subtotal decimal.Decimal
	TotalDPP decimal.Decimal
	TotalPPN decimal.Decimal
	Total    decimal.Decimal
	// PPNCollectedByCustomer says its invoice's PPN is paid to the state by the Customer (VAT Collector), which
	// the Credit Note follows. PPNCollected is then its whole PPN, and NetTotal what reaches the receivable:
	// the Total less it.
	PPNCollectedByCustomer bool
	// VATCollector is whom the invoice froze as collecting its PPN, which names the Faktur Pajak code on print.
	VATCollector VATCollector
	PPNCollected decimal.Decimal
	NetTotal     decimal.Decimal
	// InvoiceReduction is what the POSTED Credit Note took off what its invoice still owed, and CreditAmount
	// what exceeded that and became Kredit Pelanggan (ADR 0016); nil until the Credit Note is posted.
	InvoiceReduction *decimal.Decimal
	CreditAmount     *decimal.Decimal
	// PPh23Correction (Koreksi PPh 23) is the PPh 23 the POSTED Credit Note corrected: what the Customer withheld on the
	// invoice above the Estimated PPh 23 of the services that stay. InvoiceReduction + CreditAmount + PPh23Correction is the NetTotal; nil until posted.
	PPh23Correction *decimal.Decimal
	// InvoiceTax is what the invoice's tax asks of the buyer's cancellation note.
	InvoiceTax CreditNoteInvoiceTax
	Version    int32
	Trail      finance.DocumentTrail
}

// CreditNoteInvoice is the Sales Invoice a Credit Note cancels part of.
type CreditNoteInvoice struct {
	ID          uuid.UUID
	Number      string
	InvoiceDate time.Time
}

// CreditNoteInvoiceTax is what a Credit Note needs of the tax of the invoice it cancels: its PPN, which
// decides whether Posting needs the buyer's cancellation note, and the Faktur Pajak recorded on it.
type CreditNoteInvoiceTax struct {
	TotalPPN decimal.Decimal
	// TaxInvoiceNumber is nil until the invoice's Faktur Pajak is recorded.
	TaxInvoiceNumber *string
}

// CreditNoteLine is one invoice line a Credit Note cancels part of: what the invoice line says of its
// Item, Tax Code, Revenue Account and Cost Center, and the value cancelled with its DPP Nilai Lain and PPN.
type CreditNoteLine struct {
	LineNo            int32
	InvoiceLineNo     int32
	Item              core.ItemRef
	Description       string
	InvoiceLineAmount decimal.Decimal
	TaxCode           *finance.TaxCodeRef
	// Amount, DPPAmount and PPNAmount are invalid on an incomplete line, which only a DRAFT has.
	Amount         decimal.NullDecimal
	DPPAmount      decimal.NullDecimal
	PPNAmount      decimal.NullDecimal
	Incomplete     bool
	RevenueAccount finance.AccountRef
	CostCenter     *core.CostCenterRef
}

// CreditNoteFilter keeps the Credit Notes matching every field set; nil fields keep all. Date ranges are
// inclusive.
type CreditNoteFilter struct {
	Own        finance.OwnFilter
	Status     *finance.DocumentStatus
	CustomerID *uuid.UUID
	DateFrom   *time.Time
	DateTo     *time.Time
	// Search keeps those whose number, draft code, Customer, invoice number or Faktur Pajak number, Nota Retur number or reason
	// holds it, or whose Total it writes.
	// While searching, the dates are not applied.
	Search string
	// Queue keeps the documents of one queue, which is Menunggu Posting only.
	Queue *finance.DocumentQueue
	// Sort is one of partyDocumentSortKeys, descending with "-" before it; empty for latest date first.
	Sort string
}

// CreditNoteSummary is one row of the Credit Note list.
type CreditNoteSummary struct {
	// Returned marks a Draf sent back and not submitted since.
	Returned bool
	// Provisional says a DRAFT is not complete yet, so its Total is that of its complete lines.
	Provisional bool
	ID          uuid.UUID
	DraftCode   string
	Number      *string
	Status      finance.DocumentStatus
	// ApprovalState is empty unless the document is SUBMITTED and its kind needs an Approval.
	ApprovalState finance.ApprovalState
	Customer      CustomerRef
	SalesInvoice  CreditNoteInvoice
	DocumentDate  time.Time
	Currency      finance.Currency
	Total         decimal.Decimal
}

// CreditNotePage is one page of the list; Total counts every match of the filter, not just this page.
type CreditNotePage struct {
	Items   []CreditNoteSummary
	Total   int64
	Summary finance.ListSummary
}

// CancellableInvoice is a POSTED Sales Invoice with a line left to cancel, paid or not, which a Credit Note may name.
type CancellableInvoice struct {
	ID          uuid.UUID
	Number      string
	InvoiceDate time.Time
	Customer    CustomerRef
	Total       decimal.Decimal
	// PPNCollectedByCustomer says the Customer pays the invoice's PPN to the state, so a Credit Note over it takes
	// only the value of the services off the receivable.
	PPNCollectedByCustomer bool
	// Outstanding is what the invoice still owes: what a Credit Note over it takes off the open invoices; the rest of its net_total becomes Kredit Pelanggan.
	Outstanding decimal.Decimal
	// PPh23WithheldLeft is the PPh 23 Customers withheld on the invoice that no POSTED Credit Note has corrected yet: what a new one corrects above the Estimated PPh 23 of the services that stay, which the form needs to show the correction the server will make.
	PPh23WithheldLeft decimal.Decimal
	// DepositPPh23WithheldLeft is the same of the PPh 23 withheld on the Uang Muka Pelanggan the invoice deducts, of which a new Credit Note may correct this much at most.
	DepositPPh23WithheldLeft decimal.Decimal
	Tax                      CreditNoteInvoiceTax
}

// CreditNoteFormOptions is what a Credit Note form may choose: the Base Currency and the invoices to cancel.
type CreditNoteFormOptions struct {
	Currency finance.Currency
	Invoices []CancellableInvoice
}

// CancellableLine is a line of a POSTED Sales Invoice with what POSTED Credit Notes cancelled of it, so a
// form shows what is left to cancel (Amount − Cancelled).
type CancellableLine struct {
	InvoiceLineNo int32
	Item          core.ItemRef
	Description   string
	TaxCode       *finance.TaxCodeRef
	Amount        decimal.Decimal
	Cancelled     decimal.Decimal
	// DPPLeft and PPNLeft are what the line booked less what POSTED Credit Notes reversed, which the one that
	// cancels the last of the line takes whole.
	DPPLeft        decimal.Decimal
	PPNLeft        decimal.Decimal
	RevenueAccount finance.AccountRef
	CostCenter     *core.CostCenterRef
}

// CreditNotes are the Nota Kredit, as Service gives them out. Submit moves a DRAFT to SUBMITTED once
// each line is within what is left of its invoice line and the Total within what the invoice still
// owes. Post runs every submit check again with the invoice and its lines locked, numbers the document
// and writes its Journal Entry; from then on its Total is off what the invoice owes. Void gives the
// invoice its balance back.
type CreditNotes interface {
	finance.DocumentKind[CreditNote, CreditNoteFilter, CreditNotePage, CreditNoteFormOptions, CreditNoteDraft]
}

type creditNotes struct {
	*service
	finance.DocumentSteps[CreditNote]
}

func (s *service) CreditNotes() CreditNotes {
	docs := creditNotes{service: s}
	docs.DocumentSteps = finance.StepsOf(s.finance, JournalSourceCreditNote, docs.Get)
	return docs
}

// Create saves draft as a new DRAFT with a temporary draft code, pricing each line from the
// value it cancels with the Tax Code of its invoice line.
func (s creditNotes) Create(ctx context.Context, by uuid.UUID, draft CreditNoteDraft) (CreditNote, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return err
		}
		priced, err := s.priceCreditNote(ctx, q, &draft, currency.Currency)
		if err != nil {
			return err
		}
		n, err := q.NextCreditNoteDraftNumber(ctx)
		if err != nil {
			return fmt.Errorf("next draft code: %w", err)
		}
		id, err = q.InsertCreditNote(ctx, store.InsertCreditNoteParams{
			DraftCode: finance.DraftCode(n), SalesInvoiceID: draft.SalesInvoiceID, CustomerID: priced.customerID,
			PpnCollectedByCustomer: priced.ppnCollected,
			DocumentDate:           draft.DocumentDate, Reason: draft.Reason, BuyerNoteNumber: core.OptionalText(draft.BuyerNoteNumber),
			BuyerNoteDate: draft.BuyerNoteDate, Notes: core.OptionalText(draft.Notes), CurrencyCode: currency.Code,
			ExchangeRate: currency.ExchangeRate, Subtotal: priced.totals.Subtotal, TotalDpp: priced.totals.TotalDPP,
			TotalPpn: priced.totals.TotalPPN, Total: priced.totals.Total, Now: s.now(), By: by,
		})
		if err != nil {
			return fmt.Errorf("insert credit note: %w", err)
		}
		return insertCreditNoteLines(ctx, q, id, priced.lines)
	})
	if err != nil {
		return CreditNote{}, fmt.Errorf("create credit note: %w", err)
	}
	return s.Get(ctx, id)
}

// Update replaces the header and every line of a DRAFT, provided version is still current.
func (s creditNotes) Update(ctx context.Context, by uuid.UUID, id uuid.UUID, draft CreditNoteDraft, version int) (CreditNote, error) {
	// The draft is priced once the document is locked at its current version, so a stale edit is a
	// version conflict before anything it holds is.
	err := s.finance.UpdateDraft(ctx, by, creditNoteRef(id, version), func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
		q := s.q.WithTx(tx)
		currency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return 0, err
		}
		priced, err := s.priceCreditNote(ctx, q, &draft, currency.Currency)
		if err != nil {
			return 0, err
		}
		rows, err := q.UpdateCreditNote(ctx, store.UpdateCreditNoteParams{
			ID: id, Version: w.Version, SalesInvoiceID: draft.SalesInvoiceID, CustomerID: priced.customerID,
			PpnCollectedByCustomer: priced.ppnCollected,
			DocumentDate:           draft.DocumentDate, Reason: draft.Reason, BuyerNoteNumber: core.OptionalText(draft.BuyerNoteNumber),
			BuyerNoteDate: draft.BuyerNoteDate, Notes: core.OptionalText(draft.Notes), Subtotal: priced.totals.Subtotal,
			TotalDpp: priced.totals.TotalDPP, TotalPpn: priced.totals.TotalPPN, Total: priced.totals.Total, Now: w.At, By: w.By,
		})
		if err != nil || rows != 1 {
			// The lifecycle reads any row count but one as a version conflict.
			return rows, err
		}
		if err := q.DeleteCreditNoteLines(ctx, id); err != nil {
			return 0, fmt.Errorf("delete credit note lines: %w", err)
		}
		return rows, insertCreditNoteLines(ctx, q, id, priced.lines)
	})
	if err != nil {
		return CreditNote{}, err
	}
	return s.Get(ctx, id)
}

func insertCreditNoteLines(ctx context.Context, q *store.Queries, id uuid.UUID, lines []store.InsertCreditNoteLineParams) error {
	for _, l := range lines {
		l.CreditNoteID = id
		if err := q.InsertCreditNoteLine(ctx, l); err != nil {
			return fmt.Errorf("insert credit note line %d: %w", l.LineNo, err)
		}
	}
	return nil
}

// pricedCreditNote is a draft as it is stored: its lines, the totals its header carries, and what the invoice
// says of its Customer and of who pays its PPN.
type pricedCreditNote struct {
	customerID   uuid.UUID
	ppnCollected bool
	lines        []store.InsertCreditNoteLineParams
	totals       finance.DocumentTotals
}

// priceCreditNote trims draft, rejects what no draft may hold with every problem at once, and works out
// each line as it is stored: its DPP Nilai Lain and PPN priced by finance from the value cancelled with
// the Tax Code of the invoice line. The cancelled value may not exceed what POSTED Credit Notes left of the
// invoice line; that is checked again when the document is submitted and posted.
func (s *service) priceCreditNote(ctx context.Context, q *store.Queries, draft *CreditNoteDraft, currency finance.Currency) (pricedCreditNote, error) {
	var fields []core.FieldError
	draft.Reason, draft.BuyerNoteNumber, draft.Notes = strings.TrimSpace(draft.Reason), strings.TrimSpace(draft.BuyerNoteNumber), strings.TrimSpace(draft.Notes)
	fields = core.AppendTooLong(fields, "reason", draft.Reason, core.MaxLongText)
	fields = core.AppendTooLong(fields, "buyer_note_number", draft.BuyerNoteNumber, core.MaxShortText)
	fields = core.AppendTooLong(fields, "notes", draft.Notes, core.MaxLongText)
	switch {
	case draft.BuyerNoteNumber != "" && draft.BuyerNoteDate == nil:
		fields = append(fields, core.FieldError{Field: "buyer_note_date", Message: "wajib diisi bersama nomor nota pembatalan"})
	case draft.BuyerNoteNumber == "" && draft.BuyerNoteDate != nil:
		fields = append(fields, core.FieldError{Field: "buyer_note_number", Message: "wajib diisi bersama tanggal nota pembatalan"})
	}
	if draft.DocumentDate.IsZero() {
		fields = append(fields, core.FieldError{Field: "document_date", Message: "wajib diisi"})
	}
	if len(draft.Lines) > core.MaxDocumentLines {
		fields = append(fields, core.FieldError{Field: "lines", Message: fmt.Sprintf("paling banyak %d baris", core.MaxDocumentLines)})
		return pricedCreditNote{}, &core.ValidationError{Fields: fields}
	}

	var invoiceLines map[int32]store.ListInvoiceLinesToCancelRow
	var customerID uuid.UUID
	var ppnCollected bool
	invoice, err := q.GetSalesInvoice(ctx, store.GetSalesInvoiceParams{ID: draft.SalesInvoiceID, Kind: salesInvoiceDocument.kind()})
	switch {
	case draft.SalesInvoiceID == uuid.Nil:
		fields = append(fields, core.FieldError{Field: "sales_invoice_id", Message: "wajib diisi"})
	case errors.Is(err, pgx.ErrNoRows):
		fields = append(fields, core.FieldError{Field: "sales_invoice_id", Message: "harus Faktur Penjualan yang terdaftar"})
	case err != nil:
		return pricedCreditNote{}, fmt.Errorf("read sales invoice: %w", err)
	case invoice.Status != string(finance.DocumentPosted):
		fields = append(fields, core.FieldError{Field: "sales_invoice_id", Message: "harus Faktur Penjualan yang diposting"})
	default:
		customerID, ppnCollected = invoice.CustomerID, invoice.PpnCollectedByCustomer
		if !draft.DocumentDate.IsZero() && draft.DocumentDate.Before(invoice.InvoiceDate) {
			fields = append(fields, core.FieldError{Field: "document_date", Message: "tidak boleh lebih awal dari tanggal faktur"})
		}
		rows, err := q.ListInvoiceLinesToCancel(ctx, store.ListInvoiceLinesToCancelParams{SalesInvoiceID: draft.SalesInvoiceID, ExcludedCreditNoteID: uuid.Nil})
		if err != nil {
			return pricedCreditNote{}, fmt.Errorf("read sales invoice lines: %w", err)
		}
		invoiceLines = make(map[int32]store.ListInvoiceLinesToCancelRow, len(rows))
		for _, r := range rows {
			invoiceLines[r.LineNo] = r
		}
	}

	lineFields, pricing, err := s.creditNoteLineFields(ctx, draft.Lines, invoiceLines, currency)
	if err != nil {
		return pricedCreditNote{}, err
	}
	if fields = append(fields, lineFields...); len(fields) > 0 {
		return pricedCreditNote{}, &core.ValidationError{Fields: fields}
	}
	priced := finance.PriceDraftLines(pricing, currency)
	for i, l := range draft.Lines {
		if l.Amount.Valid {
			priced.Lines[i] = creditedTax(priced.Lines[i], invoiceLines[l.InvoiceLineNo])
		}
	}
	out := pricedCreditNote{customerID: customerID, ppnCollected: ppnCollected, lines: make([]store.InsertCreditNoteLineParams, 0, len(draft.Lines)), totals: finance.TotalsOf(priced.Lines)}
	for i, l := range draft.Lines {
		params := store.InsertCreditNoteLineParams{
			LineNo:             int32(i + 1), //nolint:gosec // a draft holds far fewer lines than int32.
			SalesInvoiceLineID: invoiceLines[l.InvoiceLineNo].ID,
		}
		if l.Amount.Valid {
			params.Amount = decimal.NewNullDecimal(priced.Lines[i].Amount)
			params.DppAmount = decimal.NewNullDecimal(priced.Lines[i].DPP)
			params.PpnAmount = decimal.NewNullDecimal(priced.Lines[i].PPN)
		}
		out.lines = append(out.lines, params)
	}
	return out, nil
}

// creditedTax is priced, the value a Credit Note cancels of invoiceLine priced with its Tax Code, with the DPP
// Nilai Lain and PPN it reverses: those of the invoice line that are left when it cancels the last of its value.
func creditedTax(priced finance.PricedLine, invoiceLine store.ListInvoiceLinesToCancelRow) finance.PricedLine {
	last := priced.Amount.Equal(invoiceLine.Amount.Sub(invoiceLine.Cancelled))
	return priced.Reversing(invoiceLine.DppLeft, invoiceLine.PpnLeft, last)
}

// creditNoteLineFields is what refuses the lines of a draft: an invoice line the invoice lacks or that is
// named twice, a value no line may have or that is more than is left of the invoice line, and the lines
// as finance prices them, each at 1 × its cancelled value with the Tax Code of its invoice line. No
// line is priced when the invoice itself is not one a draft may name.
func (s *service) creditNoteLineFields(ctx context.Context, lines []CreditNoteLineInput, invoiceLines map[int32]store.ListInvoiceLinesToCancelRow, currency finance.Currency) ([]core.FieldError, []finance.DraftPricingLine, error) {
	var fields []core.FieldError
	var taxCodeIDs []uuid.UUID
	for _, row := range invoiceLines {
		if row.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *row.TaxCodeID)
		}
	}
	taxCodes, err := s.finance.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, nil, fmt.Errorf("resolve tax codes: %w", err)
	}
	seen := map[int32]bool{}
	pricing := make([]finance.DraftPricingLine, 0, len(lines))
	for i, l := range lines {
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		priced := finance.DraftPricingLine{Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: l.Amount, Incomplete: !l.Amount.Valid}
		invoiceLine, found := invoiceLines[l.InvoiceLineNo]
		switch {
		case invoiceLines == nil:
			// The invoice was refused above; its lines are not known.
		case !found:
			fields = append(fields, core.FieldError{Field: at("invoice_line_no"), Message: "harus baris Faktur Penjualan yang dipilih"})
		case seen[l.InvoiceLineNo]:
			fields = append(fields, core.FieldError{Field: at("invoice_line_no"), Message: "baris faktur ini sudah ada di dokumen ini"})
		default:
			if invoiceLine.TaxCodeID != nil {
				if taxCode, ok := taxCodes[*invoiceLine.TaxCodeID]; ok {
					priced.Tax = &taxCode.TaxRule
				}
			}
		}
		seen[l.InvoiceLineNo] = true
		if l.Amount.Valid {
			amountFields := finance.AmountFieldErrors(at("amount"), l.Amount.Decimal, currency)
			if len(amountFields) == 0 && !l.Amount.Decimal.IsPositive() {
				amountFields = []core.FieldError{{Field: at("amount"), Message: "harus lebih dari 0"}}
			}
			fields = append(fields, amountFields...)
			if left := invoiceLine.Amount.Sub(invoiceLine.Cancelled); found && len(amountFields) == 0 && l.Amount.Decimal.GreaterThan(left) {
				fields = append(fields, core.FieldError{Field: at("amount"), Message: fmt.Sprintf("melebihi sisa baris faktur yang dapat dibatalkan, yaitu %s", currency.Format(left))})
			}
		}
		pricing = append(pricing, priced)
	}
	return fields, pricing, nil
}

// Get reads one with its lines; ErrCreditNoteNotFound when there is none.
func (s creditNotes) Get(ctx context.Context, id uuid.UUID) (CreditNote, error) {
	var (
		row      store.GetCreditNoteRow
		rows     []store.ListCreditNoteLinesRow
		required bool
	)
	trail, err := s.readWithTrail(ctx, "credit note", func(tx pgx.Tx, q *store.Queries) (finance.DocumentTrailRecord, error) {
		var err error
		if required, err = s.finance.ApprovalRequiredIn(ctx, tx, JournalSourceCreditNote); err != nil {
			return finance.DocumentTrailRecord{}, err
		}
		row, err = q.GetCreditNote(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return finance.DocumentTrailRecord{}, ErrCreditNoteNotFound
		}
		if err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read credit note: %w", err)
		}
		if rows, err = q.ListCreditNoteLines(ctx, id); err != nil {
			return finance.DocumentTrailRecord{}, fmt.Errorf("read credit note lines: %w", err)
		}
		return creditNoteTrailRecord(row), nil
	})
	if err != nil {
		return CreditNote{}, err
	}
	currency, err := finance.CurrencyOf(row.CurrencyCode)
	if err != nil {
		return CreditNote{}, err
	}
	lines, err := s.toCreditNoteLines(ctx, rows)
	if err != nil {
		return CreditNote{}, err
	}
	return CreditNote{
		ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(required, finance.DocumentStatus(row.Status), row.ApprovedAt != nil),
		Customer:               CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
		SalesInvoice:           CreditNoteInvoice{ID: row.SalesInvoiceID, Number: db.TextOf(row.InvoiceNumber), InvoiceDate: row.InvoiceDate},
		DocumentDate:           row.DocumentDate,
		Reason:                 row.Reason,
		BuyerNoteNumber:        db.TextOf(row.BuyerNoteNumber),
		BuyerNoteDate:          row.BuyerNoteDate,
		Notes:                  db.TextOf(row.Notes),
		Currency:               currency,
		ExchangeRate:           row.ExchangeRate,
		Lines:                  lines,
		Provisional:            isProvisionalCreditNote(finance.DocumentStatus(row.Status), row.Reason, lines),
		Subtotal:               row.Subtotal,
		TotalDPP:               row.TotalDpp,
		TotalPPN:               row.TotalPpn,
		Total:                  row.Total,
		PPNCollectedByCustomer: row.PpnCollectedByCustomer,
		VATCollector:           VATCollector(row.InvoiceVatCollector),
		PPNCollected:           row.Total.Sub(row.NetTotal),
		NetTotal:               row.NetTotal,
		InvoiceReduction:       nullableDecimal(row.InvoiceReduction),
		CreditAmount:           nullableDecimal(row.CreditAmount),
		PPh23Correction:        nullableDecimal(row.Pph23Correction),
		InvoiceTax:             CreditNoteInvoiceTax{TotalPPN: row.InvoiceTotalPpn, TaxInvoiceNumber: row.TaxInvoiceNumber},
		Version:                row.Version,
		Trail:                  trail,
	}, nil
}

// isProvisionalCreditNote says whether a DRAFT could not be submitted as it stands: it has no Alasan
// or line, or an incomplete line. sls_credit_note_list works it out the same way.
func isProvisionalCreditNote(status finance.DocumentStatus, reason string, lines []CreditNoteLine) bool {
	return status == finance.DocumentDraft && (reason == "" || len(lines) == 0 ||
		slices.ContainsFunc(lines, func(l CreditNoteLine) bool { return l.Incomplete }))
}

func nullableDecimal(d decimal.NullDecimal) *decimal.Decimal {
	if !d.Valid {
		return nil
	}
	return &d.Decimal
}

// toCreditNoteLines resolves what each line names through core and finance, in one call each.
func (s *service) toCreditNoteLines(ctx context.Context, rows []store.ListCreditNoteLinesRow) ([]CreditNoteLine, error) {
	var ids lineRefIDs
	for _, row := range rows {
		ids.add(valueOfID(row.ItemID), valueOfID(row.RevenueAccountID), row.TaxCodeID, row.CostCenterID)
	}
	refs, err := s.resolveLineRefs(ctx, ids)
	if err != nil {
		return nil, err
	}
	lines := make([]CreditNoteLine, 0, len(rows))
	for _, row := range rows {
		l := CreditNoteLine{
			LineNo: row.LineNo, InvoiceLineNo: row.InvoiceLineNo, Item: refs.items[valueOfID(row.ItemID)], Description: row.Description,
			InvoiceLineAmount: row.InvoiceLineAmount, Amount: row.Amount, DPPAmount: row.DppAmount, PPNAmount: row.PpnAmount, Incomplete: !row.Amount.Valid,
			RevenueAccount: refs.accounts[valueOfID(row.RevenueAccountID)].AccountRef,
		}
		l.TaxCode, l.CostCenter = refs.taxCode(row.TaxCodeID), refs.costCenter(row.CostCenterID)
		lines = append(lines, l)
	}
	return lines, nil
}

// List is the Credit Notes matching filter, latest document date first, with the total number of
// matches.
func (s creditNotes) List(ctx context.Context, filter CreditNoteFilter, page core.Page) (CreditNotePage, error) {
	pattern, amount := finance.Search(filter.Search)
	if pattern != nil {
		filter.DateFrom, filter.DateTo = nil, nil
	}
	if err := finance.CheckDocumentFilter(filter.Status,
		finance.DateRangeFilter{FromField: "date_from", ToField: "date_to", From: filter.DateFrom, To: filter.DateTo},
	); err != nil {
		return CreditNotePage{}, err
	}
	if err := finance.CheckListOrder(filter.Queue, finance.UnowedQueues, filter.Sort, partyDocumentSortKeys...); err != nil {
		return CreditNotePage{}, err
	}
	match := store.SummarizeCreditNotesParams{
		CustomerID: filter.CustomerID, DateFrom: filter.DateFrom, DateTo: filter.DateTo,
		SearchPattern: pattern, SearchAmount: amount,
		CreatedBy: filter.Own.CreatedBy, OnlyReturned: filter.Own.Returned, Viewer: filter.Own.Viewer,
	}
	if filter.Status != nil {
		status := string(*filter.Status)
		match.Status = &status
	}
	if filter.Queue != nil {
		match.Queue = string(*filter.Queue)
	}
	listed := store.ListCreditNotesParams{
		CustomerID: match.CustomerID, Status: match.Status, DateFrom: match.DateFrom, DateTo: match.DateTo,
		SearchPattern: match.SearchPattern, SearchAmount: match.SearchAmount,
		CreatedBy: match.CreatedBy, OnlyReturned: match.OnlyReturned, Viewer: match.Viewer, ForbidOwnPosting: match.ForbidOwnPosting, Queue: match.Queue,
		Sort: filter.Sort, PageOffset: page.Offset(),
		PageSize: int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
	}
	// One snapshot for both queries, so the counts and totals always describe the listed items.
	rows, summary, err := readList(ctx, s.service, "credit notes",
		(*store.Queries).ListCreditNotes, &listed,
		(*store.Queries).SummarizeCreditNotes, &match,
		s.queueRulesOfKind(ctx, JournalSourceCreditNote,
			[]*bool{&listed.ApprovalRequired, &match.ApprovalRequired},
			[]*bool{&listed.ForbidOwnPosting, &match.ForbidOwnPosting}),
	)
	if err != nil {
		return CreditNotePage{}, fmt.Errorf("read credit note page: %w", err)
	}
	items := make([]CreditNoteSummary, 0, len(rows))
	for _, row := range rows {
		currency, err := finance.CurrencyOf(row.CurrencyCode)
		if err != nil {
			return CreditNotePage{}, err
		}
		items = append(items, CreditNoteSummary{
			Returned: row.Returned, Provisional: row.Provisional,
			ID: row.ID, DraftCode: row.DraftCode, Number: row.Number, Status: finance.DocumentStatus(row.Status), ApprovalState: finance.ApprovalStateOf(match.ApprovalRequired, finance.DocumentStatus(row.Status), row.Approved),
			Customer:     CustomerRef{ID: row.CustomerID, Code: row.CustomerCode, Name: row.CustomerName},
			SalesInvoice: CreditNoteInvoice{ID: row.SalesInvoiceID, Number: db.TextOf(row.InvoiceNumber)},
			DocumentDate: row.DocumentDate, Currency: currency, Total: row.Total,
		})
	}
	totals := finance.ListSummary{
		ApprovalRequired: match.ApprovalRequired, AwaitingApproval: summary.AwaitingApprovalCount,
		All: summary.AllCount, Submitted: summary.SubmittedCount, Posted: summary.PostedCount, Total: summary.PostedTotal,
	}
	return CreditNotePage{Items: items, Total: totals.Shown(filter.Queue), Summary: totals}, nil
}

// FormOptions lists what a Credit Note form may choose.
func (s creditNotes) FormOptions(ctx context.Context) (CreditNoteFormOptions, error) {
	var (
		currency finance.Currency
		rows     []store.ListCancellableInvoicesRow
		deposits map[uuid.UUID]depositPPh23
	)
	// One snapshot, so the currency and the invoices on offer are of the same moment.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		documentCurrency, err := s.finance.DocumentCurrency(ctx, tx)
		if err != nil {
			return fmt.Errorf("credit note currency: %w", err)
		}
		currency = documentCurrency.Currency
		if rows, err = s.q.WithTx(tx).ListCancellableInvoices(ctx); err != nil {
			return fmt.Errorf("list cancellable invoices: %w", err)
		}
		ids := make([]uuid.UUID, len(rows))
		for i, r := range rows {
			ids[i] = r.ID
		}
		if deposits, err = depositPPh23Of(ctx, tx, s.q.WithTx(tx), s.finance, ids, uuid.Nil); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return CreditNoteFormOptions{}, err
	}
	options := CreditNoteFormOptions{Currency: currency, Invoices: make([]CancellableInvoice, 0, len(rows))}
	for _, r := range rows {
		options.Invoices = append(options.Invoices, CancellableInvoice{
			ID: r.ID, Number: r.Number, InvoiceDate: r.InvoiceDate, Customer: CustomerRef{ID: r.CustomerID, Code: r.CustomerCode, Name: r.CustomerName},
			Total: r.Total, PPNCollectedByCustomer: r.PpnCollectedByCustomer, Outstanding: r.Outstanding, PPh23WithheldLeft: r.Pph23WithheldLeft, DepositPPh23WithheldLeft: deposits[r.ID].left, Tax: CreditNoteInvoiceTax{TotalPPN: r.TotalPpn, TaxInvoiceNumber: r.TaxInvoiceNumber},
		})
	}
	return options, nil
}

func (s *service) CancellableLines(ctx context.Context, salesInvoiceID uuid.UUID) ([]CancellableLine, error) {
	var rows []store.ListInvoiceLinesToCancelRow
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		invoice, err := q.GetSalesInvoice(ctx, store.GetSalesInvoiceParams{ID: salesInvoiceID, Kind: salesInvoiceDocument.kind()})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSalesInvoiceNotFound
		}
		if err != nil {
			return fmt.Errorf("read sales invoice: %w", err)
		}
		if invoice.Status != string(finance.DocumentPosted) {
			return ErrSalesInvoiceNotFound
		}
		if rows, err = q.ListInvoiceLinesToCancel(ctx, store.ListInvoiceLinesToCancelParams{SalesInvoiceID: salesInvoiceID, ExcludedCreditNoteID: uuid.Nil}); err != nil {
			return fmt.Errorf("read sales invoice lines: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var ids lineRefIDs
	for _, r := range rows {
		ids.add(valueOfID(r.ItemID), valueOfID(r.RevenueAccountID), r.TaxCodeID, r.CostCenterID)
	}
	refs, err := s.resolveLineRefs(ctx, ids)
	if err != nil {
		return nil, err
	}
	lines := make([]CancellableLine, 0, len(rows))
	for _, r := range rows {
		l := CancellableLine{
			InvoiceLineNo: r.LineNo, Item: refs.items[valueOfID(r.ItemID)], Description: r.Description, Amount: r.Amount, Cancelled: r.Cancelled, DPPLeft: r.DppLeft, PPNLeft: r.PpnLeft,
			RevenueAccount: refs.accounts[valueOfID(r.RevenueAccountID)].AccountRef,
		}
		l.TaxCode, l.CostCenter = refs.taxCode(r.TaxCodeID), refs.costCenter(r.CostCenterID)
		lines = append(lines, l)
	}
	return lines, nil
}

func creditNoteTrailRecord(row store.GetCreditNoteRow) finance.DocumentTrailRecord {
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
