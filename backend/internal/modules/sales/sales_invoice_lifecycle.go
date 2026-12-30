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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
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

// after is the document id read again once the action that answered err committed, or err.
func (s invoiceDocuments) after(ctx context.Context, id uuid.UUID, err error) (SalesInvoice, error) {
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.Get(ctx, id)
}

func (s invoiceDocuments) Submit(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	return s.after(ctx, id, s.finance.SubmitDocument(ctx, by, s.doc.ref(id, version)))
}

func (s invoiceDocuments) Post(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	return s.after(ctx, id, s.finance.PostDocument(ctx, by, s.doc.ref(id, version)))
}

func (s invoiceDocuments) Void(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (SalesInvoice, error) {
	return s.after(ctx, id, s.finance.VoidDocument(ctx, by, s.doc.ref(id, version), void))
}

func (s invoiceDocuments) ReturnToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (SalesInvoice, error) {
	return s.after(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, s.doc.ref(id, version), reason))
}

func (s invoiceDocuments) Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, s.doc.ref(id, version))
}

// SalesInvoiceDocument is the Sales Invoice as a Source Document of the finance lifecycle (ADR
// 0015). It needs only the pool and core, so the composition root hands it to finance.New, which
// gives it finance to lock the Tax Codes an invoice names.
func SalesInvoiceDocument(pool *pgxpool.Pool, coreService core.Service) finance.DocumentAdapter {
	return invoiceAdapter(pool, coreService, salesInvoiceDocument)
}

// CustomerDepositDocument is the Uang Muka Pelanggan as a Source Document, run as the Sales Invoice is.
func CustomerDepositDocument(pool *pgxpool.Pool, coreService core.Service) finance.DocumentAdapter {
	return invoiceAdapter(pool, coreService, customerDepositDocument)
}

