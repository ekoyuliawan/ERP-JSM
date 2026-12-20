package finance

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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type BalanceSheetFilter struct {
	AsOf time.Time
	// Compare adds the Neraca on the last day of the Fiscal Year before.
	Compare bool
}

type BalanceSheetRowKind string

const (
	// BalanceSheetHeading opens a group (Aset Lancar, Ekuitas, …) and carries no figures.
	BalanceSheetHeading    BalanceSheetRowKind = "HEADING"
	BalanceSheetReportLine BalanceSheetRowKind = "REPORT_LINE"
	// BalanceSheetUnmapped sums the Accounts of one type that have no Report Line yet.
	BalanceSheetUnmapped BalanceSheetRowKind = "UNMAPPED"
	// BalanceSheetCurrentYearProfit is Laba Tahun Berjalan: the Fiscal Year's profit so far.
	BalanceSheetCurrentYearProfit BalanceSheetRowKind = "CURRENT_YEAR_PROFIT"
	// BalanceSheetCustomerCredit is Kredit pelanggan: the Kredit Pelanggan Customers hold, shown as a
	// liability beside the receivables they owe, with no Journal Entry (ADR 0016). It is no Report Line:
	// clients cannot map Accounts to it.
	BalanceSheetCustomerCredit BalanceSheetRowKind = "CUSTOMER_CREDIT"
	// BalanceSheetSubtotal sums the rows of its group.
	BalanceSheetSubtotal BalanceSheetRowKind = "SUBTOTAL"
	// BalanceSheetTotal is Total Aset or Total Liabilitas dan Ekuitas.
	BalanceSheetTotal BalanceSheetRowKind = "TOTAL"
)

// BalanceSheetRow is one row of the Neraca. Assets are positive on the Debit side,
// Liabilities and Equity on the Kredit side. The Accounts of a Customer Credit row are none.
type BalanceSheetRow struct {
	Kind  BalanceSheetRowKind
	Code  string
	Label string
	ReportAmounts
	// Accounts are the Akun Detail of a Report Line or Unmapped row, ordered by code.
	Accounts []ReportAccount
}

type BalanceSheet struct {
	Currency Currency
	AsOf     time.Time
	// FiscalYearStart is the first day of the Fiscal Year holding AsOf.
	FiscalYearStart time.Time
	// ComparativeAsOf is the last day of the Fiscal Year before, nil unless compared and
	// there is one.
	ComparativeAsOf *time.Time
	Rows            []BalanceSheetRow
	// HasUnmapped says an Unmapped row is in Rows: some figures sit on no Report Line.
	HasUnmapped bool
}

// AccountMappingMissingError refuses what needs an Account Mapping no one has made yet.
type AccountMappingMissingError struct {
	Code AccountMappingCode
}

func (e *AccountMappingMissingError) Error() string {
	return fmt.Sprintf("Pemetaan Akun %s belum ditunjuk; tunjuk Akunnya di halaman Pemetaan Akun", e.Code)
}

// retainedEarningsLine is Saldo laba. The Account mapped to RETAINED_EARNINGS must sit on it
// (see accountMappingCodes), so the profit not yet closed is shown under that Account.
const retainedEarningsLine ReportLineCode = "RETAINED_EARNINGS"

// customerCreditCode is the code of the Kredit pelanggan row.
const customerCreditCode = "CUSTOMER_CREDIT"

type balanceSheetStep struct {
	kind  BalanceSheetRowKind
	code  string
	label string
	// accountType of an Unmapped row.
	accountType AccountType
}

