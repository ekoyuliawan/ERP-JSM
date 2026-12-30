package finance_test

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// books is the shared World seen through the Service interfaces other modules use, with the
// journals these tests post on it.
type books struct {
	apptest.World
}

func newBooks(t *testing.T, opts ...apptest.Option) books {
	t.Helper()
	return books{apptest.New(t, opts...)}
}

func amount(s string) decimal.Decimal {
	return decimal.RequireFromString(s)
}

// salaryJournal pays 1.500.000,50 of salaries in cash on 31 March 2026.
func (b books) salaryJournal() finance.JournalRequest {
	return finance.JournalRequest{
		Date:         time.Date(2026, time.March, 31, 0, 0, 0, 0, time.UTC),
		CurrencyCode: "IDR",
		ExchangeRate: decimal.NewFromInt(1),
		Lines: []finance.JournalRequestLine{
			{AccountID: b.Salaries.ID, Side: finance.JournalSideDebit, AmountTx: amount("1500000.50"), Memo: "Gaji Maret"},
			{AccountID: b.Cash.ID, Side: finance.JournalSideCredit, AmountTx: amount("1500000.5")},
		},
	}
}

// draftDocument is a DRAFT test document posting journal, registering controls.
func draftDocument(journal finance.JournalRequest, controls ...finance.AccountMappingCode) *fakeDocument {
	return &fakeDocument{id: uuid.New(), status: finance.DocumentDraft, version: 1, journal: &journal, controls: controls}
}

// submittedDocument is draftDocument already SUBMITTED.
func submittedDocument(journal finance.JournalRequest, controls ...finance.AccountMappingCode) *fakeDocument {
	doc := draftDocument(journal, controls...)
	doc.status, doc.version = finance.DocumentSubmitted, 2
	return doc
}

// submit submits doc through a finance it is registered with.
func (b books) submit(t *testing.T, doc *fakeDocument) error {
	t.Helper()
	return lifecycleWith(t, b, doc).SubmitDocument(context.Background(), b.By(), doc.ref())
}

// mustPost posts the SUBMITTED doc through ledger, a finance it is registered with.
func (b books) mustPost(t *testing.T, ledger finance.Service, doc *fakeDocument) {
	t.Helper()
	if err := ledger.PostDocument(context.Background(), b.By(), doc.ref()); err != nil {
		t.Fatalf("post the test document: %v", err)
	}
}

func TestAPostedDocumentsJournalEntryHoldsItsLinesUnderItsNumber(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := submittedDocument(b.salaryJournal())
	ledger := lifecycleWith(t, b, doc)

	b.mustPost(t, ledger, doc)

	stored, err := ledger.JournalEntry(ctx, doc.entryID)
	if err != nil {
		t.Fatalf("read committed Journal Entry: %v", err)
	}
	var lines []string
	for _, l := range stored.Lines {
		lines = append(lines, fmt.Sprintf("%s %s %s@%s %s=%s %q", l.Account.Code, l.Side, l.CurrencyCode, l.ExchangeRate, l.AmountTx, l.AmountBase, l.Memo))
	}
	want := []string{`6101 DEBIT IDR@1 1500000.5=1500000.5 "Gaji Maret"`, `1101 CREDIT IDR@1 1500000.5=1500000.5 ""`}
	if !slices.Equal(lines, want) {
		t.Errorf("stored lines = %q, want %q", lines, want)
	}
	if stored.SourceNumber != "JV/2026/03/0001" {
		t.Errorf("entry numbered %q, want JV/2026/03/0001", stored.SourceNumber)
	}
	if stored.Kind != finance.JournalEntryOriginal || stored.SourceType != testDocument || stored.SourceID != doc.id ||
		stored.Description != "Dokumen JV/2026/03/0001" || stored.CreatedBy.ID != b.By() {
		t.Errorf("stored entry = kind %s source %s %s %q by %s", stored.Kind, stored.SourceType, stored.SourceID, stored.Description, stored.CreatedBy.ID)
	}
}

