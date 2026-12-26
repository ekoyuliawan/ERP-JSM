package sales

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// BilledCustomer is the Customer as a Sales Invoice bills it, frozen when the invoice is
// submitted (GLOSSARY: Sales Invoice): changing the Customer later leaves the invoice as is.
type BilledCustomer struct {
	Name           string
	NPWP           *string
	NITKU          *string
	BillingAddress string
}

// JournalSourceSalesInvoice is the kind a Sales Invoice registers with the finance lifecycle, and
// the source of every Journal Entry it posts.
const JournalSourceSalesInvoice finance.JournalSourceType = "SALES_INVOICE"

func invoiceRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceSalesInvoice, ID: id, Version: version}
}

// invoiceAfter is the invoice id read again once the action that answered err committed, or err.
func (s *service) invoiceAfter(ctx context.Context, id uuid.UUID, err error) (SalesInvoice, error) {
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.SalesInvoice(ctx, id)
}

func (s *service) SubmitSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	return s.invoiceAfter(ctx, id, s.finance.SubmitDocument(ctx, by, invoiceRef(id, version)))
}

func (s *service) PostSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	return s.invoiceAfter(ctx, id, s.finance.PostDocument(ctx, by, invoiceRef(id, version)))
}

func (s *service) VoidSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (SalesInvoice, error) {
	return s.invoiceAfter(ctx, id, s.finance.VoidDocument(ctx, by, invoiceRef(id, version), void))
}

func (s *service) ReturnSalesInvoiceToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	return s.invoiceAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, invoiceRef(id, version)))
}

func (s *service) DeleteSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, invoiceRef(id, version))
}