// balanceSheetLayout is the Neraca in display order: each group is its heading, its Report
// Lines in catalog order and its subtotal. Laba Tahun Berjalan follows Saldo laba.
var balanceSheetLayout = func() []balanceSheetStep {
	group := func(g ReportLineGroup, heading, subtotalCode, subtotalLabel string, after ...balanceSheetStep) []balanceSheetStep {
		steps := []balanceSheetStep{{kind: BalanceSheetHeading, code: string(g), label: heading}}
		for _, line := range reportLines {
			if line.Group != g {
				continue
			}
			steps = append(steps, balanceSheetStep{kind: BalanceSheetReportLine, code: string(line.Code), label: line.Label})
			if line.Code == retainedEarningsLine {
				steps = append(steps, balanceSheetStep{kind: BalanceSheetCurrentYearProfit, code: "CURRENT_YEAR_PROFIT", label: "Laba Tahun Berjalan"})
			}
		}
		steps = append(steps, after...)
		return append(steps, balanceSheetStep{kind: BalanceSheetSubtotal, code: subtotalCode, label: subtotalLabel})
	}
	unmapped := func(t AccountType, label string) balanceSheetStep {
		return balanceSheetStep{kind: BalanceSheetUnmapped, code: unmappedCode(t), label: label, accountType: t}
	}
	total := func(code, label string) balanceSheetStep {
		return balanceSheetStep{kind: BalanceSheetTotal, code: code, label: label}
	}
	return slices.Concat(
		group(ReportLineGroupCurrentAsset, "Aset Lancar", "TOTAL_CURRENT_ASSETS", "Jumlah Aset Lancar"),
		group(ReportLineGroupNonCurrentAsset, "Aset Tidak Lancar", "TOTAL_NON_CURRENT_ASSETS", "Jumlah Aset Tidak Lancar"),
		[]balanceSheetStep{unmapped(AccountTypeAsset, "Aset belum dipetakan"), total("TOTAL_ASSETS", "Total Aset")},
		group(ReportLineGroupCurrentLiability, "Liabilitas Jangka Pendek", "TOTAL_CURRENT_LIABILITIES", "Jumlah Liabilitas Jangka Pendek",
			balanceSheetStep{kind: BalanceSheetCustomerCredit, code: customerCreditCode, label: "Kredit pelanggan"}),
		group(ReportLineGroupNonCurrentLiability, "Liabilitas Jangka Panjang", "TOTAL_NON_CURRENT_LIABILITIES", "Jumlah Liabilitas Jangka Panjang"),
		[]balanceSheetStep{unmapped(AccountTypeLiability, "Liabilitas belum dipetakan")},
		group(ReportLineGroupEquity, "Ekuitas", "TOTAL_EQUITY", "Jumlah Ekuitas", unmapped(AccountTypeEquity, "Ekuitas belum dipetakan")),
		[]balanceSheetStep{total("TOTAL_LIABILITIES_AND_EQUITY", "Total Liabilitas dan Ekuitas")},
	)
}()

// balanceColumn is one column of the Neraca: each Account's balance by the row it sits in,
// the Fiscal Year's profit so far, and the Kredit Pelanggan Customers hold.
type balanceColumn struct {
	byRow             map[string]map[uuid.UUID]decimal.Decimal
	refs              map[uuid.UUID]AccountRef
	currentYearProfit decimal.Decimal
	customerCredit    decimal.Decimal
}

func newBalanceColumn() balanceColumn {
	return balanceColumn{
		byRow: map[string]map[uuid.UUID]decimal.Decimal{}, refs: map[uuid.UUID]AccountRef{},
		currentYearProfit: decimal.Zero, customerCredit: decimal.Zero,
	}
}

func (c balanceColumn) add(row string, ref AccountRef, amount decimal.Decimal) {
	if c.byRow[row] == nil {
		c.byRow[row] = map[uuid.UUID]decimal.Decimal{}
	}
	c.byRow[row][ref.ID] = c.byRow[row][ref.ID].Add(amount)
	c.refs[ref.ID] = ref
}

