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
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// books is a provisioned IDR Instance with Fiscal Year 2026 and the Accounts 1101 Kas and
// 6101 Beban Gaji, seen through the Service interfaces other modules use.
type books struct {
	pool           *pgxpool.Pool
	core           core.Service
	finance        finance.Service
	sales          sales.Service
	by             uuid.UUID
	cash, salaries finance.Account
}

func newBooks(t *testing.T) books {
	t.Helper()
	ctx := context.Background()
	pool := testdb.New(t)
	modules := app.New(pool, time.Now)
	coreService := modules.Core
	const email, password = "admin@jsm.co.id", "correct horse battery staple"
	err := coreService.Provision(ctx, core.ProvisionInput{
		LegalName: "PT Jaya Sentosa Makmur", NPWP: "0123456789012345", BaseCurrencyCode: "IDR",
		AdminEmail: email, AdminPassword: password,
	})
	if err != nil {
		t.Fatalf("provision: %v", err)
	}
	session, err := coreService.Login(ctx, email, password)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	b := books{pool: pool, core: coreService, finance: modules.Finance, sales: modules.Sales, by: session.User.ID}
	b.cash = b.mustCreateAccount(t, finance.NewAccount{Code: "1101", Name: "Kas", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("CASH_AND_CASH_EQUIVALENTS")})
	b.salaries = b.mustCreateAccount(t, finance.NewAccount{Code: "6101", Name: "Beban Gaji", Type: finance.AccountTypeExpense, IsPostable: true, ReportLine: reportLine("GENERAL_AND_ADMINISTRATIVE_EXPENSES")})
	if _, err := b.finance.CreateFiscalYear(ctx, b.by, 2026); err != nil {
		t.Fatalf("create fiscal year 2026: %v", err)
	}
	return b
}

func (b books) mustCreateAccount(t *testing.T, in finance.NewAccount) finance.Account {
	t.Helper()
	a, err := b.finance.CreateAccount(context.Background(), b.by, in)
	if err != nil {
		t.Fatalf("create account %s: %v", in.Code, err)
	}
	return a
}

func amount(s string) decimal.Decimal {
	return decimal.RequireFromString(s)
}

// salaryJournal pays 1.500.000,50 of salaries in cash on 31 March 2026, numbered number.
func (b books) salaryJournal(number string) finance.PostJournalRequest {
	return finance.PostJournalRequest{
		JournalRequest: finance.JournalRequest{
			Date:         time.Date(2026, time.March, 31, 0, 0, 0, 0, time.UTC),
			CurrencyCode: "IDR",
			ExchangeRate: decimal.NewFromInt(1),
			Lines: []finance.JournalRequestLine{
				{AccountID: b.salaries.ID, Side: finance.JournalSideDebit, AmountTx: amount("1500000.50"), Memo: "Gaji Maret"},
				{AccountID: b.cash.ID, Side: finance.JournalSideCredit, AmountTx: amount("1500000.5")},
			},
		},
		SourceType:   finance.JournalSourceManualJournal,
		SourceID:     uuid.New(),
		SourceNumber: number,
		Description:  "Gaji Maret",
		By:           b.by,
	}
}

// posting is a Journal Entry written by PostJournal and the number it was posted under.
type posting struct {
	id     uuid.UUID
	number string
}

// postNumbered takes the next Manual Journal number for 31 March 2026 and posts the salary
// journal under it, all in tx.
func (b books) postNumbered(ctx context.Context, tx pgx.Tx) (posting, error) {
	number, err := b.core.NextDocumentNumber(ctx, tx, core.DocumentTypeManualJournal, time.Date(2026, time.March, 31, 0, 0, 0, 0, time.UTC))
	if err != nil {
		return posting{}, fmt.Errorf("next number: %w", err)
	}
	id, err := b.finance.PostJournal(ctx, tx, b.salaryJournal(number))
	return posting{id: id, number: number}, err
}