func invoiceAdapter(pool *pgxpool.Pool, coreService core.Service, doc arDocument) finance.DocumentAdapter {
	kind := doc.kind()
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := invoiceChecker{q: q, core: coreService, finance: ledger, doc: doc}
		return finance.SourceDocument{
			Type:  doc.source,
			Label: doc.label,
			// Receivables are posted by these documents and their payments alone, so AR_TRADE always equals
			// what Customers owe.
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			Sequence:        doc.sequence,
			ErrNotFound:     doc.notFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockSalesInvoice(ctx, store.LockSalesInvoiceParams{ID: id, Kind: kind})
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: checker.check,
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkSalesInvoiceVoid(ctx, tx, q, doc.label, id, void.Date)
			},
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitSalesInvoice(ctx, store.SubmitSalesInvoiceParams{Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnSalesInvoiceToDraft(ctx, store.ReturnSalesInvoiceToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Kind: kind, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostSalesInvoice(ctx, store.PostSalesInvoiceParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidSalesInvoice(ctx, store.VoidSalesInvoiceParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteSalesInvoice(ctx, store.DeleteSalesInvoiceParams{ID: w.ID, Kind: kind, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedSalesInvoices(ctx, store.CountSubmittedSalesInvoicesParams{Kind: kind, FromDate: from, ToDate: to})
			},
		}
	}
}

// invoiceChecker runs the own check of a Faktur Penjualan or Uang Muka Pelanggan for the lifecycle,
// with only what it needs.
type invoiceChecker struct {
	q       *store.Queries
	core    core.Service
	finance finance.Service
	doc     arDocument
}

// check builds the journal of the invoice id and names, inside tx, every violation the Posting
// Engine cannot see: an inactive Customer, Item or Tax Code, an inactive Cost Center on a line of
// no amount, and no line or no Total above zero. Everything checked stays locked until tx ends.
// On submit it first copies each line's Revenue Account from its Item again and freezes the
// Customer and its Payment Term on the invoice, whose due date follows the term's Net N; a
// rejected submit rolls all of it back with tx.
func (c invoiceChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetSalesInvoice(ctx, store.GetSalesInvoiceParams{ID: id, Kind: c.doc.kind()})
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
		// A Uang Muka Pelanggan takes no early payment discount, so it freezes a plain Net N.
		if c.doc.deposit {
			term.Discount = nil
		}
		if err := q.FreezeBilledCustomer(ctx, store.FreezeBilledCustomerParams{
			CustomerName: customer.Name, CustomerNpwp: customer.Npwp, CustomerNitku: customer.Nitku,
			CustomerAddress: customer.BillingAddress, TermID: term.ID, TermNetDays: term.NetDays,
			TermDiscountPercent: discountPercentOf(term), TermDiscountDays: discountDaysOf(term),
			CustomerVatCollector: customer.VatCollector, ID: id, Kind: c.doc.kind(),
		}); err != nil {
			return finance.DocumentCheck{}, fmt.Errorf("freeze billed customer: %w", err)
		}
	}
	var violations []finance.PostingViolation
	if !customer.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: "Pelanggan nonaktif"})
	}
	// A posting goes by the collector frozen on submit, so it asks no more of the Customer.
	if stage == finance.CheckSubmit && header.PpnCollectedByCustomer && VATCollector(customer.VatCollector) == VATCollectorNone {
		violations = append(violations, finance.PostingViolation{Field: "ppn_collected_by_customer", Message: "Pelanggan ini bukan pemungut PPN"})
	}
	missing := c.doc.incompleteViolations(lines)
	violations = append(violations, missing...)
	onDeposit, err := c.linesOnTheDepositAccount(ctx, tx, lines)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	violations = append(violations, onDeposit...)
	// Worked out once from the lines as stored, for the check and the journal alike: the
	// header's Total was written from the same lines by the save that stored them.
	totals := finance.TotalsOf(pricedLinesOf(lines))
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	// A draft saved before the tax was rounded to whole rupiah still stores cents; only a save prices it again.
	if holdsUnroundedTax(lines, currency) {
		field := "lines"
		if c.doc.deposit {
			field = "amount"
		}
		violations = append(violations, finance.PostingViolation{Field: field, Message: "DPP dan PPN " + c.doc.noun + " ini belum dibulatkan ke rupiah penuh; simpan ulang dari Draf"})
	}
	// The journal of an invoice without lines or total cannot balance; that is said once here
	// rather than again as JOURNAL_UNBALANCED.
	var deducted deductedDeposits
	if !c.doc.deposit {
		var refused []finance.PostingViolation
		if deducted, refused, err = c.checkDeposits(ctx, q, header, currency, len(missing) == 0); err != nil {
			return finance.DocumentCheck{}, err
		}
		violations = append(violations, refused...)
		if header.PpnCollectedByCustomer {
			for i, l := range deducted.lines {
				violations = append(violations, finance.PostingViolation{
					Field:   depositField(i, "customer_deposit_id"),
					Message: fmt.Sprintf("uang muka %s belum bisa dipotong dari faktur yang PPN-nya dipungut Pelanggan; lepaskan dari faktur", l.Number),
				})
			}
		}
	}
	incomplete := false
	switch {
	// What the totals would be refused for follows from what the lines still lack, already named.
	case len(missing) > 0:
		incomplete = true
	case len(lines) == 0:
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: c.doc.noun + " membutuhkan minimal satu baris"})
		incomplete = true
	case c.doc.deposit && !totals.Total.IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "amount", Message: "harus lebih dari 0"})
		incomplete = true
	case !totals.Total.IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Total faktur harus lebih dari 0"})
		incomplete = true
	}
	// A deducted deposit not posted keeps no Account, and more deducted than the invoice bills leaves no
	// receivable: either way the journal cannot balance, which is refused above.
	for _, l := range deducted.lines {
		if l.account == nil {
			incomplete = true
		}
	}
	if totals.Total.Sub(deducted.total).Sub(deducted.ppn).IsNegative() {
		incomplete = true
	}
	check := finance.DocumentCheck{
		Journal:           invoiceJournal(c.doc, header, lines, totals, deducted),
		Violations:        append(violations, inactive...),
		JournalIncomplete: incomplete,
		// Read on post only, where the submit froze the Customer.
		Describe: func(number string) string {
			return fmt.Sprintf("%s %s - %s", c.doc.label, number, db.TextOf(header.BilledName))
		},
	}
	// A submit keeps the shares as they are now; a post works them out again under the locks and keeps them
	// with the journal it writes. A rejected submit rolls them back with tx.
	if stage == finance.CheckSubmit {
		if err := deducted.write(ctx, q, id); err != nil {
			return finance.DocumentCheck{}, err
		}
		return check, nil
	}
	check.AfterPost = func(ctx context.Context, tx pgx.Tx, _ finance.PostedDocument) error {
		if c.doc.deposit {
			return c.keepDepositAccount(ctx, tx, id)
		}
		return deducted.write(ctx, c.q.WithTx(tx), id)
	}
	return check, nil
}