func TestPostingRejectsWhatTheLedgerCannotHold(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)

	cases := []struct {
		name   string
		change func(*finance.JournalRequest)
		want   string
	}{
		{
			name:   "a currency other than the Base Currency",
			change: func(r *finance.JournalRequest) { r.CurrencyCode = "USD" },
			want:   "currency_code CURRENCY_NOT_SUPPORTED",
		},
		{
			name:   "the Base Currency at a rate other than 1",
			change: func(r *finance.JournalRequest) { r.ExchangeRate = amount("16250") },
			want:   "currency_code CURRENCY_NOT_SUPPORTED",
		},
		{
			name: "more decimals than the currency has",
			change: func(r *finance.JournalRequest) {
				r.Lines[0].AmountTx, r.Lines[1].AmountTx = amount("10.001"), amount("10.001")
			},
			want: "lines.0.amount_tx VALIDATION_FAILED, lines.1.amount_tx VALIDATION_FAILED",
		},
		{
			// The Posting Engine's rules run before the ledger's own checks: one negative line is
			// first a journal that does not balance.
			name:   "one amount that is not positive",
			change: func(r *finance.JournalRequest) { r.Lines[1].AmountTx = amount("-1500000.5") },
			want:   "lines JOURNAL_UNBALANCED",
		},
		{
			// Both sides negative, so the journal still balances and only the amounts are wrong.
			name: "amounts that are not positive",
			change: func(r *finance.JournalRequest) {
				r.Lines[0].AmountTx, r.Lines[1].AmountTx = amount("-1500000.5"), amount("-1500000.5")
			},
			want: "lines.0.amount_tx VALIDATION_FAILED, lines.1.amount_tx VALIDATION_FAILED",
		},
		{
			name:   "a date outside every OPEN Fiscal Period",
			change: func(r *finance.JournalRequest) { r.Date = time.Date(2025, time.December, 31, 0, 0, 0, 0, time.UTC) },
			want:   "journal_date FISCAL_PERIOD_CLOSED",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			journal := b.salaryJournal()
			tc.change(&journal)
			doc := submittedDocument(journal)
			err := lifecycleWith(t, b, doc).PostDocument(ctx, b.By(), doc.ref())
			if got := rejection(err); got != tc.want {
				t.Errorf("rejection = %q (%v), want %q", got, err, tc.want)
			}
			if doc.status != finance.DocumentSubmitted {
				t.Errorf("rejected, yet the document is %s", doc.status)
			}
		})
	}
}

// rejection renders why the Posting Engine refused, as "field CODE, ...".
func rejection(err error) string {
	var (
		rejected *finance.PostingRejectedError
		invalid  *core.ValidationError
		parts    []string
	)
	switch {
	case errors.As(err, &rejected):
		for _, v := range rejected.Violations {
			parts = append(parts, v.Field+" "+string(v.Code))
		}
	case errors.As(err, &invalid):
		for _, f := range invalid.Fields {
			parts = append(parts, f.Field+" VALIDATION_FAILED")
		}
	default:
		return fmt.Sprintf("not rejected: %v", err)
	}
	return strings.Join(parts, ", ")
}

