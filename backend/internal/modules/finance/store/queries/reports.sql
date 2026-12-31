-- Reports read posted Journal Entry lines only: the ledger holds nothing else. A line's
-- signed amount is +amount_base on the Debit side and -amount_base on the Kredit side, so a
-- positive sum is a Debit balance.

-- name: ListLedgerAccountRefs :many
-- Every leaf, active or not: an inactive Account still has a ledger worth reading.
SELECT id, code, name
FROM fin_accounts
WHERE is_postable
ORDER BY lower(code);

-- name: GetLedgerAccountRef :one
SELECT id, code, name, is_postable
FROM fin_accounts
WHERE id = @id;

-- name: LedgerBalances :one
-- The opening balance (lines before date_from) and the movement in the range, with the
-- number of lines and the Debit and Kredit of the range.
SELECT coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date < @date_from), 0)::numeric AS opening,
       coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date >= @date_from), 0)::numeric AS movement,
       coalesce(sum(l.amount_base) FILTER (WHERE e.entry_date >= @date_from AND l.side = 'DEBIT'), 0)::numeric AS debit,
       coalesce(sum(l.amount_base) FILTER (WHERE e.entry_date >= @date_from AND l.side = 'CREDIT'), 0)::numeric AS credit,
       count(*) FILTER (WHERE e.entry_date >= @date_from) AS lines
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE l.account_id = @account_id
  AND e.entry_date <= @date_to
  AND (sqlc.narg(cost_center_id)::uuid IS NULL OR l.cost_center_id = sqlc.narg(cost_center_id));

-- name: ListLedgerLines :many
-- One page of the range's lines in posting order, each with the movement of the range up
-- to and including it. The window runs over the whole range before the page is cut, so the
-- running balance is right on every page.
WITH ranged AS (
    SELECT e.entry_date, e.created_at, e.id AS journal_entry_id, l.line_no,
           e.source_type, e.source_id, e.source_number, e.entry_kind, e.description,
           l.memo, l.cost_center_id, l.side, l.amount_base,
           sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
               OVER (ORDER BY e.entry_date, e.created_at, e.id, l.line_no
                     ROWS UNBOUNDED PRECEDING) AS movement_to_date
    FROM fin_journal_entry_lines l
    JOIN fin_journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = @account_id
      AND e.entry_date BETWEEN @date_from AND @date_to
      AND (sqlc.narg(cost_center_id)::uuid IS NULL OR l.cost_center_id = sqlc.narg(cost_center_id))
)
SELECT entry_date, source_type, source_id, source_number, entry_kind, description, memo,
       cost_center_id, side, amount_base AS amount, movement_to_date::numeric AS movement_to_date
FROM ranged
ORDER BY entry_date, created_at, journal_entry_id, line_no
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: TrialBalance :many
-- Per Account: the opening balance (signed) and the range's Debit and Kredit movements,
-- for every Account with lines up to date_to. Accounts whose opening is zero and that did
-- not move in the range are left out.
SELECT a.id, a.code, a.name, totals.opening::numeric AS opening, totals.debit::numeric AS debit,
       totals.credit::numeric AS credit
FROM (
    SELECT l.account_id,
           coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                        FILTER (WHERE e.entry_date < @date_from), 0) AS opening,
           coalesce(sum(l.amount_base) FILTER (WHERE e.entry_date >= @date_from AND l.side = 'DEBIT'), 0) AS debit,
           coalesce(sum(l.amount_base) FILTER (WHERE e.entry_date >= @date_from AND l.side = 'CREDIT'), 0) AS credit
    FROM fin_journal_entry_lines l
    JOIN fin_journal_entries e ON e.id = l.journal_entry_id
    WHERE e.entry_date <= @date_to
    GROUP BY l.account_id
) totals
JOIN fin_accounts a ON a.id = totals.account_id
WHERE totals.opening <> 0 OR totals.debit <> 0 OR totals.credit <> 0
ORDER BY lower(a.code);

-- name: ProfitAndLossTotals :many
-- Per Revenue or Expense Account: its signed sum (Debit positive) in the range and in the
-- comparative range, which is zero when there is none. Accounts that moved in neither are
-- left out.
SELECT a.id, a.code, a.name, a.account_type, a.report_line, totals.current::numeric AS current,
       totals.comparative::numeric AS comparative
FROM (
    SELECT l.account_id,
           coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                        FILTER (WHERE e.entry_date BETWEEN @date_from AND @date_to), 0) AS current,
           coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                        FILTER (WHERE e.entry_date BETWEEN sqlc.narg(compare_from) AND sqlc.narg(compare_to)), 0) AS comparative
    FROM fin_journal_entry_lines l
    JOIN fin_journal_entries e ON e.id = l.journal_entry_id
    WHERE (e.entry_date BETWEEN @date_from AND @date_to
           OR e.entry_date BETWEEN sqlc.narg(compare_from) AND sqlc.narg(compare_to))
      -- A Closing Entry only moves the year's profit to the RETAINED_EARNINGS Account.
      AND e.source_type <> @closing_source_type
      AND (sqlc.narg(cost_center_id)::uuid IS NULL OR l.cost_center_id = sqlc.narg(cost_center_id))
    GROUP BY l.account_id
) totals
JOIN fin_accounts a ON a.id = totals.account_id
WHERE a.account_type IN ('REVENUE', 'EXPENSE')
  AND (totals.current <> 0 OR totals.comparative <> 0)
