package sales

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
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

func (s *service) SubmitSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	err := s.changeInvoice(ctx, id, version, SalesInvoiceStatusDraft, func(tx pgx.Tx, q *store.Queries, current int32) error {
		checked, err := s.checkInvoice(ctx, tx, q, id, copyRevenueAccounts)
		if err != nil {
			return err
		}
		customer := checked.customer
		now := s.now()
		rows, err := q.SubmitSalesInvoice(ctx, store.SubmitSalesInvoiceParams{
			CustomerName: customer.Name, CustomerNpwp: customer.Npwp, CustomerNitku: customer.Nitku,
			CustomerAddress: customer.BillingAddress, Now: now, By: by, ID: id, Version: current,
		})
		return changedOne(rows, err, "submit sales invoice")
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.SalesInvoice(ctx, id)
}

func (s *service) PostSalesInvoice(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	err := s.changeInvoice(ctx, id, version, SalesInvoiceStatusSubmitted, func(tx pgx.Tx, q *store.Queries, current int32) error {
		checked, err := s.checkInvoice(ctx, tx, q, id, keepRevenueAccounts)
		if err != nil {
			return err
		}
		// The number is taken in this transaction: if posting fails, it is given back.
		number, err := s.core.NextDocumentNumber(ctx, tx, core.DocumentTypeSalesInvoice, checked.header.InvoiceDate)
		if err != nil {
			return fmt.Errorf("number sales invoice: %w", err)
		}
		entryID, err := s.finance.PostJournal(ctx, tx, finance.PostJournalRequest{
			JournalRequest: checked.journal,
			SourceType:     finance.JournalSourceSalesInvoice,
			SourceID:       id,
			SourceNumber:   number,
			Description:    fmt.Sprintf("Faktur Penjualan %s - %s", number, textOf(checked.header.BilledName)),
			By:             by,
		})
		if err != nil {
			return err
		}
		rows, err := q.PostSalesInvoice(ctx, store.PostSalesInvoiceParams{
			Number: number, JournalEntryID: entryID, Now: s.now(), By: by, ID: id, Version: current,
		})
		return changedOne(rows, err, "post sales invoice")
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.SalesInvoice(ctx, id)
}

// revenueAccounts says whether checkInvoice copies each line's Revenue Account from its Item
// again: a submit does, while a post keeps what the submit froze.
type revenueAccounts bool

const (
	copyRevenueAccounts revenueAccounts = true
	keepRevenueAccounts revenueAccounts = false
)

// checkedInvoice is an invoice that passed every submit check, locked with what it names.
type checkedInvoice struct {
	header   store.GetSalesInvoiceRow
	customer store.LockCustomerToBillRow
	journal  finance.JournalRequest
}

// checkInvoice runs every check of a submit on the invoice id inside tx, locking its Customer,
// Items and Tax Codes, and through the Posting Engine its Cost Centers and receivables mappings,
// until tx ends. Any failure is one
// *finance.PostingRejectedError naming them all.
func (s *service) checkInvoice(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, revenue revenueAccounts) (checkedInvoice, error) {
	header, err := q.GetSalesInvoice(ctx, id)
	if err != nil {
		return checkedInvoice{}, fmt.Errorf("read sales invoice: %w", err)
	}
	customer, err := q.LockCustomerToBill(ctx, header.CustomerID)
	if err != nil {
		return checkedInvoice{}, fmt.Errorf("lock customer: %w", err)
	}
	lines, err := q.ListSalesInvoiceLines(ctx, id)
	if err != nil {
		return checkedInvoice{}, fmt.Errorf("read sales invoice lines: %w", err)
	}
	// The Items are locked first, so on submit none can change its sales settings between the
	// copy of its Revenue Account and the submit.
	inactive, err := s.inactiveLineReferences(ctx, tx, lines)
	if err != nil {
		return checkedInvoice{}, err
	}
	if revenue == copyRevenueAccounts {
		if err := q.CopyRevenueAccountsToInvoiceLines(ctx, id); err != nil {
			return checkedInvoice{}, fmt.Errorf("copy revenue accounts: %w", err)
		}
		if lines, err = q.ListSalesInvoiceLines(ctx, id); err != nil {
			return checkedInvoice{}, fmt.Errorf("read sales invoice lines: %w", err)
		}
	}
	journal, violations, err := s.journalAndViolations(ctx, tx, header, customer.IsActive, lines, inactive)
	if err != nil {
		return checkedInvoice{}, err
	}
	if len(violations) > 0 {
		return checkedInvoice{}, &finance.PostingRejectedError{Violations: violations}
	}
	return checkedInvoice{header: header, customer: customer, journal: journal}, nil
}

func (s *service) ReturnSalesInvoiceToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (SalesInvoice, error) {
	err := s.changeInvoice(ctx, id, version, SalesInvoiceStatusSubmitted, func(_ pgx.Tx, q *store.Queries, current int32) error {
		rows, err := q.ReturnSalesInvoiceToDraft(ctx, store.ReturnSalesInvoiceToDraftParams{Now: s.now(), By: by, ID: id, Version: current})
		return changedOne(rows, err, "return sales invoice to draft")
	})
	if err != nil {
		return SalesInvoice{}, err
	}
	return s.SalesInvoice(ctx, id)
}

// changeInvoice runs change on the invoice id locked FOR UPDATE, provided it still has version
// and status. One with another version or status was changed since it was read (moving on from
// a status bumps the version too), which is ErrVersionConflict.
func (s *service) changeInvoice(ctx context.Context, id uuid.UUID, version int, status SalesInvoiceStatus, change func(tx pgx.Tx, q *store.Queries, current int32) error) error {
	if fields := core.VersionViolations(version); len(fields) > 0 {
		return &core.ValidationError{Fields: fields}
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		locked, err := lockInvoice(ctx, q, id)
		if err != nil {
			return err
		}
		if !core.IsCurrentVersion(version, locked.Version) || SalesInvoiceStatus(locked.Status) != status {
			return ErrVersionConflict
		}
		return change(tx, q, locked.Version)
	})
}

// changedOne is the outcome of an update meant to change exactly one invoice.
func changedOne(rows int64, err error, what string) error {
	if err != nil {
		return fmt.Errorf("%s: %w", what, err)
	}
	if rows == 0 {
		return ErrVersionConflict
	}
	return nil
}

// journalAndViolations is the invoice's journal and everything that keeps it from being
// submitted or posted: what sales checks itself (inactive among them, the lines' Items and Tax
// Codes no longer active), with no code, then what the Posting Engine finds in its journal, named
// by the invoice's own fields. Everything checked stays locked FOR SHARE until tx ends.
func (s *service) journalAndViolations(ctx context.Context, tx pgx.Tx, header store.GetSalesInvoiceRow, customerActive bool, lines []store.ListSalesInvoiceLinesRow, inactive []finance.PostingViolation) (finance.JournalRequest, []finance.PostingViolation, error) {
	var violations []finance.PostingViolation
	if !customerActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: "Pelanggan nonaktif"})
	}
	totals := totalsOf(lines, storedParts)
	// The journal of an invoice without lines or total cannot balance; that is said once here
	// rather than again as JOURNAL_UNBALANCED.
	incomplete := false
	switch {
	case len(lines) == 0:
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "faktur membutuhkan minimal satu baris"})
		incomplete = true
	case !totals.subtotal.Add(totals.ppn).IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Total faktur harus lebih dari 0"})
		incomplete = true
	}
	violations = append(violations, inactive...)
	journal, err := invoiceJournal(header, lines)
	if err != nil {
		return finance.JournalRequest{}, nil, err
	}
	err = s.finance.CheckJournal(ctx, tx, finance.JournalSourceSalesInvoice, journal)
	rejected, isRejected := errors.AsType[*finance.PostingRejectedError](err)
	if err != nil && !isRejected {
		return finance.JournalRequest{}, nil, fmt.Errorf("check invoice journal: %w", err)
	}
	if isRejected {
		for _, v := range rejected.Violations {
			if incomplete && v.Code == finance.PostingJournalUnbalanced {
				continue
			}
			violations = append(violations, v)
		}
	}
	return journal, violations, nil
}