// linesOnTheDepositAccount refuses a Faktur Penjualan line whose Revenue Account is the SALES_DEPOSIT
// one, which only Uang Muka Pelanggan write: an Account can change type before it has journal lines,
// so one an Item already names can come to be mapped there (spec #488). The mapping is held still.
func (c invoiceChecker) linesOnTheDepositAccount(ctx context.Context, tx pgx.Tx, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
	var accountIDs []uuid.UUID
	for _, l := range lines {
		if postsAmount(l) && l.RevenueAccountID != nil {
			accountIDs = append(accountIDs, *l.RevenueAccountID)
		}
	}
	holdings, err := c.finance.LockAccountHoldings(ctx, tx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("lock the holdings of the revenue accounts: %w", err)
	}
	var violations []finance.PostingViolation
	for i, l := range lines {
		if postsAmount(l) && l.RevenueAccountID != nil && holdings[*l.RevenueAccountID].MappedTo(finance.AccountMappingSalesDeposit) {
			violations = append(violations, finance.PostingViolation{
				Field:   finance.LineField(i, "revenue_account_id"),
				Message: "Akun baris ini dipetakan ke Uang Muka Penjualan; uang muka ditagih lewat Uang Muka Pelanggan",
			})
		}
	}
	return violations, nil
}

// keepDepositAccount records which Account the Uang Muka Pelanggan id credited, so a deduction of it
// debits the same one after SALES_DEPOSIT is remapped. The posting holds the mapping still.
func (c invoiceChecker) keepDepositAccount(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	account, found, err := c.finance.LockMappedAccount(ctx, tx, finance.AccountMappingSalesDeposit)
	if err != nil {
		return fmt.Errorf("read the account of the deposit: %w", err)
	}
	if !found {
		return fmt.Errorf("posted customer deposit %s without a SALES_DEPOSIT mapping", id)
	}
	if err := c.q.WithTx(tx).SetCustomerDepositAccount(ctx, store.SetCustomerDepositAccountParams{ID: id, DepositAccountID: account}); err != nil {
		return fmt.Errorf("keep the account of the deposit: %w", err)
	}
	return nil
}

// holdsUnroundedTax says whether a line's DPP Nilai Lain or PPN has more decimals than currency's TaxDecimals.
func holdsUnroundedTax(lines []store.ListSalesInvoiceLinesRow, currency finance.Currency) bool {
	decimals := currency.TaxDecimals()
	return slices.ContainsFunc(lines, func(l store.ListSalesInvoiceLinesRow) bool {
		return !l.DppAmount.Decimal.Equal(l.DppAmount.Decimal.Round(decimals)) || !l.PpnAmount.Decimal.Equal(l.PpnAmount.Decimal.Round(decimals))
	})
}

// inactiveLineReferences names each line's Item and Tax Code no longer active, and the Cost
// Center of a line of no amount, locking them FOR SHARE so none is deactivated under the submit.
// A line with an amount posts to its Cost Center, which the Posting Engine checks; a line of none
// posts nothing, yet may no more name an inactive Cost Center than any other (#80).
func (c invoiceChecker) inactiveLineReferences(ctx context.Context, tx pgx.Tx, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
	var itemIDs, taxCodeIDs, costCenterIDs []uuid.UUID
	for _, l := range lines {
		if l.ItemID != nil {
			itemIDs = append(itemIDs, *l.ItemID)
		}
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
		if l.ItemID != nil {
			if item := items[*l.ItemID]; !item.IsActive {
				violations = append(violations, finance.PostingViolation{Field: finance.LineField(i, "item_id"), Message: fmt.Sprintf("Barang/Jasa %s nonaktif", item.Code)})
			}
		}
		if l.TaxCodeID != nil {
			if taxCode := taxCodes[*l.TaxCodeID]; !taxCode.IsActive {
				violations = append(violations, finance.PostingViolation{Field: c.doc.lineField(i, "tax_code_id"), Message: fmt.Sprintf("Kode Pajak %s nonaktif", taxCode.Code)})
			}
		}
		if unposted := unpostedCostCenter(l); unposted != nil {
			// Uncoded like the invoice's other violations, so the problem's code stays the Posting
			// Engine's (#80).
			if costCenter := costCenters[*unposted]; !costCenter.IsActive {
				violations = append(violations, finance.PostingViolation{Field: finance.LineField(i, "cost_center_id"), Message: fmt.Sprintf("Pusat Biaya %s nonaktif", costCenter.Code)})
			}
		}
	}
	return violations, nil
}