func TestAJournalEntryPostedInTheCallersTransactionGoesWithItsRollback(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	errCallerFailed := errors.New("the caller failed after posting")

	var undone posting
	err := pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		var err error
		if undone, err = b.postNumbered(ctx, tx); err != nil {
			return err
		}
		return errCallerFailed
	})
	if !errors.Is(err, errCallerFailed) {
		t.Fatalf("caller's transaction = %v, want it to fail after posting", err)
	}
	if undone.number != "JV/2026/03/0001" {
		t.Fatalf("rolled-back entry was numbered %q, want JV/2026/03/0001", undone.number)
	}
	if _, err := b.finance.JournalEntry(ctx, undone.id); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("rolled-back Journal Entry read = %v, want ErrJournalEntryNotFound", err)
	}

	var kept posting
	err = pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		var err error
		kept, err = b.postNumbered(ctx, tx)
		return err
	})
	if err != nil {
		t.Fatalf("post and commit: %v", err)
	}
	// The rolled-back post used up no number.
	stored, err := b.finance.JournalEntry(ctx, kept.id)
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
		t.Errorf("committed entry numbered %q, want JV/2026/03/0001 again", stored.SourceNumber)
	}
	if stored.Kind != finance.JournalEntryOriginal || stored.SourceType != finance.JournalSourceManualJournal ||
		stored.Description != "Gaji Maret" || stored.CreatedBy.ID != b.by {
		t.Errorf("stored entry = kind %s source %s %q by %s", stored.Kind, stored.SourceType, stored.Description, stored.CreatedBy.ID)
	}
}

func TestPostJournalRejectsWhatTheLedgerCannotHold(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)

	cases := []struct {
		name   string
		change func(*finance.PostJournalRequest)
		want   string
	}{
		{
			name:   "a currency other than the Base Currency",
			change: func(r *finance.PostJournalRequest) { r.CurrencyCode = "USD" },
			want:   "currency_code CURRENCY_NOT_SUPPORTED",
		},
		{
			name:   "the Base Currency at a rate other than 1",
			change: func(r *finance.PostJournalRequest) { r.ExchangeRate = amount("16250") },
			want:   "currency_code CURRENCY_NOT_SUPPORTED",
		},
		{
			name: "more decimals than the currency has",
			change: func(r *finance.PostJournalRequest) {
				r.Lines[0].AmountTx, r.Lines[1].AmountTx = amount("10.001"), amount("10.001")
			},
			want: "lines.0.amount_tx VALIDATION_FAILED, lines.1.amount_tx VALIDATION_FAILED",
		},
		{
			name:   "an amount that is not positive",
			change: func(r *finance.PostJournalRequest) { r.Lines[1].AmountTx = amount("-1500000.5") },
			want:   "lines.1.amount_tx VALIDATION_FAILED",
		},
		{
			name:   "a date outside every OPEN Fiscal Period",
			change: func(r *finance.PostJournalRequest) { r.Date = time.Date(2025, time.December, 31, 0, 0, 0, 0, time.UTC) },
			want:   "journal_date FISCAL_PERIOD_CLOSED",
		},
		{
			name:   "no official number of the source document",
			change: func(r *finance.PostJournalRequest) { r.SourceNumber = "" },
			want:   "source_number VALIDATION_FAILED",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := b.salaryJournal("JV/2026/03/0001")
			tc.change(&req)
			err := pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
				_, err := b.finance.PostJournal(ctx, tx, req)
				return err
			})
			if got := rejection(err); got != tc.want {
				t.Errorf("rejection = %q (%v), want %q", got, err, tc.want)
			}
		})
	}
}

// rejection renders why PostJournal refused, as "field CODE, ...".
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

// mustPost posts the salary journal as number and returns its Journal Entry's id.
func (b books) mustPost(t *testing.T, number string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	err := pgx.BeginFunc(context.Background(), b.pool, func(tx pgx.Tx) error {
		var err error
		id, err = b.finance.PostJournal(context.Background(), tx, b.salaryJournal(number))
		return err
	})
	if err != nil {
		t.Fatalf("post %s: %v", number, err)
	}
	return id
}