// inactiveLineReferences names each line's Item and Tax Code no longer active, locking them FOR
// SHARE so none is deactivated under the submit. The Posting Engine checks the Cost Centers.
func (s *service) inactiveLineReferences(ctx context.Context, tx pgx.Tx, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
	var itemIDs, taxCodeIDs []uuid.UUID
	for _, l := range lines {
		itemIDs = append(itemIDs, l.ItemID)
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
	}
	items, err := s.core.LockItemRefs(ctx, tx, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("lock items: %w", err)
	}
	taxCodes, err := s.finance.LockTaxCodeRefs(ctx, tx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("lock tax codes: %w", err)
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
	}
	return violations, nil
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
func invoiceJournal(header store.GetSalesInvoiceRow, lines []store.ListSalesInvoiceLinesRow) (finance.JournalRequest, error) {
	rate, err := decimal.NewFromString(header.ExchangeRate)
	if err != nil {
		return finance.JournalRequest{}, fmt.Errorf("read exchange rate: %w", err)
	}
	totals := totalsOf(lines, storedParts)
	j := finance.JournalRequest{
		Date: header.InvoiceDate, DateField: "invoice_date", CurrencyCode: header.CurrencyCode, ExchangeRate: rate,
		Lines: []finance.JournalRequestLine{{
			Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: totals.subtotal.Add(totals.ppn), Memo: textOf(header.CustomerReference),
		}},
	}
	for i, l := range lines {
		amount := decimal.RequireFromString(l.Amount)
		if !amount.IsPositive() {
			continue
		}
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			AccountID: l.RevenueAccountID, Side: finance.JournalSideCredit, AmountTx: amount, CostCenterID: l.CostCenterID, Memo: l.Description,
			Fields: finance.JournalLineFields{Account: lineField(i, "revenue_account_id"), CostCenter: lineField(i, "cost_center_id")},
		})
	}
	if totals.ppn.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideCredit, AmountTx: totals.ppn})
	}
	return j, nil
}

// NewPendingInvoiceCounter is the finance.PendingDocumentCounter of Sales Invoices: it needs
// only the pool, so the composition root builds it before finance and hands it to finance.New
// (ADR 0012).
func NewPendingInvoiceCounter(pool *pgxpool.Pool) finance.PendingDocumentCounter {
	return pendingInvoiceCounter{q: store.New(pool)}
}

type pendingInvoiceCounter struct {
	q *store.Queries
}

func (c pendingInvoiceCounter) CountPending(ctx context.Context, tx pgx.Tx, from, to time.Time) (finance.PendingDocuments, error) {
	n, err := c.q.WithTx(tx).CountSubmittedSalesInvoices(ctx, store.CountSubmittedSalesInvoicesParams{FromDate: from, ToDate: to})
	if err != nil {
		return finance.PendingDocuments{}, fmt.Errorf("count sales invoices awaiting posting: %w", err)
	}
	return finance.PendingDocuments{DocumentType: finance.JournalSourceSalesInvoice, Count: n}, nil
}
