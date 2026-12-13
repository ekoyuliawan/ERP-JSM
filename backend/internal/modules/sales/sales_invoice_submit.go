package sales

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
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
		header, err := q.GetSalesInvoice(ctx, id)
		if err != nil {
			return fmt.Errorf("read sales invoice: %w", err)
		}
		customer, err := q.LockCustomerToBill(ctx, header.CustomerID)
		if err != nil {
			return fmt.Errorf("lock customer: %w", err)
		}
		if err := q.CopyRevenueAccountsToInvoiceLines(ctx, id); err != nil {
			return fmt.Errorf("copy revenue accounts: %w", err)
		}
		lines, err := q.ListSalesInvoiceLines(ctx, id)
		if err != nil {
			return fmt.Errorf("read sales invoice lines: %w", err)
		}
		violations, err := s.submitViolations(ctx, tx, header, customer.IsActive, lines)
		if err != nil {
			return err
		}
		if len(violations) > 0 {
			return &finance.PostingRejectedError{Violations: violations}
		}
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
		locked, err := lockDraft(ctx, q, id)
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

// submitViolations is everything that keeps the invoice from being submitted: what sales
// checks itself, with no code unless it is a Posting Engine rule, then what the Posting Engine
// finds in its journal, named by the invoice's own fields. Everything checked stays locked FOR
// SHARE until tx ends.
func (s *service) submitViolations(ctx context.Context, tx pgx.Tx, header store.GetSalesInvoiceRow, customerActive bool, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
	var violations []finance.PostingViolation
	if !customerActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: "Pelanggan nonaktif"})
	}
	totals := totalsOf(lines, storedParts)
	// The journal of an invoice without lines, total or mapping cannot balance; that is said
	// once here rather than again as JOURNAL_UNBALANCED.
	incomplete := false
	switch {
	case len(lines) == 0:
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "faktur membutuhkan minimal satu baris"})
		incomplete = true
	case !totals.subtotal.Add(totals.ppn).IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Total faktur harus lebih dari 0"})
		incomplete = true
	}
	inactive, err := s.inactiveLineReferences(ctx, tx, lines)
	if err != nil {
		return nil, err
	}
	violations = append(violations, inactive...)
	mapped, err := s.finance.LockMappedAccounts(ctx, tx, finance.AccountMappingARTrade, finance.AccountMappingPPNOut)
	if err != nil {
		return nil, err
	}
	required := []finance.AccountMappingCode{finance.AccountMappingARTrade}
	if totals.ppn.IsPositive() {
		required = append(required, finance.AccountMappingPPNOut)
	}
	for _, code := range required {
		if _, ok := mapped[code]; !ok {
			violations = append(violations, finance.PostingViolation{
				Code: finance.PostingAccountMappingMissing, Field: mappingField(code),
				Message: fmt.Sprintf("Akun %s belum dipetakan di Pemetaan Akun", mappingLabel(code)),
			})
			incomplete = true
		}
	}
	journal, err := invoiceJournal(header, lines, mapped)
	if err != nil {
		return nil, err
	}
	err = s.finance.CheckJournal(ctx, tx, finance.JournalSourceSalesInvoice, journal.JournalRequest)
	var rejected *finance.PostingRejectedError
	if err != nil && !errors.As(err, &rejected) {
		return nil, err
	}
	if rejected != nil {
		for _, v := range rejected.Violations {
			if incomplete && v.Code == finance.PostingJournalUnbalanced {
				continue
			}
			v.Field = journal.fieldOf(v.Field)
			// A field sales already named, e.g. an inactive Cost Center, is said once.
			if !slices.ContainsFunc(violations, func(seen finance.PostingViolation) bool { return seen.Field == v.Field }) {
				violations = append(violations, v)
			}
		}
	}
	return violations, nil
}