// balancesOn sums the books up to asOf in the Fiscal Year starting yearStart. The profit of
// earlier years not yet closed goes to the Retained Earnings Account, where the Jurnal
// Penutup will put it, so the Neraca is the same before and after closing. The Account of control, when
// there is one, is shown as what Customers owe, and what Customers hold as credit is the column's
// customerCredit (ADR 0016).
func balancesOn(ctx context.Context, q *store.Queries, asOf, yearStart time.Time, retained AccountRef, control *receivableControl) (balanceColumn, error) {
	rows, err := q.BalanceSheetTotals(ctx, store.BalanceSheetTotalsParams{
		YearStart: yearStart, AsOf: asOf, ClosingSourceType: string(JournalSourceClosingEntry),
	})
	if err != nil {
		return balanceColumn{}, fmt.Errorf("sum balance sheet: %w", err)
	}
	column := newBalanceColumn()
	unclosedProfit, ledger := decimal.Zero, decimal.Zero
	for _, row := range rows {
		before, inYear := row.BeforeYear, row.InYear
		accountType := AccountType(row.AccountType)
		switch accountType {
		case AccountTypeRevenue, AccountTypeExpense:
			// A profit is a Kredit balance.
			unclosedProfit = unclosedProfit.Sub(before)
			column.currentYearProfit = column.currentYearProfit.Sub(inYear)
			continue
		}
		balance := before.Add(inYear)
		if control != nil && row.ID == control.account.ID {
			ledger = balance
			continue
		}
		if balance.IsZero() {
			continue
		}
		if accountType != AccountTypeAsset {
			balance = balance.Neg()
		}
		code := unmappedCode(accountType)
		if row.ReportLine != nil {
			code = *row.ReportLine
		}
		column.add(code, AccountRef{ID: row.ID, Code: row.Code, Name: row.Name}, balance)
	}
	if !unclosedProfit.IsZero() {
		column.add(string(retainedEarningsLine), retained, unclosedProfit)
	}
	if control != nil {
		owed, credit, err := control.reclassify(asOf, ledger)
		if err != nil {
			return balanceColumn{}, err
		}
		if !owed.IsZero() {
			column.add(control.row, control.account, owed)
		}
		column.customerCredit = credit
	}
	return column, nil
}

func (s *service) BalanceSheet(ctx context.Context, filter BalanceSheetFilter) (BalanceSheet, error) {
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return BalanceSheet{}, err
	}
	return inSnapshotWith(ctx, s, func(q *store.Queries, tx pgx.Tx) (BalanceSheet, error) {
		receivables := func(asOf time.Time) ([]CustomerReceivable, error) { return s.receivables(ctx, tx, asOf) }
		return balanceSheetOf(ctx, q, receivables, currency, filter)
	})
}

// receivableControlOf is how the Neraca treats the Account mapped to AR_TRADE, nil while none is mapped:
// then no Document can post to it and there is nothing to reconcile.
func receivableControlOf(ctx context.Context, q *store.Queries, receivables func(asOf time.Time) ([]CustomerReceivable, error)) (*receivableControl, error) {
	mapped, err := q.MappedAccount(ctx, string(AccountMappingARTrade))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("find receivables account: %w", err)
	}
	account, err := q.GetAccount(ctx, mapped.ID)
	if err != nil {
		return nil, fmt.Errorf("read receivables account: %w", err)
	}
	row := unmappedCode(AccountType(account.AccountType))
	if account.ReportLine != nil {
		row = *account.ReportLine
	}
	return &receivableControl{account: AccountRef{ID: mapped.ID, Code: mapped.Code, Name: mapped.Name}, row: row, receivables: receivables}, nil
}

