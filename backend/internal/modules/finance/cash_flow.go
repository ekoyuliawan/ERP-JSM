package finance

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// CashFlowLine names one line of the Laporan Arus Kas that cash comes from or goes to.
type CashFlowLine string

// The lines a module may register its Source Document on (SourceDocument.CashFlowLine): a
// document of money from Customers or to Vendors counts there whole, whatever its other Accounts.
const (
	CashFlowFromCustomers CashFlowLine = "FROM_CUSTOMERS"
	CashFlowToVendors     CashFlowLine = "TO_VENDORS"
)

const (
	cashFlowOperatingExpenses CashFlowLine = "OPERATING_EXPENSES"
	cashFlowTaxes             CashFlowLine = "TAXES"
	cashFlowInterest          CashFlowLine = "INTEREST"
	cashFlowOtherOperating    CashFlowLine = "OTHER_OPERATING"
	cashFlowFixedAssets       CashFlowLine = "FIXED_ASSETS"
	cashFlowInvestments       CashFlowLine = "LONG_TERM_INVESTMENTS"
	cashFlowLoans             CashFlowLine = "LOANS"
	cashFlowCapital           CashFlowLine = "CAPITAL"
	cashFlowDividends         CashFlowLine = "DIVIDENDS"
	// cashFlowUnmapped holds the Accounts without a Report Line.
	cashFlowUnmapped CashFlowLine = "UNMAPPED"
	// cashFlowOpeningBalance holds the Account mapped to OPENING_BALANCE_EQUITY: cash that was
	// there before the books began, which no activity brought in.
	cashFlowOpeningBalance CashFlowLine = "OPENING_BALANCE"
)

// cashReportLine is the Report Line whose Accounts are cash, so the statement ends on the
// Neraca's own figure.
const cashReportLine ReportLineCode = "CASH_AND_CASH_EQUIVALENTS"

type CashFlowRowKind string

const (
	// CashFlowHeading opens an activity and carries no figures.
	CashFlowHeading  CashFlowRowKind = "HEADING"
	CashFlowRowLine  CashFlowRowKind = "LINE"
	CashFlowUnmapped CashFlowRowKind = "UNMAPPED"
	CashFlowSubtotal CashFlowRowKind = "SUBTOTAL"
	// CashFlowTotal is Saldo akhir kas.
	CashFlowTotal CashFlowRowKind = "TOTAL"
)

type CashFlowFilter struct {
	Range ReportRange
	// Compare adds the same range one year earlier.
	Compare bool
}

// CashFlowRow is one row of the Laporan Arus Kas. Cash coming in is positive, going out negative.
type CashFlowRow struct {
	Kind  CashFlowRowKind
	Code  string
	Label string
	ReportAmounts
	// Accounts are the counterpart Akun Detail that make up a line or the Unmapped row, ordered
	// by code.
	Accounts []ReportAccount
}

type CashFlow struct {
	Currency Currency
	Range    ReportRange
	// Comparative is the range one year earlier, nil unless compared.
	Comparative *ReportRange
	Rows        []CashFlowRow
	// HasUnmapped says an Unmapped row is in Rows: some cash sits on no activity.
	HasUnmapped bool
}

type cashFlowLineSpec struct {
	line  CashFlowLine
	label string
	// reportLines are the counterpart Report Lines that count on this line.
	reportLines []ReportLineCode
}

type cashFlowActivity struct {
	code, heading, subtotalCode, subtotalLabel string
	lines                                      []cashFlowLineSpec
}