func TestAJournalEntryIsReversedOnceAndAReversalNever(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	doc := submittedDocument(b.salaryJournal())
	ledger := lifecycleWith(t, b, doc)
	b.mustPost(t, ledger, doc)
	original := doc.entryID
	void := func(reason string) error {
		return ledger.VoidDocument(ctx, b.By(), doc.ref(), finance.DocumentVoid{Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: reason})
	}

	// A reversal going with its caller's rollback is TestAFailingVoidEffectUndoesTheVoid.
	if err := void("Salah Akun"); err != nil {
		t.Fatalf("void: %v", err)
	}
	stored, err := ledger.JournalEntry(ctx, doc.reversalID)
	if err != nil {
		t.Fatalf("read reversal: %v", err)
	}
	var lines []string
	for _, l := range stored.Lines {
		lines = append(lines, fmt.Sprintf("%s %s %s", l.Account.Code, l.Side, l.AmountBase))
	}
	got := fmt.Sprintf("%s %s %s %s %v", stored.EntryDate.Format(time.DateOnly), stored.Kind, stored.SourceNumber, stored.Description, lines)
	if got != "2026-04-02 REVERSAL JV/2026/03/0001 Salah Akun [6101 CREDIT 1500000.5 1101 DEBIT 1500000.5]" {
		t.Errorf("reversal = %s", got)
	}
	if stored.ReversesJournalEntryID == nil || *stored.ReversesJournalEntryID != original {
		t.Errorf("reversal reverses %v, want %s", stored.ReversesJournalEntryID, original)
	}

	// The engine does not trust the document's lock: a document claiming to be POSTED still over
	// an entry already reversed, over its reversal, or over no entry is refused.
	doc.status = finance.DocumentPosted
	if err := void("Lagi"); !errors.Is(err, finance.ErrJournalEntryAlreadyReversed) {
		t.Errorf("reverse the original again: %v, want ErrJournalEntryAlreadyReversed", err)
	}
	doc.entryID = doc.reversalID
	if err := void("Balik lagi"); !errors.Is(err, finance.ErrJournalEntryIsReversal) {
		t.Errorf("reverse the reversal: %v, want ErrJournalEntryIsReversal", err)
	}
	doc.entryID = uuid.New()
	if err := void("Batal"); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("reverse no entry: %v, want ErrJournalEntryNotFound", err)
	}
}

func reportLine(code finance.ReportLineCode) *finance.ReportLineCode {
	return &code
}

// closingJournal is the salary journal as a Closing Entry posts it: both lines zero a balance.
// Only finance marks a line so; a test document carries the marks here to reach the engine's
// Closing Entry rules through the lifecycle.
func (b books) closingJournal() finance.JournalRequest {
	req := b.salaryJournal()
	for i, l := range req.Lines {
		req.Lines[i] = finance.AsClosingBalance(l)
	}
	return req
}