// pricedLinesOf reads stored lines back as finance priced them.
func pricedLinesOf(lines []store.ListSalesInvoiceLinesRow) []finance.PricedLine {
	priced := make([]finance.PricedLine, 0, len(lines))
	for _, l := range lines {
		// An incomplete line holds no amounts, which are then zero.
		priced = append(priced, finance.PricedLine{Amount: l.Amount.Decimal, DPP: l.DppAmount.Decimal, PPN: l.PpnAmount.Decimal})
	}
	return priced
}

// postsAmount says whether the line has an amount, and so a line in the invoice's journal.
func postsAmount(l store.ListSalesInvoiceLinesRow) bool {
	return l.Amount.Valid && l.Amount.Decimal.IsPositive()
}

// unpostedCostCenter is the Cost Center of a line of no amount, which no journal line carries to
// the Posting Engine; nil for any other line.
func unpostedCostCenter(l store.ListSalesInvoiceLinesRow) *uuid.UUID {
	if postsAmount(l) {
		return nil
	}
	return l.CostCenterID
}

// invoiceJournal is the Journal Entry the document posts (spec #54): Debit Piutang Usaha by the
// Total less what is deducted of Uang Muka Pelanggan (none when that is all of it) and less the PPN the
// Customer collects, which is debited to PPN Keluaran instead (ADR 0025), Debit each deposit's
// Uang Muka Penjualan Account by its value and PPN Keluaran by the deducted PPN, Kredit each line's
// Revenue Account by its amount when above zero (of a Uang Muka Pelanggan, Kredit Uang Muka Penjualan
// by its Nominal), and Kredit PPN Keluaran by the total PPN when above zero. Piutang Usaha and PPN
// Keluaran are named by their Account Mapping, which the Posting Engine resolves, or reports as missing on
// account_mappings.<code>.
func invoiceJournal(doc arDocument, header store.GetSalesInvoiceRow, lines []store.ListSalesInvoiceLinesRow, totals finance.DocumentTotals, deducted deductedDeposits) finance.JournalRequest {
	j := finance.JournalRequest{Date: header.InvoiceDate, DateField: "invoice_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate}
	// Without a deposit the line stays at a total of zero, so that an unmapped Piutang Usaha is still reported.
	collected := collectedPPN(header.PpnCollectedByCustomer, totals.TotalPPN, deducted.ppn)
	if net := totals.Total.Sub(deducted.total).Sub(deducted.ppn).Sub(collected); len(deducted.lines) == 0 || net.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: net, Memo: db.TextOf(header.CustomerReference),
		})
	}
	for i, l := range deducted.lines {
		if l.account != nil {
			j.Lines = append(j.Lines, finance.JournalRequestLine{
				AccountID: *l.account, Side: finance.JournalSideDebit, AmountTx: l.Amount, Memo: l.Number,
				Fields: finance.JournalLineFields{Account: depositField(i, "customer_deposit_id")},
			})
		}
	}
	if deducted.ppn.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideDebit, AmountTx: deducted.ppn})
	}
	if collected.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideDebit, AmountTx: collected})
	}
	for i, l := range lines {
		if !postsAmount(l) {
			continue
		}
		if doc.deposit {
			j.Lines = append(j.Lines, finance.JournalRequestLine{
				Mapping: finance.AccountMappingSalesDeposit, Side: finance.JournalSideCredit, AmountTx: l.Amount.Decimal, Memo: db.TextOf(l.Description),
			})
			continue
		}
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			AccountID: valueOfID(l.RevenueAccountID), Side: finance.JournalSideCredit, AmountTx: l.Amount.Decimal, CostCenterID: l.CostCenterID, Memo: db.TextOf(l.Description),
			Fields: finance.JournalLineFields{Account: finance.LineField(i, "revenue_account_id"), CostCenter: finance.LineField(i, "cost_center_id")},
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