// cashFlowActivities is the statement in display order. Every Report Line but cash is on exactly
// one line, which TestEveryReportLineHasExactlyOneCashFlowLine holds.
var cashFlowActivities = []cashFlowActivity{
	{
		code: "OPERATING", heading: "Arus Kas dari Aktivitas Operasi",
		subtotalCode: "NET_OPERATING", subtotalLabel: "Kas bersih dari aktivitas operasi",
		lines: []cashFlowLineSpec{
			{CashFlowFromCustomers, "Penerimaan dari pelanggan", []ReportLineCode{"TRADE_RECEIVABLES", "REVENUE", "UNEARNED_REVENUE"}},
			{CashFlowToVendors, "Pembayaran kepada vendor", []ReportLineCode{"TRADE_PAYABLES", "COST_OF_REVENUE", "INVENTORIES"}},
			{cashFlowOperatingExpenses, "Pembayaran beban usaha dan karyawan", []ReportLineCode{
				"EMPLOYEE_BENEFIT_LIABILITIES", "SELLING_EXPENSES", "GENERAL_AND_ADMINISTRATIVE_EXPENSES", "ACCRUED_EXPENSES", "PREPAID_EXPENSES",
			}},
			{cashFlowTaxes, "Pajak", []ReportLineCode{
				"TAXES_PAYABLE", "PREPAID_TAXES", "INCOME_TAX_EXPENSE", "DEFERRED_TAX_ASSETS", "DEFERRED_TAX_LIABILITIES",
			}},
			{cashFlowInterest, "Pembayaran bunga", []ReportLineCode{"FINANCE_COSTS"}},
			{cashFlowOtherOperating, "Penerimaan dan pembayaran operasi lain", []ReportLineCode{
				"OTHER_INCOME", "OTHER_EXPENSES", "OTHER_RECEIVABLES", "OTHER_CURRENT_ASSETS", "OTHER_PAYABLES", "OTHER_CURRENT_LIABILITIES",
			}},
		},
	},
	{
		code: "INVESTING", heading: "Arus Kas dari Aktivitas Investasi",
		subtotalCode: "NET_INVESTING", subtotalLabel: "Kas bersih dari aktivitas investasi",
		lines: []cashFlowLineSpec{
			{cashFlowFixedAssets, "Aset tetap dan aset lain", []ReportLineCode{"PROPERTY_AND_EQUIPMENT", "INTANGIBLE_ASSETS", "INVESTMENT_PROPERTY"}},
			{cashFlowInvestments, "Investasi jangka panjang", []ReportLineCode{"LONG_TERM_INVESTMENTS", "OTHER_NON_CURRENT_ASSETS"}},
		},
	},
	{
		code: "FINANCING", heading: "Arus Kas dari Aktivitas Pendanaan",
		subtotalCode: "NET_FINANCING", subtotalLabel: "Kas bersih dari aktivitas pendanaan",
		lines: []cashFlowLineSpec{
			{cashFlowLoans, "Pinjaman", []ReportLineCode{"SHORT_TERM_LOANS", "LONG_TERM_LOANS", "OTHER_NON_CURRENT_LIABILITIES"}},
			{cashFlowCapital, "Setoran modal", []ReportLineCode{"SHARE_CAPITAL", "ADDITIONAL_PAID_IN_CAPITAL", "OTHER_EQUITY"}},
			{cashFlowDividends, "Dividen dan saldo laba", []ReportLineCode{"RETAINED_EARNINGS"}},
		},
	},
}

// cashFlowClassifier decides the line a counterpart journal line counts on.
type cashFlowClassifier struct {
	bySource     map[JournalSourceType]CashFlowLine
	byReportLine map[ReportLineCode]CashFlowLine
	// openingBalance is the Account mapped to OPENING_BALANCE_EQUITY, uuid.Nil while none is.
	openingBalance uuid.UUID
}

// hasOpeningLine says the line's Journal Entry has a line on the opening balance Account.
func (c cashFlowClassifier) lineOf(source JournalSourceType, hasOpeningLine bool, account uuid.UUID, reportLine *string) CashFlowLine {
	if line, ok := c.bySource[source]; ok {
		return line
	}
	// A Jurnal Umum of opening balances may carry them all at once, so its equipment or loan is not
	// read as bought or borrowed for cash.
	if account == c.openingBalance || (hasOpeningLine && source == JournalSourceManualJournal) {
		return cashFlowOpeningBalance
	}
	if reportLine != nil {
		if line, ok := c.byReportLine[ReportLineCode(*reportLine)]; ok {
			return line
		}
	}
	return cashFlowUnmapped
}

func (s *service) cashFlowClassifierOf(ctx context.Context, q *store.Queries) (cashFlowClassifier, error) {
	c := cashFlowClassifier{bySource: map[JournalSourceType]CashFlowLine{}, byReportLine: map[ReportLineCode]CashFlowLine{}}
	for _, d := range s.documents {
		if d.CashFlowLine != "" {
			c.bySource[d.Type] = d.CashFlowLine
		}
	}
	for _, activity := range cashFlowActivities {
		for _, line := range activity.lines {
			for _, code := range line.reportLines {
				c.byReportLine[code] = line.line
			}
		}
	}
	mapped, err := q.MappedAccount(ctx, string(AccountMappingOpeningBalanceEquity))
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return cashFlowClassifier{}, fmt.Errorf("find opening balance account: %w", err)
	default:
		c.openingBalance = mapped.ID
	}
	return c, nil
}

func (s *service) CashFlow(ctx context.Context, filter CashFlowFilter) (CashFlow, error) {
	if fields := filter.Range.errors(); len(fields) > 0 {
		return CashFlow{}, &core.ValidationError{Fields: fields}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return CashFlow{}, err
	}
	return inSnapshot(ctx, s, func(q *store.Queries) (CashFlow, error) {
		classifier, err := s.cashFlowClassifierOf(ctx, q)
		if err != nil {
			return CashFlow{}, err
		}
		return cashFlowOf(ctx, q, classifier, currency, filter)
	})
}