func TestAClosingEntryMayNameWhatWasDeactivatedButStillObeysTheLedger(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	ops, err := b.Core.CreateCostCenter(ctx, b.By(), core.NewCostCenter{Code: "OPS", Name: "Operasional"})
	if err != nil {
		t.Fatalf("create cost center: %v", err)
	}
	if _, err := b.Core.UpdateCostCenter(ctx, b.By(), ops.ID, core.CostCenterChange{Name: ops.Name, IsActive: false, Version: int(ops.Version)}); err != nil {
		t.Fatalf("deactivate OPS: %v", err)
	}
	// Beban Gaji now wants a Cost Center and is retired.
	if _, err := b.Finance.UpdateAccount(ctx, b.By(), b.Salaries.ID, finance.AccountChange{
		Code: "6101", Name: "Beban Gaji", Type: finance.AccountTypeExpense, IsPostable: true,
		IsCostCenterRequired: true, ReportLine: reportLine("GENERAL_AND_ADMINISTRATIVE_EXPENSES"), Version: int(b.Salaries.Version),
	}); err != nil {
		t.Fatalf("retire 6101: %v", err)
	}
	header := b.Account(t, finance.NewAccount{Code: "6000", Name: "Beban", Type: finance.AccountTypeExpense})
	// Laba Ditahan asks for a Cost Center, which the counter line never carries.
	retained := b.Account(t, finance.NewAccount{
		Code: "3202", Name: "Laba Ditahan Dicadangkan", Type: finance.AccountTypeEquity, IsPostable: true,
		IsCostCenterRequired: true, ReportLine: reportLine("RETAINED_EARNINGS"),
	})
	january := b.mustCloseJanuary(t)

	cases := []struct {
		name   string
		change func(*finance.JournalRequest)
		want   string
	}{
		{
			name:   "unbalanced",
			change: func(r *finance.JournalRequest) { r.Lines[1].AmountTx = amount("1") },
			want:   "lines JOURNAL_UNBALANCED",
		},
		{
			name:   "a header Account",
			change: func(r *finance.JournalRequest) { r.Lines[0].AccountID = header.ID },
			want:   "lines.0.account_id ACCOUNT_NOT_POSTABLE",
		},
		{
			name:   "a date in a CLOSED Fiscal Period",
			change: func(r *finance.JournalRequest) { r.Date = january },
			want:   "journal_date FISCAL_PERIOD_CLOSED",
		},
		{
			name: "only the closing lines are spared: an ordinary line on a retired Account is not",
			change: func(r *finance.JournalRequest) {
				r.Lines[0] = b.salaryJournal().Lines[0]
			},
			want: "lines.0.account_id ACCOUNT_NOT_POSTABLE, lines.0.cost_center_id DIMENSION_REQUIRED",
		},
		{
			name: "the counter line needs an active Account",
			change: func(r *finance.JournalRequest) {
				r.Lines[0] = finance.AsClosingRetained(b.salaryJournal().Lines[0])
			},
			want: "lines.0.account_id ACCOUNT_NOT_POSTABLE",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := b.closingJournal()
			tc.change(&req)
			if got := rejection(b.submit(t, draftDocument(req))); got != tc.want {
				t.Errorf("rejection = %q, want %q", got, tc.want)
			}
		})
	}

	t.Run("a retired Account, an inactive Cost Center, none where one is now required, and a counter line without one", func(t *testing.T) {
		req := b.closingJournal()
		req.Lines[0].CostCenterID = &ops.ID
		req.Lines[1] = finance.AsClosingRetained(finance.JournalRequestLine{
			AccountID: retained.ID, Side: finance.JournalSideCredit, AmountTx: amount("1500000.5"),
		})
		doc := draftDocument(req)
		ledger := lifecycleWith(t, b, doc)
		if err := ledger.SubmitDocument(context.Background(), b.By(), doc.ref()); err != nil {
			t.Fatalf("submit closing lines: %v, want submitted", err)
		}
		b.mustPost(t, ledger, doc)
	})
}

// mustCloseJanuary closes January 2026 and returns a day in it.
func (b books) mustCloseJanuary(t *testing.T) time.Time {
	t.Helper()
	ctx := context.Background()
	years, err := b.Finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v, %d years", err, len(years.Items))
	}
	january := years.Items[0].Periods[0]
	if _, err := b.Finance.CloseFiscalPeriod(ctx, b.By(), january.ID, int(january.Version)); err != nil {
		t.Fatalf("close January: %v", err)
	}
	return time.Date(2026, time.January, 15, 0, 0, 0, 0, time.UTC)
}

func TestTheWholeGeneralLedgerRunsItsBalanceAcrossBatches(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	for range 5 {
		doc := submittedDocument(b.salaryJournal())
		b.mustPost(t, lifecycleWith(t, b, doc), doc)
	}
	finance.ReadLedgersInBatchesOf(t, 2)

	var got []string
	err := b.Finance.GeneralLedgerAll(ctx, finance.GeneralLedgerFilter{
		AccountID: b.Cash.ID,
		Range:     finance.ReportRange{From: time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC), To: time.Date(2026, time.December, 31, 0, 0, 0, 0, time.UTC)},
	}, func(ledger finance.GeneralLedger, lines iter.Seq2[finance.GeneralLedgerLine, error]) error {
		got = append(got, fmt.Sprintf("%d lines", ledger.Total))
		for l, err := range lines {
			if err != nil {
				return err
			}
			got = append(got, l.SourceNumber+" "+l.Balance.Amount.String()+" "+string(l.Balance.Side))
		}
		return nil
	})
	if err != nil {
		t.Fatalf("read ledger: %v", err)
	}
	want := []string{
		"5 lines",
		"JV/2026/03/0001 1500000.5 CREDIT",
		"JV/2026/03/0002 3000001 CREDIT",
		"JV/2026/03/0003 4500001.5 CREDIT",
		"JV/2026/03/0004 6000002 CREDIT",
		"JV/2026/03/0005 7500002.5 CREDIT",
	}
	if !slices.Equal(got, want) {
		t.Errorf("ledger =\n%q\nwant\n%q", got, want)
	}
}