func (b books) reverse(id uuid.UUID, reason string) (uuid.UUID, error) {
	var reversal uuid.UUID
	err := pgx.BeginFunc(context.Background(), b.pool, func(tx pgx.Tx) error {
		var err error
		reversal, err = b.finance.ReverseJournal(context.Background(), tx, finance.ReverseJournalRequest{
			JournalEntryID: id, Date: time.Date(2026, time.April, 2, 0, 0, 0, 0, time.UTC), Reason: reason, By: b.by,
		})
		return err
	})
	return reversal, err
}

func TestAJournalEntryIsReversedOnceInTheCallersTransactionAndAReversalNever(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	original := b.mustPost(t, "JV/2026/03/0001")
	errCallerFailed := errors.New("the caller failed after reversing")

	// A reversal goes with its caller's rollback, leaving the entry free to reverse later.
	var undone uuid.UUID
	err := pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		var err error
		undone, err = b.finance.ReverseJournal(ctx, tx, finance.ReverseJournalRequest{
			JournalEntryID: original, Date: time.Date(2026, time.April, 1, 0, 0, 0, 0, time.UTC), Reason: "Batal", By: b.by,
		})
		if err != nil {
			return err
		}
		return errCallerFailed
	})
	if !errors.Is(err, errCallerFailed) {
		t.Fatalf("reverse then fail: %v, want the caller's error", err)
	}
	if _, err := b.finance.JournalEntry(ctx, undone); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("rolled-back reversal read back: %v, want ErrJournalEntryNotFound", err)
	}

	reversal, err := b.reverse(original, "Salah Akun")
	if err != nil {
		t.Fatalf("reverse: %v", err)
	}
	stored, err := b.finance.JournalEntry(ctx, reversal)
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

	if _, err := b.reverse(original, "Lagi"); !errors.Is(err, finance.ErrJournalEntryAlreadyReversed) {
		t.Errorf("reverse the original again: %v, want ErrJournalEntryAlreadyReversed", err)
	}
	if _, err := b.reverse(reversal, "Balik lagi"); !errors.Is(err, finance.ErrJournalEntryIsReversal) {
		t.Errorf("reverse the reversal: %v, want ErrJournalEntryIsReversal", err)
	}
	if _, err := b.reverse(uuid.New(), "Batal"); !errors.Is(err, finance.ErrJournalEntryNotFound) {
		t.Errorf("reverse no entry: %v, want ErrJournalEntryNotFound", err)
	}
}

func reportLine(code finance.ReportLineCode) *finance.ReportLineCode {
	return &code
}

// closingJournal is the salary journal as a Closing Entry would post it: both lines zero a
// balance.
func (b books) closingJournal() finance.PostJournalRequest {
	req := b.salaryJournal("JP/2026/01")
	req.SourceType = finance.JournalSourceClosingEntry
	for i, l := range req.Lines {
		req.Lines[i] = finance.AsClosingBalance(l)
	}
	return req
}

// post runs PostJournal in a transaction of its own.
func (b books) post(req finance.PostJournalRequest) error {
	ctx := context.Background()
	return pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		_, err := b.finance.PostJournal(ctx, tx, req)
		return err
	})
}