// SalesInvoiceDocument is the Sales Invoice as a Source Document of the finance lifecycle (ADR
// 0015). It needs only the pool and core, so the composition root hands it to finance.New, which
// gives it finance to lock the Tax Codes an invoice names.
func SalesInvoiceDocument(pool *pgxpool.Pool, coreService core.Service) finance.DocumentAdapter {
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := invoiceChecker{q: q, core: coreService, finance: ledger}
		return finance.SourceDocument{
			Type:  JournalSourceSalesInvoice,
			Label: "Faktur Penjualan",
			// The invoice alone posts receivables, so AR_TRADE always equals what Customers owe.
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			Sequence:        core.DocumentTypeSalesInvoice,
			ErrNotFound:     ErrSalesInvoiceNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockSalesInvoice(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
			},
			Check: checker.check,
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkSalesInvoiceVoid(ctx, tx, q, id, void.Date)
			},
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitSalesInvoice(ctx, store.SubmitSalesInvoiceParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).ReturnSalesInvoiceToDraft(ctx, store.ReturnSalesInvoiceToDraftParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostSalesInvoice(ctx, store.PostSalesInvoiceParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidSalesInvoice(ctx, store.VoidSalesInvoiceParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteSalesInvoice(ctx, store.DeleteSalesInvoiceParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedSalesInvoices(ctx, store.CountSubmittedSalesInvoicesParams{FromDate: from, ToDate: to})
			},
		}
	}
}

// invoiceChecker runs the Sales Invoice's own check for the lifecycle, with only what it needs.
type invoiceChecker struct {
	q       *store.Queries
	core    core.Service
	finance finance.Service
}

// check builds the journal of the invoice id and names, inside tx, every violation the Posting
// Engine cannot see: an inactive Customer, Item or Tax Code, an inactive Cost Center on a line of
// no amount, and no line or no Total above zero. Everything checked stays locked until tx ends.
// On submit it first copies each line's Revenue Account from its Item again and freezes the
// Customer and its Payment Term on the invoice, whose due date follows the term's Net N; a
// rejected submit rolls all of it back with tx.
func (c invoiceChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetSalesInvoice(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read sales invoice: %w", err)
	}
	customer, err := q.LockCustomerToBill(ctx, header.CustomerID)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock customer: %w", err)
	}
	terms, err := c.finance.LockPaymentTermRefs(ctx, tx, []uuid.UUID{customer.PaymentTermID})
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock payment term: %w", err)
	}
	term, ok := terms[customer.PaymentTermID]
	if !ok {
		return finance.DocumentCheck{}, fmt.Errorf("payment term %s of the customer is not one finance holds", customer.PaymentTermID)
	}
	lines, err := q.ListSalesInvoiceLines(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read sales invoice lines: %w", err)
	}
	// The Items are locked first, so on submit none can change its sales settings between the
	// copy of its Revenue Account and the submit.
	inactive, err := c.inactiveLineReferences(ctx, tx, lines)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	if stage == finance.CheckSubmit {
		if err := q.CopyRevenueAccountsToInvoiceLines(ctx, id); err != nil {
			return finance.DocumentCheck{}, fmt.Errorf("copy revenue accounts: %w", err)
		}
		if lines, err = q.ListSalesInvoiceLines(ctx, id); err != nil {
			return finance.DocumentCheck{}, fmt.Errorf("read sales invoice lines: %w", err)
		}
		if err := q.FreezeBilledCustomer(ctx, store.FreezeBilledCustomerParams{
			CustomerName: customer.Name, CustomerNpwp: customer.Npwp, CustomerNitku: customer.Nitku,
			CustomerAddress: customer.BillingAddress, TermID: term.ID, TermNetDays: term.NetDays,
			TermDiscountPercent: discountPercentOf(term), TermDiscountDays: discountDaysOf(term), ID: id,
		}); err != nil {
			return finance.DocumentCheck{}, fmt.Errorf("freeze billed customer: %w", err)
		}
	}
	var violations []finance.PostingViolation
	if !customer.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: "Pelanggan nonaktif"})
	}
	// Worked out once from the lines as stored, for the check and the journal alike: the
	// header's Total was written from the same lines by the save that stored them.
	totals := finance.TotalsOf(pricedLinesOf(lines))
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	// A draft saved before the tax was rounded to whole rupiah still stores cents; only a save prices it again.
	if holdsUnroundedTax(lines, currency) {
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "DPP dan PPN faktur ini belum dibulatkan ke rupiah penuh; simpan ulang dari Draf"})
	}
	// The journal of an invoice without lines or total cannot balance; that is said once here
	// rather than again as JOURNAL_UNBALANCED.
	incomplete := false
	switch {
	case len(lines) == 0:
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "faktur membutuhkan minimal satu baris"})
		incomplete = true
	case !totals.Total.IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Total faktur harus lebih dari 0"})
		incomplete = true
	}
	return finance.DocumentCheck{
		Journal:           invoiceJournal(header, lines, totals),
		Violations:        append(violations, inactive...),
		JournalIncomplete: incomplete,
		// Read on post only, where the submit froze the Customer.
		Describe: func(number string) string {
			return fmt.Sprintf("Faktur Penjualan %s - %s", number, textOf(header.BilledName))
		},
	}, nil
}

// holdsUnroundedTax says whether a line's DPP Nilai Lain or PPN has more decimals than currency's TaxDecimals.
func holdsUnroundedTax(lines []store.ListSalesInvoiceLinesRow, currency finance.Currency) bool {
	decimals := currency.TaxDecimals()
	return slices.ContainsFunc(lines, func(l store.ListSalesInvoiceLinesRow) bool {
		return !l.DppAmount.Equal(l.DppAmount.Round(decimals)) || !l.PpnAmount.Equal(l.PpnAmount.Round(decimals))
	})
}