func TestASubmitWritesNothingToTheLedgerAndHoldsItsFiscalPeriodUntilItCommits(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	years, err := b.Finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v", err)
	}
	january := years.Items[0].Periods[0]
	journal := b.salaryJournal()
	journal.Date = time.Date(2026, time.January, 31, 0, 0, 0, 0, time.UTC)
	doc := draftDocument(journal)
	// The test document keeps itself in memory, so whatever its submit writes to the database
	// between its lock and its status write is the Posting Engine's check. Counted inside the
	// lifecycle's transaction, as a rollback undoes any write.
	var before int64
	doc.locked = func(tx pgx.Tx) { before = rowsWritten(ctx, t, tx) }
	doc.submitting = func(tx pgx.Tx) {
		if written := rowsWritten(ctx, t, tx) - before; written != 0 {
			t.Errorf("checking the journal wrote %d rows, want none", written)
		}
		// While the submit's transaction is open, January cannot be closed under the journal
		// that passed: the close waits on it.
		waiting, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		if _, err := b.Finance.CloseFiscalPeriod(waiting, b.By(), january.ID, int(january.Version)); err == nil {
			t.Error("January closed while a submit dated in it was still open")
		} else if waiting.Err() == nil {
			t.Errorf("closing January failed instead of waiting: %v", err)
		}
	}

	if err := b.submit(t, doc); err != nil {
		t.Fatalf("submit: %v", err)
	}

	if _, err := b.Finance.CloseFiscalPeriod(ctx, b.By(), january.ID, int(january.Version)); err != nil {
		t.Errorf("close January once the submit is over: %v", err)
	}
}