func TestAClosingEntryMayNameWhatWasDeactivatedButStillObeysTheLedger(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	ops, err := b.core.CreateCostCenter(ctx, b.by, core.NewCostCenter{Code: "OPS", Name: "Operasional"})
	if err != nil {
		t.Fatalf("create cost center: %v", err)
	}
	if _, err := b.core.UpdateCostCenter(ctx, b.by, ops.ID, core.CostCenterChange{Name: ops.Name, IsActive: false, Version: int(ops.Version)}); err != nil {
		t.Fatalf("deactivate OPS: %v", err)
	}
	// Beban Gaji now wants a Cost Center and is retired.
	if _, err := b.finance.UpdateAccount(ctx, b.by, b.salaries.ID, finance.AccountChange{
		Code: "6101", Name: "Beban Gaji", Type: finance.AccountTypeExpense, IsPostable: true,
		IsCostCenterRequired: true, ReportLine: reportLine("GENERAL_AND_ADMINISTRATIVE_EXPENSES"), Version: int(b.salaries.Version),
	}); err != nil {
		t.Fatalf("retire 6101: %v", err)
	}
	header := b.mustCreateAccount(t, finance.NewAccount{Code: "6000", Name: "Beban", Type: finance.AccountTypeExpense})
	// Laba Ditahan asks for a Cost Center, which the counter line never carries.
	retained := b.mustCreateAccount(t, finance.NewAccount{
		Code: "3201", Name: "Laba Ditahan", Type: finance.AccountTypeEquity, IsPostable: true,
		IsCostCenterRequired: true, ReportLine: reportLine("RETAINED_EARNINGS"),
	})
	january := b.mustCloseJanuary(t)

	cases := []struct {
		name   string
		change func(*finance.PostJournalRequest)
		want   string
	}{
		{
			name:   "unbalanced",
			change: func(r *finance.PostJournalRequest) { r.Lines[1].AmountTx = amount("1") },
			want:   "lines JOURNAL_UNBALANCED",
		},
		{
			name:   "a header Account",
			change: func(r *finance.PostJournalRequest) { r.Lines[0].AccountID = header.ID },
			want:   "lines.0.account_id ACCOUNT_NOT_POSTABLE",
		},
		{
			name:   "a date in a CLOSED Fiscal Period",
			change: func(r *finance.PostJournalRequest) { r.Date = january },
			want:   "journal_date FISCAL_PERIOD_CLOSED",
		},
		{
			name: "only the closing lines are spared: an ordinary line on a retired Account is not",
			change: func(r *finance.PostJournalRequest) {
				r.Lines[0] = b.salaryJournal("").Lines[0]
			},
			want: "lines.0.account_id ACCOUNT_NOT_POSTABLE, lines.0.cost_center_id DIMENSION_REQUIRED",
		},
		{
			name: "the counter line needs an active Account",
			change: func(r *finance.PostJournalRequest) {
				r.Lines[0] = finance.AsClosingRetained(b.salaryJournal("").Lines[0])
			},
			want: "lines.0.account_id ACCOUNT_NOT_POSTABLE",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := b.closingJournal()
			tc.change(&req)
			if got := rejection(b.post(req)); got != tc.want {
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
		if err := b.post(req); err != nil {
			t.Errorf("post closing lines: %v, want posted", err)
		}
	})
}

// mustCloseJanuary closes January 2026 and returns a day in it.
func (b books) mustCloseJanuary(t *testing.T) time.Time {
	t.Helper()
	ctx := context.Background()
	years, err := b.finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v, %d years", err, len(years.Items))
	}
	january := years.Items[0].Periods[0]
	if _, err := b.finance.CloseFiscalPeriod(ctx, b.by, january.ID, int(january.Version)); err != nil {
		t.Fatalf("close January: %v", err)
	}
	return time.Date(2026, time.January, 15, 0, 0, 0, 0, time.UTC)
}