func cashFlowOf(ctx context.Context, q *store.Queries, classifier cashFlowClassifier, currency Currency, filter CashFlowFilter) (CashFlow, error) {
	report := CashFlow{Currency: currency, Range: filter.Range}
	totals := store.CashFlowTotalsParams{DateFrom: filter.Range.From, DateTo: filter.Range.To, CashLine: string(cashReportLine)}
	balances := store.CashBalancesParams{DateFrom: filter.Range.From, DateTo: filter.Range.To, CashLine: string(cashReportLine)}
	if filter.Compare {
		earlier := ReportRange{From: oneYearEarlier(filter.Range.From), To: oneYearEarlier(filter.Range.To)}
		report.Comparative = &earlier
		totals.CompareFrom, totals.CompareTo = &earlier.From, &earlier.To
		balances.CompareFrom, balances.CompareTo = &earlier.From, &earlier.To
	}
	if classifier.openingBalance != uuid.Nil {
		totals.OpeningAccountID = &classifier.openingBalance
	}
	rows, err := q.CashFlowTotals(ctx, totals)
	if err != nil {
		return CashFlow{}, fmt.Errorf("sum cash flow: %w", err)
	}
	cash, err := q.CashBalances(ctx, balances)
	if err != nil {
		return CashFlow{}, fmt.Errorf("sum cash balances: %w", err)
	}

	current, comparative := newBalanceColumn(), newBalanceColumn()
	for _, row := range rows {
		line := string(classifier.lineOf(JournalSourceType(row.SourceType), row.HasOpeningLine, row.ID, row.ReportLine))
		ref := AccountRef{ID: row.ID, Code: row.Code, Name: row.Name}
		current.add(line, ref, row.Current)
		comparative.add(line, ref, row.Comparative)
	}

	zero := ReportAmounts{Amount: decimal.Zero, Comparative: decimal.Zero}
	change := zero
	// line is the row of line with its Accounts, and whether it has any figure to report.
	line := func(kind CashFlowRowKind, code CashFlowLine, label string) (CashFlowRow, bool) {
		row := CashFlowRow{Kind: kind, Code: string(code), Label: label, ReportAmounts: zero}
		// An Account whose documents cancel out is left out.
		row.Accounts = slices.DeleteFunc(accountsOfRow(row.Code, current, comparative), func(a ReportAccount) bool { return a.isZero() })
		for _, a := range row.Accounts {
			row.ReportAmounts = row.add(a.ReportAmounts)
		}
		return row, !row.isZero()
	}
	for _, activity := range cashFlowActivities {
		report.Rows = append(report.Rows, CashFlowRow{Kind: CashFlowHeading, Code: activity.code, Label: activity.heading})
		net := zero
		for _, spec := range activity.lines {
			if row, ok := line(CashFlowRowLine, spec.line, spec.label); ok {
				report.Rows = append(report.Rows, row)
				net = net.add(row.ReportAmounts)
			}
		}
		report.Rows = append(report.Rows, CashFlowRow{Kind: CashFlowSubtotal, Code: activity.subtotalCode, Label: activity.subtotalLabel, ReportAmounts: net})
		change = change.add(net)
	}
	if row, ok := line(CashFlowUnmapped, cashFlowUnmapped, "Belum dipetakan"); ok {
		report.Rows = append(report.Rows, row)
		report.HasUnmapped = true
		change = change.add(row.ReportAmounts)
	}
	if row, ok := line(CashFlowRowLine, cashFlowOpeningBalance, "Saldo awal (mulai memakai aplikasi)"); ok {
		report.Rows = append(report.Rows, row)
		change = change.add(row.ReportAmounts)
	}
	report.Rows = append(report.Rows,
		CashFlowRow{Kind: CashFlowSubtotal, Code: "NET_CHANGE", Label: "Kenaikan (penurunan) kas", ReportAmounts: change},
		CashFlowRow{Kind: CashFlowSubtotal, Code: "OPENING_CASH", Label: "Saldo awal kas", ReportAmounts: ReportAmounts{Amount: cash.Opening, Comparative: cash.CompareOpening}},
		CashFlowRow{Kind: CashFlowTotal, Code: "CLOSING_CASH", Label: "Saldo akhir kas", ReportAmounts: ReportAmounts{Amount: cash.Closing, Comparative: cash.CompareClosing}},
	)
	return report, nil
}
