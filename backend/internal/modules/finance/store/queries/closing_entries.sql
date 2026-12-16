-- name: ClosingYearOfPeriod :one
-- The Fiscal Year whose last period is fiscal_period_id; no row for any other period.
SELECT y.id, y.name, y.end_date
FROM fin_fiscal_periods p
JOIN fin_fiscal_years y ON y.id = p.fiscal_year_id
WHERE p.id = @fiscal_period_id AND p.end_date = y.end_date;

-- name: ClosingBalances :many
-- Per Revenue or Expense Account and Cost Center: its signed balance (Debit positive) up to
-- day, Closing Entries included, so what an earlier one closed is no longer there.
SELECT l.account_id, l.cost_center_id,
       sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)::numeric AS balance
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
JOIN fin_accounts a ON a.id = l.account_id
WHERE e.entry_date <= @day AND a.account_type IN ('REVENUE', 'EXPENSE')
GROUP BY l.account_id, a.code, l.cost_center_id
HAVING sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END) <> 0
ORDER BY lower(a.code), l.cost_center_id NULLS LAST;

-- name: InsertClosingEntry :exec
INSERT INTO fin_closing_entries (id, number, fiscal_year_id, entry_date, journal_entry_id, created_at, created_by_user_id)
VALUES (@id, @number, @fiscal_year_id, @entry_date, @journal_entry_id, @now, @by);

-- name: ListClosingEntriesOfYears :many
SELECT fiscal_year_id, number
FROM fin_closing_entries
WHERE fiscal_year_id = ANY(@fiscal_year_ids::uuid[])
ORDER BY created_at, number;
