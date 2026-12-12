package finance

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

type ProfitAndLossFilter struct {
	Range ReportRange
	// CostCenterID keeps only the lines of one Cost Center.
	CostCenterID *uuid.UUID
	// Compare adds the same range one year earlier.
	Compare bool
}

type ProfitAndLossRowKind string

const (
	ProfitAndLossReportLine ProfitAndLossRowKind = "REPORT_LINE"
	// ProfitAndLossUnmapped sums the Accounts of one type that have no Report Line yet.
	ProfitAndLossUnmapped ProfitAndLossRowKind = "UNMAPPED"
	ProfitAndLossSubtotal ProfitAndLossRowKind = "SUBTOTAL"
)

// ReportAmounts is a figure for the range and, when compared, for the year before. Revenue
// is positive on the Kredit side, Expense on the Debit side, and a subtotal when it is a
// profit.
type ReportAmounts struct {
	Amount      decimal.Decimal
	Comparative decimal.Decimal
}

func (a ReportAmounts) isZero() bool { return a.Amount.IsZero() && a.Comparative.IsZero() }

type ProfitAndLossAccount struct {
	Account AccountRef
	ReportAmounts
}

type ProfitAndLossRow struct {
	Kind  ProfitAndLossRowKind
	Code  string
	Label string
	ReportAmounts
	// Accounts are the Akun Detail of a Report Line or Unmapped row, ordered by code.
	Accounts []ProfitAndLossAccount
}

type ProfitAndLoss struct {
	Currency Currency
	Range    ReportRange
	// Comparative is the range one year earlier, nil unless compared.
	Comparative *ReportRange
	CostCenter  *core.CostCenterRef
	Rows        []ProfitAndLossRow
	// HasUnmapped says an Unmapped row is in Rows: some figures sit on no Report Line.
	HasUnmapped bool
}

// profitAndLossStep is one row of the Laba Rugi by function. A subtotal is the running
// profit of every row above it, so Laba (Rugi) Bersih is all Revenue less all Expense.
type profitAndLossStep struct {
	kind ProfitAndLossRowKind
	code string
	// label of a subtotal or Unmapped row; a Report Line takes its catalog label.
	label string
	// accountType of an Unmapped row.
	accountType AccountType
}

var profitAndLossLayout = []profitAndLossStep{
	{kind: ProfitAndLossReportLine, code: "REVENUE"},
	{kind: ProfitAndLossReportLine, code: "COST_OF_REVENUE"},
	{kind: ProfitAndLossSubtotal, code: "GROSS_PROFIT", label: "Laba (Rugi) Bruto"},
	{kind: ProfitAndLossReportLine, code: "SELLING_EXPENSES"},
	{kind: ProfitAndLossReportLine, code: "GENERAL_AND_ADMINISTRATIVE_EXPENSES"},
	{kind: ProfitAndLossSubtotal, code: "OPERATING_PROFIT", label: "Laba (Rugi) Usaha"},
	{kind: ProfitAndLossReportLine, code: "OTHER_INCOME"},
	{kind: ProfitAndLossReportLine, code: "OTHER_EXPENSES"},
	{kind: ProfitAndLossReportLine, code: "FINANCE_COSTS"},
	// Unclassified figures count like other income and expense: they are in the profit before
	// tax, so the bottom line never depends on whether every Account is mapped.
	{kind: ProfitAndLossUnmapped, code: "UNMAPPED_REVENUE", label: "Pendapatan belum dipetakan", accountType: AccountTypeRevenue},
	{kind: ProfitAndLossUnmapped, code: "UNMAPPED_EXPENSE", label: "Beban belum dipetakan", accountType: AccountTypeExpense},
	{kind: ProfitAndLossSubtotal, code: "PROFIT_BEFORE_TAX", label: "Laba (Rugi) Sebelum Pajak"},
	{kind: ProfitAndLossReportLine, code: "INCOME_TAX_EXPENSE"},
	{kind: ProfitAndLossSubtotal, code: "NET_PROFIT", label: "Laba (Rugi) Bersih"},
}

// oneYearEarlier moves a date back a year, clamping 29 February to 28 February.
func oneYearEarlier(d time.Time) time.Time {
	y, m, day := d.Date()
	if m == time.February && day == 29 {
		day = 28
	}
	return time.Date(y-1, m, day, 0, 0, 0, 0, d.Location())
}