// rowsWritten counts the rows inserted, updated or deleted on tx's connection that its
// statistics have not yet flushed; within one transaction it only grows by that
// transaction's writes.
func rowsWritten(ctx context.Context, t *testing.T, tx pgx.Tx) int64 {
	t.Helper()
	var n int64
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::bigint
		FROM pg_stat_xact_user_tables`).Scan(&n); err != nil {
		t.Fatalf("count rows written: %v", err)
	}
	return n
}

func TestAFiscalPeriodCannotCloseWhileASalesInvoiceDatedInItIsSubmitted(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	invoiceDate := time.Date(2026, time.January, 20, 0, 0, 0, 0, time.UTC)
	draft, err := b.Sales.SalesInvoices().Create(ctx, b.By(), sales.SalesInvoiceDraft{
		CustomerID: b.Customer.ID, InvoiceDate: invoiceDate, DueDate: invoiceDate.AddDate(0, 0, 30),
		Lines: []sales.SalesInvoiceLineInput{{ItemID: b.Item.ID, Description: "Konsultasi", Quantity: decimal.NewNullDecimal(amount("2")), UnitPrice: decimal.NewNullDecimal(amount("500000"))}},
	})
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	if _, err := b.Sales.SalesInvoices().Submit(ctx, b.By(), draft.ID, int(draft.Version)); err != nil {
		t.Fatalf("submit sales invoice: %v", err)
	}

	years, err := b.Finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v", err)
	}
	january := years.Items[0].Periods[0]
	_, err = b.Finance.CloseFiscalPeriod(ctx, b.By(), january.ID, int(january.Version))
	pending, ok := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](err)
	if !ok {
		t.Fatalf("close January = %v, want refused for its submitted Sales Invoice", err)
	}
	if want := (finance.PendingDocuments{DocumentType: sales.JournalSourceSalesInvoice, Label: "Faktur Penjualan", Count: 1}); !slices.Contains(pending.Documents, want) {
		t.Errorf("pending documents = %+v, want %+v", pending.Documents, want)
	}
}

func TestThePostingEngineNamesEachViolationByTheCallersOwnField(t *testing.T) {
	b := newBooks(t)
	january := b.mustCloseJanuary(t)
	req := b.salaryJournal()
	req.Date, req.DateField = january, "invoice_date"
	req.Lines[0].AccountID = uuid.New()
	req.Lines[0].Fields = finance.JournalLineFields{Account: "lines.2.revenue_account_id", CostCenter: "lines.2.cost_center_id"}
	missing := uuid.New()
	req.Lines[1].CostCenterID = &missing

	err := b.submit(t, draftDocument(req))

	// The line without caller fields keeps the engine's own names.
	if got, want := rejection(err), "invoice_date FISCAL_PERIOD_CLOSED, lines.2.revenue_account_id ACCOUNT_NOT_POSTABLE, lines.1.cost_center_id DIMENSION_REQUIRED"; got != want {
		t.Errorf("rejection = %q, want %q", got, want)
	}
}

func TestALineNamingAnAccountMappingPostsToTheAccountMappedToIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	req := b.salaryJournal()
	req.Lines[0] = finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: amount("1500000.5")}
	doc := submittedDocument(req, finance.AccountMappingARTrade)
	ledger := lifecycleWith(t, b, doc)

	b.mustPost(t, ledger, doc)

	entry, err := ledger.JournalEntry(ctx, doc.entryID)
	if err != nil {
		t.Fatalf("read the entry: %v", err)
	}
	var got []string
	for _, l := range entry.Lines {
		got = append(got, l.Account.Code+" "+string(l.Side)+" "+l.AmountTx.String())
	}
	if want := []string{"1201 DEBIT 1500000.5", "1101 CREDIT 1500000.5"}; !slices.Equal(got, want) {
		t.Errorf("lines = %q, want %q", got, want)
	}
}

func TestTheEngineReportsAnAccountMappingNoOneHasMadeOnceOnTheCallersField(t *testing.T) {
	b := newBooks(t, apptest.Unmapped(finance.AccountMappingPPNOut))
	ppn := func(amountTx string) finance.JournalRequestLine {
		return finance.JournalRequestLine{
			Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideCredit, AmountTx: amount(amountTx),
			Fields: finance.JournalLineFields{Account: "account_mappings.PPN_OUT"},
		}
	}

	// Two lines of PPN Keluaran, which is not mapped: one violation, first, and no
	// JOURNAL_UNBALANCED for a journal whose Account is unknown. The line after them keeps its
	// own index.
	req := b.salaryJournal()
	req.Date = time.Date(2025, time.December, 31, 0, 0, 0, 0, time.UTC)
	req.Lines = []finance.JournalRequestLine{
		{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: amount("1110")},
		ppn("55"), ppn("55"),
		{AccountID: uuid.New(), Side: finance.JournalSideCredit, AmountTx: amount("900")},
	}
	if got, want := rejection(b.submit(t, draftDocument(req, finance.AccountMappingARTrade))), "account_mappings.PPN_OUT ACCOUNT_MAPPING_MISSING, journal_date FISCAL_PERIOD_CLOSED, lines.3.account_id ACCOUNT_NOT_POSTABLE"; got != want {
		t.Errorf("rejection = %q, want %q", got, want)
	}

	// Piutang Usaha named through its mapping is still closed to a document not registered for
	// it (ADR 0013).
	collection := b.salaryJournal()
	collection.Lines[0].AccountID = b.Cash.ID
	collection.Lines[1] = finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideCredit, AmountTx: amount("1500000.5")}
	if got, want := rejection(b.submit(t, draftDocument(collection))), "account_mappings.AR_TRADE CONTROL_ACCOUNT"; got != want {
		t.Errorf("unregistered document through AR_TRADE = %q, want %q", got, want)
	}
}