// inactiveLineReferences names each line's Item and Tax Code no longer active, and the Cost
// Center of a line of no amount, locking them FOR SHARE so none is deactivated under the submit.
// A line with an amount posts to its Cost Center, which the Posting Engine checks; a line of none
// posts nothing, yet may no more name an inactive Cost Center than any other (#80).
func (c invoiceChecker) inactiveLineReferences(ctx context.Context, tx pgx.Tx, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
	var itemIDs, taxCodeIDs, costCenterIDs []uuid.UUID
	for _, l := range lines {
		itemIDs = append(itemIDs, l.ItemID)
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
		if unposted := unpostedCostCenter(l); unposted != nil {
			costCenterIDs = append(costCenterIDs, *unposted)
		}
	}
	items, err := c.core.LockItemRefs(ctx, tx, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("lock items: %w", err)
	}
	taxCodes, err := c.finance.LockTaxCodeRefs(ctx, tx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("lock tax codes: %w", err)
	}
	costCenters, err := c.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("lock cost centers: %w", err)
	}
	var violations []finance.PostingViolation
	for i, l := range lines {
		if item := items[l.ItemID]; !item.IsActive {
			violations = append(violations, finance.PostingViolation{Field: lineField(i, "item_id"), Message: fmt.Sprintf("Barang/Jasa %s nonaktif", item.Code)})
		}
		if l.TaxCodeID != nil {
			if taxCode := taxCodes[*l.TaxCodeID]; !taxCode.IsActive {
				violations = append(violations, finance.PostingViolation{Field: lineField(i, "tax_code_id"), Message: fmt.Sprintf("Kode Pajak %s nonaktif", taxCode.Code)})
			}
		}
		if unposted := unpostedCostCenter(l); unposted != nil {
			// Uncoded like the invoice's other violations, so the problem's code stays the Posting
			// Engine's (#80).
			if costCenter := costCenters[*unposted]; !costCenter.IsActive {
				violations = append(violations, finance.PostingViolation{Field: lineField(i, "cost_center_id"), Message: fmt.Sprintf("Pusat Biaya %s nonaktif", costCenter.Code)})
			}
		}
	}
	return violations, nil
}

// pricedLinesOf reads stored lines back as finance priced them.
func pricedLinesOf(lines []store.ListSalesInvoiceLinesRow) []finance.PricedLine {
	priced := make([]finance.PricedLine, 0, len(lines))
	for _, l := range lines {
		priced = append(priced, finance.PricedLine{Amount: l.Amount, DPP: l.DppAmount, PPN: l.PpnAmount})
	}
	return priced
}

// postsAmount says whether the line has an amount, and so a line in the invoice's journal.
func postsAmount(l store.ListSalesInvoiceLinesRow) bool {
	return l.Amount.IsPositive()
}

// unpostedCostCenter is the Cost Center of a line of no amount, which no journal line carries to
// the Posting Engine; nil for any other line.
func unpostedCostCenter(l store.ListSalesInvoiceLinesRow) *uuid.UUID {
	if postsAmount(l) {
		return nil
	}
	return l.CostCenterID
}

// lineField names field of the invoice line at index i, e.g. "lines.2.revenue_account_id".
func lineField(i int, field string) string {
	return fmt.Sprintf("lines.%d.%s", i, field)
}

// invoiceJournal is the Journal Entry the invoice posts (spec #54): Debit Piutang Usaha by the
// Total, Kredit each line's Revenue Account by its amount when above zero, and Kredit PPN
// Keluaran by the total PPN when above zero. Piutang Usaha and PPN Keluaran are named by their
// Account Mapping, which the Posting Engine resolves, or reports as missing on
// account_mappings.<code>.
func invoiceJournal(header store.GetSalesInvoiceRow, lines []store.ListSalesInvoiceLinesRow, totals finance.DocumentTotals) finance.JournalRequest {
	j := finance.JournalRequest{
		Date: header.InvoiceDate, DateField: "invoice_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
		Lines: []finance.JournalRequestLine{{
			Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: totals.Total, Memo: textOf(header.CustomerReference),
		}},
	}
	for i, l := range lines {
		if !postsAmount(l) {
			continue
		}
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			AccountID: l.RevenueAccountID, Side: finance.JournalSideCredit, AmountTx: l.Amount, CostCenterID: l.CostCenterID, Memo: l.Description,
			Fields: finance.JournalLineFields{Account: lineField(i, "revenue_account_id"), CostCenter: lineField(i, "cost_center_id")},
		})
	}
	if totals.TotalPPN.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideCredit, AmountTx: totals.TotalPPN})
	}
	return j
}

// discountPercentOf and discountDaysOf are the discount of term as an invoice freezes it, null for
// a plain Net N.
func discountPercentOf(term finance.PaymentTermRef) decimal.NullDecimal {
	if term.Discount == nil {
		return decimal.NullDecimal{}
	}
	return decimal.NullDecimal{Decimal: term.Discount.Percent, Valid: true}
}

func discountDaysOf(term finance.PaymentTermRef) pgtype.Int4 {
	if term.Discount == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: term.Discount.Days, Valid: true}
}