func (s *service) ProfitAndLoss(ctx context.Context, filter ProfitAndLossFilter) (ProfitAndLoss, error) {
	fields := filter.Range.errors()
	report := ProfitAndLoss{Range: filter.Range}
	if filter.CostCenterID != nil {
		refs, err := s.core.CostCenterRefs(ctx, []uuid.UUID{*filter.CostCenterID})
		if err != nil {
			return ProfitAndLoss{}, fmt.Errorf("look up cost center: %w", err)
		}
		if ref, ok := refs[*filter.CostCenterID]; ok {
			report.CostCenter = &ref
		} else {
			fields = append(fields, core.FieldError{Field: "cost_center_id", Message: "Pusat Biaya tidak ditemukan"})
		}
	}
	if len(fields) > 0 {
		return ProfitAndLoss{}, &core.ValidationError{Fields: fields}
	}
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return ProfitAndLoss{}, err
	}
	report.Currency = currency

	params := store.ProfitAndLossTotalsParams{DateFrom: filter.Range.From, DateTo: filter.Range.To, CostCenterID: filter.CostCenterID}
	if filter.Compare {
		earlier := ReportRange{From: oneYearEarlier(filter.Range.From), To: oneYearEarlier(filter.Range.To)}
		report.Comparative = &earlier
		params.CompareFrom, params.CompareTo = &earlier.From, &earlier.To
	}
	rows, err := s.q.ProfitAndLossTotals(ctx, params)
	if err != nil {
		return ProfitAndLoss{}, fmt.Errorf("sum profit and loss: %w", err)
	}

	// Accounts by the code of the row they belong to: a Report Line, or an Unmapped row.
	byRow := map[string][]ProfitAndLossAccount{}
	for _, row := range rows {
		current, errCurrent := decimal.NewFromString(row.Current)
		comparative, errComparative := decimal.NewFromString(row.Comparative)
		if err := errors.Join(errCurrent, errComparative); err != nil {
			return ProfitAndLoss{}, fmt.Errorf("read profit and loss of account %s: %w", row.Code, err)
		}
		accountType := AccountType(row.AccountType)
		if accountType == AccountTypeRevenue {
			current, comparative = current.Neg(), comparative.Neg()
		}
		code := "UNMAPPED_" + row.AccountType
		if row.ReportLine != nil {
			code = *row.ReportLine
		}
		byRow[code] = append(byRow[code], ProfitAndLossAccount{
			Account:       AccountRef{ID: row.ID, Code: row.Code, Name: row.Name},
			ReportAmounts: ReportAmounts{Amount: current, Comparative: comparative},
		})
	}

	profit := ReportAmounts{Amount: decimal.Zero, Comparative: decimal.Zero}
	for _, step := range profitAndLossLayout {
		if step.kind == ProfitAndLossSubtotal {
			report.Rows = append(report.Rows, ProfitAndLossRow{Kind: step.kind, Code: step.code, Label: step.label, ReportAmounts: profit})
			continue
		}
		row := ProfitAndLossRow{Kind: step.kind, Code: step.code, Label: step.label, Accounts: byRow[step.code]}
		accountType := step.accountType
		if step.kind == ProfitAndLossReportLine {
			line, _ := reportLineOf(ReportLineCode(step.code))
			row.Label, accountType = line.Label, line.AccountType
		}
		row.ReportAmounts = ReportAmounts{Amount: decimal.Zero, Comparative: decimal.Zero}
		for _, a := range row.Accounts {
			row.Amount, row.Comparative = row.Amount.Add(a.Amount), row.Comparative.Add(a.Comparative)
		}
		// Rows and Accounts that are zero in every column are not reported.
		if row.isZero() && len(row.Accounts) == 0 {
			continue
		}
		if accountType == AccountTypeRevenue {
			profit.Amount, profit.Comparative = profit.Amount.Add(row.Amount), profit.Comparative.Add(row.Comparative)
		} else {
			profit.Amount, profit.Comparative = profit.Amount.Sub(row.Amount), profit.Comparative.Sub(row.Comparative)
		}
		report.HasUnmapped = report.HasUnmapped || step.kind == ProfitAndLossUnmapped
		report.Rows = append(report.Rows, row)
	}
	return report, nil
}