func TestTheWholeGeneralLedgerRunsItsBalanceAcrossBatches(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	for i := range 5 {
		b.mustPost(t, fmt.Sprintf("JV/2026/03/%04d", i+1))
	}
	finance.ReadLedgersInBatchesOf(t, 2)

	var got []string
	err := b.finance.GeneralLedgerAll(ctx, finance.GeneralLedgerFilter{
		AccountID: b.cash.ID,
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

func TestOnlyReceivablesDocumentsPostToTheControlAccount(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	receivables := b.mustCreateAccount(t, finance.NewAccount{Code: "1201", Name: "Piutang Usaha", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("TRADE_RECEIVABLES")})
	if _, err := b.finance.MapAccount(ctx, b.by, finance.AccountMappingARTrade, receivables.ID, 0); err != nil {
		t.Fatalf("map AR_TRADE: %v", err)
	}
	// Cash received against receivables: the journal a Manual Journal may not write.
	collection := func(source finance.JournalSourceType, number string) finance.PostJournalRequest {
		r := b.salaryJournal(number)
		r.SourceType = source
		r.Lines[0].AccountID, r.Lines[1].AccountID = b.cash.ID, receivables.ID
		return r
	}
	inTx := func(f func(tx pgx.Tx) error) error { return pgx.BeginFunc(ctx, b.pool, f) }

	cases := []struct {
		name string
		run  func(tx pgx.Tx) error
		want string
	}{
		{
			name: "a Manual Journal checked against it",
			run: func(tx pgx.Tx) error {
				return b.finance.CheckJournal(ctx, tx, finance.JournalSourceManualJournal, collection(finance.JournalSourceManualJournal, "").JournalRequest)
			},
			want: "lines.1.account_id CONTROL_ACCOUNT",
		},
		{
			name: "a Manual Journal posted to it",
			run: func(tx pgx.Tx) error {
				_, err := b.finance.PostJournal(ctx, tx, collection(finance.JournalSourceManualJournal, "JV/2026/03/0001"))
				return err
			},
			want: "lines.1.account_id CONTROL_ACCOUNT",
		},
		{
			// Only receivables documents are allowed; every other source is refused, so a
			// module added later cannot reach Piutang Usaha by default (ADR 0013).
			name: "a Closing Entry checked against it",
			run: func(tx pgx.Tx) error {
				return b.finance.CheckJournal(ctx, tx, finance.JournalSourceClosingEntry, collection(finance.JournalSourceClosingEntry, "").JournalRequest)
			},
			want: "lines.1.account_id CONTROL_ACCOUNT",
		},
		{
			name: "a Sales Invoice checked against it",
			run: func(tx pgx.Tx) error {
				return b.finance.CheckJournal(ctx, tx, finance.JournalSourceSalesInvoice, collection(finance.JournalSourceSalesInvoice, "").JournalRequest)
			},
			want: "not rejected: <nil>",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := rejection(inTx(tc.run)); got != tc.want {
				t.Errorf("got %s, want %s", got, tc.want)
			}
		})
	}

	// A receivables document posts, and its reversal mirrors what was valid then.
	var invoice uuid.UUID
	err := inTx(func(tx pgx.Tx) error {
		var err error
		invoice, err = b.finance.PostJournal(ctx, tx, collection(finance.JournalSourceSalesInvoice, "INV/2026/03/0001"))
		return err
	})
	if err != nil {
		t.Fatalf("post sales invoice: %v", err)
	}
	if _, err := b.reverse(invoice, "Faktur dibatalkan"); err != nil {
		t.Errorf("reverse sales invoice: %v", err)
	}
}

func TestCheckingAJournalWritesNothingAndHoldsItsFiscalPeriodUntilTheCallerEnds(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	years, err := b.finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v", err)
	}
	january := years.Items[0].Periods[0]
	req := b.salaryJournal("").JournalRequest
	req.Date = time.Date(2026, time.January, 31, 0, 0, 0, 0, time.UTC)

	tx, err := b.pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	t.Cleanup(func() { _ = tx.Rollback(ctx) })
	// The check writes nothing: the rows inserted, updated or deleted on the caller's
	// connection do not move across it. Read inside the transaction, as a rollback undoes
	// any write.
	before := rowsWritten(ctx, t, tx)
	if err := b.finance.CheckJournal(ctx, tx, finance.JournalSourceManualJournal, req); err != nil {
		t.Fatalf("check a valid journal: %v", err)
	}
	if written := rowsWritten(ctx, t, tx) - before; written != 0 {
		t.Errorf("checking a journal wrote %d rows, want none", written)
	}

	// While the caller's transaction is open, January cannot be closed under the journal
	// that passed: the close waits on it.
	waiting, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if _, err := b.finance.CloseFiscalPeriod(waiting, b.by, january.ID, int(january.Version)); err == nil {
		t.Fatal("January closed while a checked journal dated in it was still open")
	} else if waiting.Err() == nil {
		t.Fatalf("closing January failed instead of waiting: %v", err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatalf("roll back: %v", err)
	}

	if _, err := b.finance.CloseFiscalPeriod(ctx, b.by, january.ID, int(january.Version)); err != nil {
		t.Errorf("close January once the check is over: %v", err)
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
	receivables := b.mustCreateAccount(t, finance.NewAccount{Code: "1201", Name: "Piutang Usaha", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("TRADE_RECEIVABLES")})
	revenue := b.mustCreateAccount(t, finance.NewAccount{Code: "4101", Name: "Pendapatan Jasa", Type: finance.AccountTypeRevenue, IsPostable: true, ReportLine: reportLine("REVENUE")})
	if _, err := b.finance.MapAccount(ctx, b.by, finance.AccountMappingARTrade, receivables.ID, 0); err != nil {
		t.Fatalf("map AR_TRADE: %v", err)
	}
	customer, err := b.sales.CreateCustomer(ctx, b.by, sales.NewCustomer{Code: "SINAR", CustomerFields: sales.CustomerFields{
		Name: "PT Sinar Jaya", BillingAddress: "Jl. Merdeka 1, Jakarta", PaymentTermDays: 30,
	}})
	if err != nil {
		t.Fatalf("create customer: %v", err)
	}
	item, err := b.sales.CreateItem(ctx, b.by, sales.NewItem{
		Code: "JASA", Name: "Jasa Konsultasi", Unit: "Jam",
		ItemSalesSettingsInput: sales.ItemSalesSettingsInput{RevenueAccountID: revenue.ID},
	})
	if err != nil {
		t.Fatalf("create item: %v", err)
	}
	invoiceDate := time.Date(2026, time.January, 20, 0, 0, 0, 0, time.UTC)
	draft, err := b.sales.CreateSalesInvoice(ctx, b.by, sales.SalesInvoiceDraft{
		CustomerID: customer.ID, InvoiceDate: invoiceDate, DueDate: invoiceDate.AddDate(0, 0, 30),
		Lines: []sales.SalesInvoiceLineInput{{ItemID: item.ID, Description: "Konsultasi", Quantity: amount("2"), UnitPrice: amount("500000")}},
	})
	if err != nil {
		t.Fatalf("create sales invoice: %v", err)
	}
	if _, err := b.sales.SubmitSalesInvoice(ctx, b.by, draft.ID, int(draft.Version)); err != nil {
		t.Fatalf("submit sales invoice: %v", err)
	}

	years, err := b.finance.FiscalYears(ctx, core.Page{Number: 1, Size: 10})
	if err != nil || len(years.Items) != 1 {
		t.Fatalf("list fiscal years: %v", err)
	}
	january := years.Items[0].Periods[0]
	_, err = b.finance.CloseFiscalPeriod(ctx, b.by, january.ID, int(january.Version))
	pending, ok := errors.AsType[*finance.FiscalPeriodHasPendingDocumentsError](err)
	if !ok {
		t.Fatalf("close January = %v, want refused for its submitted Sales Invoice", err)
	}
	if want := (finance.PendingDocuments{DocumentType: finance.JournalSourceSalesInvoice, Count: 1}); !slices.Contains(pending.Documents, want) {
		t.Errorf("pending documents = %+v, want %+v", pending.Documents, want)
	}
}

func TestThePostingEngineNamesEachViolationByTheCallersOwnField(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	january := b.mustCloseJanuary(t)
	req := b.salaryJournal("").JournalRequest
	req.Date, req.DateField = january, "invoice_date"
	req.Lines[0].AccountID = uuid.New()
	req.Lines[0].Fields = finance.JournalLineFields{Account: "lines.2.revenue_account_id", CostCenter: "lines.2.cost_center_id"}

	err := pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		return b.finance.CheckJournal(ctx, tx, finance.JournalSourceSalesInvoice, req)
	})

	// The line without caller fields keeps the engine's own names.
	if got, want := rejection(err), "invoice_date FISCAL_PERIOD_CLOSED, lines.2.revenue_account_id ACCOUNT_NOT_POSTABLE"; got != want {
		t.Errorf("rejection = %q, want %q", got, want)
	}
}

// mapReceivables makes 1201 Piutang Usaha and maps AR_TRADE to it.
func (b books) mapReceivables(t *testing.T) finance.Account {
	t.Helper()
	receivables := b.mustCreateAccount(t, finance.NewAccount{Code: "1201", Name: "Piutang Usaha", Type: finance.AccountTypeAsset, IsPostable: true, ReportLine: reportLine("TRADE_RECEIVABLES")})
	if _, err := b.finance.MapAccount(context.Background(), b.by, finance.AccountMappingARTrade, receivables.ID, 0); err != nil {
		t.Fatalf("map AR_TRADE: %v", err)
	}
	return receivables
}

func TestALineNamingAnAccountMappingPostsToTheAccountMappedToIt(t *testing.T) {
	ctx := context.Background()
	b := newBooks(t)
	b.mapReceivables(t)
	req := b.salaryJournal("INV/2026/03/0001")
	req.SourceType = finance.JournalSourceSalesInvoice
	req.Lines[0] = finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: amount("1500000.5")}

	var id uuid.UUID
	err := pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
		var err error
		id, err = b.finance.PostJournal(ctx, tx, req)
		return err
	})
	if err != nil {
		t.Fatalf("post: %v", err)
	}
	entry, err := b.finance.JournalEntry(ctx, id)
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
	ctx := context.Background()
	b := newBooks(t)
	b.mapReceivables(t)
	ppn := func(amountTx string) finance.JournalRequestLine {
		return finance.JournalRequestLine{
			Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideCredit, AmountTx: amount(amountTx),
			Fields: finance.JournalLineFields{Account: "account_mappings.PPN_OUT"},
		}
	}
	check := func(source finance.JournalSourceType, req finance.JournalRequest) string {
		return rejection(pgx.BeginFunc(ctx, b.pool, func(tx pgx.Tx) error {
			return b.finance.CheckJournal(ctx, tx, source, req)
		}))
	}

	// Two lines of PPN Keluaran, which is not mapped: one violation, and no JOURNAL_UNBALANCED
	// for a journal whose Account is unknown. The line after them keeps its own index.
	req := b.salaryJournal("").JournalRequest
	req.Lines = []finance.JournalRequestLine{
		{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: amount("1110")},
		ppn("55"), ppn("55"),
		{AccountID: uuid.New(), Side: finance.JournalSideCredit, AmountTx: amount("900")},
	}
	if got, want := check(finance.JournalSourceSalesInvoice, req), "account_mappings.PPN_OUT ACCOUNT_MAPPING_MISSING, lines.3.account_id ACCOUNT_NOT_POSTABLE"; got != want {
		t.Errorf("rejection = %q, want %q", got, want)
	}

	// Piutang Usaha named through its mapping is still closed to a Manual Journal (ADR 0013).
	collection := b.salaryJournal("").JournalRequest
	collection.Lines[0].AccountID = b.cash.ID
	collection.Lines[1] = finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideCredit, AmountTx: amount("1500000.5")}
	if got, want := check(finance.JournalSourceManualJournal, collection), "account_mappings.AR_TRADE CONTROL_ACCOUNT"; got != want {
		t.Errorf("manual journal through AR_TRADE = %q, want %q", got, want)
	}
}