ORDER BY lower(a.code);

-- name: BalanceSheetTotals :many
-- Per Account: its signed sum (Debit positive) before year_start and from year_start up to
-- as_of. A Closing Entry dated in the Fiscal Year being reported is left out, so the year's
-- profit stays visible; those of earlier years count like any other entry.
SELECT a.id, a.code, a.name, a.account_type, a.report_line,
       totals.before_year::numeric AS before_year, totals.in_year::numeric AS in_year
FROM (
    SELECT l.account_id,
           coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                        FILTER (WHERE e.entry_date < @year_start), 0) AS before_year,
           coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                        FILTER (WHERE e.entry_date >= @year_start), 0) AS in_year
    FROM fin_journal_entry_lines l
    JOIN fin_journal_entries e ON e.id = l.journal_entry_id
    WHERE e.entry_date <= @as_of
      AND NOT (e.source_type = @closing_source_type AND e.entry_date >= @year_start)
    GROUP BY l.account_id
) totals
JOIN fin_accounts a ON a.id = totals.account_id
WHERE totals.before_year <> 0 OR totals.in_year <> 0
ORDER BY lower(a.code);

-- name: LedgerLinesAfter :many
-- The range's lines in posting order, batch_size at a time, from just after the line the
-- cursor names (from the first without one). The whole Buku Besar reads it batch after
-- batch, running the balance itself, so no batch reads the lines before it again.
SELECT e.entry_date, e.created_at, e.id AS journal_entry_id, l.line_no,
       e.source_type, e.source_id, e.source_number, e.entry_kind, e.description,
       l.memo, l.cost_center_id, l.side, l.amount_base AS amount
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE l.account_id = @account_id
  AND e.entry_date BETWEEN @date_from AND @date_to
  AND (sqlc.narg(cost_center_id)::uuid IS NULL OR l.cost_center_id = sqlc.narg(cost_center_id))
  AND (sqlc.narg(after_date)::date IS NULL
       OR (e.entry_date, e.created_at, e.id, l.line_no)
          > (sqlc.narg(after_date)::date, sqlc.narg(after_created_at)::timestamptz,
             sqlc.narg(after_journal_entry_id)::uuid, sqlc.narg(after_line_no)::integer))
ORDER BY e.entry_date, e.created_at, e.id, l.line_no
LIMIT sqlc.arg(batch_size)::integer;

-- name: CashFlowTotals :many
-- The Laporan Arus Kas by the direct method: only Journal Entries with a line on a cash Account
-- are read, and of those only the other lines. What each brought in is its Kredit less its Debit,
-- so the lines of one entry always add up to the change in its cash. Per counterpart Account,
-- source type and whether the entry has a line on the opening balance Account, in the range and in
-- the comparative range, which is zero when there is none.
WITH cash_entries AS (
    SELECT e.id, e.entry_date, e.source_type,
           EXISTS (SELECT 1 FROM fin_journal_entry_lines o
                   WHERE o.journal_entry_id = e.id
                     AND o.account_id = sqlc.narg(opening_account_id)::uuid) AS has_opening_line
    FROM fin_journal_entries e
    WHERE (e.entry_date BETWEEN @date_from AND @date_to
           OR e.entry_date BETWEEN sqlc.narg(compare_from) AND sqlc.narg(compare_to))
      AND EXISTS (SELECT 1
                  FROM fin_journal_entry_lines c
                  JOIN fin_accounts ca ON ca.id = c.account_id
                  WHERE c.journal_entry_id = e.id AND ca.report_line = @cash_line::text)
)
SELECT a.id, a.code, a.name, a.report_line, e.source_type, e.has_opening_line,
       coalesce(sum(CASE WHEN l.side = 'CREDIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date BETWEEN @date_from AND @date_to), 0)::numeric AS current,
       coalesce(sum(CASE WHEN l.side = 'CREDIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date BETWEEN sqlc.narg(compare_from) AND sqlc.narg(compare_to)), 0)::numeric AS comparative
FROM cash_entries e
JOIN fin_journal_entry_lines l ON l.journal_entry_id = e.id
JOIN fin_accounts a ON a.id = l.account_id
WHERE a.report_line IS DISTINCT FROM @cash_line::text
GROUP BY a.id, e.source_type, e.has_opening_line;

-- name: CashBalances :one
-- The cash Accounts' balance before and at the end of the range, and of the comparative range.
SELECT coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date < @date_from), 0)::numeric AS opening,
       coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date <= @date_to), 0)::numeric AS closing,
       coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date < sqlc.narg(compare_from)), 0)::numeric AS compare_opening,
       coalesce(sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)
                    FILTER (WHERE e.entry_date <= sqlc.narg(compare_to)), 0)::numeric AS compare_closing
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
JOIN fin_accounts a ON a.id = l.account_id
WHERE a.report_line = @cash_line::text
  AND e.entry_date <= @date_to;