// inactiveLineReferences names each line's Item, Tax Code and Cost Center no longer active,
// locking them FOR SHARE so none is deactivated under the submit.
func (s *service) inactiveLineReferences(ctx context.Context, tx pgx.Tx, lines []store.ListSalesInvoiceLinesRow) ([]finance.PostingViolation, error) {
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
	items, err := s.core.LockItemRefs(ctx, tx, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("lock items: %w", err)
	}
	taxCodes, err := s.finance.LockTaxCodeRefs(ctx, tx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("lock tax codes: %w", err)
	}
	costCenters, err := s.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("lock cost centers: %w", err)
	}
	var violations []finance.PostingViolation
	for i, l := range lines {
		at := func(field string) string { return fmt.Sprintf("lines.%d.%s", i, field) }
		if item := items[l.ItemID]; !item.IsActive {
			violations = append(violations, finance.PostingViolation{Field: at("item_id"), Message: fmt.Sprintf("Barang/Jasa %s nonaktif", item.Code)})
		}
		if l.TaxCodeID != nil {
			if taxCode := taxCodes[*l.TaxCodeID]; !taxCode.IsActive {
				violations = append(violations, finance.PostingViolation{Field: at("tax_code_id"), Message: fmt.Sprintf("Kode Pajak %s nonaktif", taxCode.Code)})
			}
		}
		if l.CostCenterID != nil {
			if costCenter := costCenters[*l.CostCenterID]; !costCenter.IsActive {
				violations = append(violations, finance.PostingViolation{
					Code: finance.PostingDimensionRequired, Field: at("cost_center_id"),
					Message: fmt.Sprintf("Pusat Biaya %s nonaktif", costCenter.Code),
				})
			}
		}
	}
	return violations, nil
}

func mappingField(code finance.AccountMappingCode) string {
	return "account_mappings." + string(code)
}

func mappingLabel(code finance.AccountMappingCode) string {
	if code == finance.AccountMappingARTrade {
		return "Piutang Usaha"
	}
	return "PPN Keluaran"
}

// salesJournal is an invoice's journal, with which invoice field each journal line stands for.
type salesJournal struct {
	finance.JournalRequest
	// lineFields maps a journal line to the prefix of the invoice fields it stands for: an
	// Account Mapping, or the invoice line whose revenue it credits.
	lineFields []string
}

// invoiceJournal is the Journal Entry the invoice posts (spec #54): Debit Piutang Usaha by the
// Total, Kredit each line's Revenue Account by its amount when above zero, and Kredit PPN
// Keluaran by the total PPN when above zero. Lines whose mapping is missing are left out.
func invoiceJournal(header store.GetSalesInvoiceRow, lines []store.ListSalesInvoiceLinesRow, mapped map[finance.AccountMappingCode]uuid.UUID) (salesJournal, error) {
	rate, err := decimal.NewFromString(header.ExchangeRate)
	if err != nil {
		return salesJournal{}, fmt.Errorf("read exchange rate: %w", err)
	}
	j := salesJournal{JournalRequest: finance.JournalRequest{Date: header.InvoiceDate, CurrencyCode: header.CurrencyCode, ExchangeRate: rate}}
	add := func(field string, l finance.JournalRequestLine) {
		j.Lines = append(j.Lines, l)
		j.lineFields = append(j.lineFields, field)
	}
	totals := totalsOf(lines, storedParts)
	if account, ok := mapped[finance.AccountMappingARTrade]; ok {
		add(mappingField(finance.AccountMappingARTrade), finance.JournalRequestLine{
			AccountID: account, Side: finance.JournalSideDebit, AmountTx: totals.subtotal.Add(totals.ppn), Memo: textOf(header.CustomerReference),
		})
	}
	for i, l := range lines {
		amount := decimal.RequireFromString(l.Amount)
		if !amount.IsPositive() {
			continue
		}
		add("lines."+strconv.Itoa(i), finance.JournalRequestLine{
			AccountID: l.RevenueAccountID, Side: finance.JournalSideCredit, AmountTx: amount, CostCenterID: l.CostCenterID, Memo: l.Description,
		})
	}
	if account, ok := mapped[finance.AccountMappingPPNOut]; ok && totals.ppn.IsPositive() {
		add(mappingField(finance.AccountMappingPPNOut), finance.JournalRequestLine{AccountID: account, Side: finance.JournalSideCredit, AmountTx: totals.ppn})
	}
	return j, nil
}

// fieldOf names a field of the journal the way the invoice names it: its date is the invoice
// date, a revenue line's Account is that invoice line's Revenue Account, and a line posting
// through a mapping is that mapping.
func (j salesJournal) fieldOf(field string) string {
	if field == "journal_date" {
		return "invoice_date"
	}
	rest, ok := strings.CutPrefix(field, "lines.")
	if !ok {
		return field
	}
	index, part, _ := strings.Cut(rest, ".")
	i, err := strconv.Atoi(index)
	if err != nil || i >= len(j.lineFields) {
		return field
	}
	prefix := j.lineFields[i]
	if strings.HasPrefix(prefix, "account_mappings.") {
		return prefix
	}
	if part == "account_id" {
		part = "revenue_account_id"
	}
	return prefix + "." + part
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
