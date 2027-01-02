-- name: LastFiscalYear :one
SELECT name, end_date
FROM fin_fiscal_years
ORDER BY start_date DESC
LIMIT 1;

-- name: InsertFiscalYear :one
INSERT INTO fin_fiscal_years (name, start_date, end_date, created_at, created_by_user_id)
VALUES (@name, @start_date, @end_date, @now, @by)
RETURNING id;

-- name: InsertFiscalPeriods :exec
-- The twelve calendar months from the Fiscal Year's first day.
INSERT INTO fin_fiscal_periods (fiscal_year_id, start_date, end_date)
SELECT y.id, m::date, (m + INTERVAL '1 month' - INTERVAL '1 day')::date
FROM fin_fiscal_years y
CROSS JOIN generate_series(y.start_date::timestamp, y.start_date::timestamp + INTERVAL '11 months', INTERVAL '1 month') AS m
WHERE y.id = @fiscal_year_id;

-- name: ListFiscalYears :many
SELECT id, name, start_date, end_date
FROM fin_fiscal_years
ORDER BY start_date DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountFiscalYears :one
SELECT count(*) FROM fin_fiscal_years;

-- name: GetFiscalYear :one
SELECT id, name, start_date, end_date
FROM fin_fiscal_years
WHERE id = @id;

-- name: ListFiscalPeriodsOfYears :many
SELECT id, fiscal_year_id, start_date, end_date, status, version,
       closed_at, closed_by_user_id, reopened_at, reopened_by_user_id
FROM fin_fiscal_periods
WHERE fiscal_year_id = ANY(@fiscal_year_ids::uuid[])
ORDER BY start_date;

-- name: GetFiscalPeriod :one
SELECT id, fiscal_year_id, start_date, end_date, status, version,
       closed_at, closed_by_user_id, reopened_at, reopened_by_user_id
FROM fin_fiscal_periods
WHERE id = @id;

-- name: LockFiscalPeriods :many
-- Whether a period may be closed or reopened depends on the status of every other period,
-- so both lock all periods, in date order, and so run one after another.
SELECT id, version
FROM fin_fiscal_periods
ORDER BY start_date
FOR UPDATE;

-- name: ClosableFiscalPeriod :one
-- CLOSED periods run unbroken from the very first period, so only the earliest OPEN one
-- may close.
SELECT id
FROM fin_fiscal_periods
WHERE status = 'OPEN'
ORDER BY start_date
LIMIT 1;

-- name: OpenSince :one
SELECT start_date
FROM fin_fiscal_periods
WHERE status = 'OPEN'
ORDER BY start_date
LIMIT 1;

-- name: CountPendingManualJournals :one
-- A SUBMITTED journal waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM fin_manual_journals
WHERE status = 'SUBMITTED' AND journal_date BETWEEN @from_date AND @to_date;

-- name: ReopenableFiscalPeriod :one
-- ...and only the latest CLOSED one may reopen.
SELECT id
FROM fin_fiscal_periods
WHERE status = 'CLOSED'
ORDER BY start_date DESC
LIMIT 1;

-- name: CloseFiscalPeriod :execrows
UPDATE fin_fiscal_periods SET
    status            = 'CLOSED',
    closed_at         = sqlc.arg(now)::timestamptz,
    closed_by_user_id = sqlc.arg(by)::uuid,
    version           = version + 1
WHERE id = @id AND version = @version;

-- name: ReopenFiscalPeriod :execrows
UPDATE fin_fiscal_periods SET
    status              = 'OPEN',
    reopened_at         = sqlc.arg(now)::timestamptz,
    reopened_by_user_id = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version;

-- name: FiscalYearOn :one
SELECT start_date, end_date
FROM fin_fiscal_years
WHERE @day::date BETWEEN start_date AND end_date;

-- name: FiscalYearBefore :one
-- The Fiscal Year that ends last before day.
SELECT start_date, end_date
FROM fin_fiscal_years
WHERE end_date < @day::date
ORDER BY end_date DESC
LIMIT 1;