func balanceSheetOf(ctx context.Context, q *store.Queries, receivables func(asOf time.Time) ([]CustomerReceivable, error), currency Currency, filter BalanceSheetFilter) (BalanceSheet, error) {
	year, err := q.FiscalYearOn(ctx, filter.AsOf)
	if errors.Is(err, pgx.ErrNoRows) {
		return BalanceSheet{}, &core.ValidationError{Fields: []core.FieldError{
			{Field: "as_of", Message: "tidak berada di Tahun Fiskal mana pun"},
		}}
	}
	if err != nil {
		return BalanceSheet{}, fmt.Errorf("find fiscal year of %s: %w", filter.AsOf.Format(time.DateOnly), err)
	}
	mapped, err := q.MappedAccount(ctx, string(AccountMappingRetainedEarnings))
	if errors.Is(err, pgx.ErrNoRows) {
		return BalanceSheet{}, &AccountMappingMissingError{Code: AccountMappingRetainedEarnings}
	}
	if err != nil {
		return BalanceSheet{}, fmt.Errorf("find retained earnings account: %w", err)
	}
	retained := AccountRef{ID: mapped.ID, Code: mapped.Code, Name: mapped.Name}
	control, err := receivableControlOf(ctx, q, receivables)
	if err != nil {
		return BalanceSheet{}, err
	}
	report := BalanceSheet{Currency: currency, AsOf: filter.AsOf, FiscalYearStart: year.StartDate}

	current, err := balancesOn(ctx, q, filter.AsOf, year.StartDate, retained, control)
	if err != nil {
		return BalanceSheet{}, err
	}
	comparative := newBalanceColumn()
	if filter.Compare {
		before, err := q.FiscalYearBefore(ctx, year.StartDate)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return BalanceSheet{}, fmt.Errorf("find fiscal year before %s: %w", year.StartDate.Format(time.DateOnly), err)
		default:
			report.ComparativeAsOf = &before.EndDate
			if comparative, err = balancesOn(ctx, q, before.EndDate, before.StartDate, retained, control); err != nil {
				return BalanceSheet{}, err
			}
		}
	}

	zero := ReportAmounts{Amount: decimal.Zero, Comparative: decimal.Zero}
	group, side := zero, zero
	for _, step := range balanceSheetLayout {
		row := BalanceSheetRow{Kind: step.kind, Code: step.code, Label: step.label}
		switch step.kind {
		case BalanceSheetHeading:
			group = zero
		case BalanceSheetSubtotal:
			row.ReportAmounts = group
		case BalanceSheetTotal:
			row.ReportAmounts, side = side, zero
		case BalanceSheetCurrentYearProfit:
			row.ReportAmounts = ReportAmounts{Amount: current.currentYearProfit, Comparative: comparative.currentYearProfit}
			group, side = group.add(row.ReportAmounts), side.add(row.ReportAmounts)
		case BalanceSheetCustomerCredit:
			row.ReportAmounts = ReportAmounts{Amount: current.customerCredit, Comparative: comparative.customerCredit}
			// No Customer holding credit in either column, no row.
			if row.isZero() {
				continue
			}
			group, side = group.add(row.ReportAmounts), side.add(row.ReportAmounts)
		case BalanceSheetReportLine, BalanceSheetUnmapped:
			row.Accounts = accountsOfRow(step.code, current, comparative)
			row.ReportAmounts = zero
			for _, a := range row.Accounts {
				row.ReportAmounts = row.add(a.ReportAmounts)
			}
			// A Report Line zero in every column is not reported.
			if row.isZero() {
				continue
			}
			group, side = group.add(row.ReportAmounts), side.add(row.ReportAmounts)
			report.HasUnmapped = report.HasUnmapped || step.kind == BalanceSheetUnmapped
		}
		report.Rows = append(report.Rows, row)
	}
	return report, nil
}

// accountsOfRow lists the Accounts of one row in either column, ordered by code.
func accountsOfRow(code string, current, comparative balanceColumn) []ReportAccount {
	var accounts []ReportAccount
	seen := map[uuid.UUID]bool{}
	for _, column := range []balanceColumn{current, comparative} {
		for id := range column.byRow[code] {
			if seen[id] {
				continue
			}
			seen[id] = true
			accounts = append(accounts, ReportAccount{
				Account: column.refs[id],
				ReportAmounts: ReportAmounts{
					Amount:      current.byRow[code][id],
					Comparative: comparative.byRow[code][id],
				},
			})
		}
	}
	slices.SortFunc(accounts, func(a, b ReportAccount) int {
		return cmp.Compare(strings.ToLower(a.Account.Code), strings.ToLower(b.Account.Code))
	})
	return accounts
}
