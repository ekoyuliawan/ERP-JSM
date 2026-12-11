-- Reads the Posting Engine checks a journal against. They run in the caller's transaction.

-- name: LockPostingAccounts :many
-- FOR SHARE: an Account cannot be deactivated while a journal posting to it is being checked.
SELECT id, code, is_postable, is_active, is_cost_center_required
FROM fin_accounts
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: FiscalPeriodStatusOn :one
-- FOR SHARE: a period cannot be closed while a journal dated in it is being checked.
SELECT status
FROM fin_fiscal_periods
WHERE @journal_date::date BETWEEN start_date AND end_date
FOR SHARE;

-- name: InsertJournalEntry :one
INSERT INTO fin_journal_entries (entry_date, source_type, source_id, source_number, entry_kind, description, created_at, created_by_user_id)
VALUES (@entry_date, @source_type, @source_id, @source_number, 'ORIGINAL', @description, @now, @by)
RETURNING id;

-- name: InsertJournalEntryLine :exec
INSERT INTO fin_journal_entry_lines (journal_entry_id, line_no, account_id, side, currency_code, exchange_rate, amount_tx, amount_base, cost_center_id, memo)
VALUES (@journal_entry_id, @line_no, @account_id, @side, @currency_code, (sqlc.arg(exchange_rate)::text)::numeric,
        (sqlc.arg(amount_tx)::text)::numeric, (sqlc.arg(amount_base)::text)::numeric, sqlc.narg(cost_center_id), sqlc.narg(memo));

-- name: GetJournalEntry :one
SELECT id, entry_date, source_type, source_id, source_number, entry_kind, description, created_at, created_by_user_id
FROM fin_journal_entries
WHERE id = @id;

-- name: ListJournalEntryLines :many
SELECT l.account_id, a.code AS account_code, a.name AS account_name, l.side, l.currency_code,
       l.exchange_rate::text AS exchange_rate, l.amount_tx::text AS amount_tx,
       l.amount_base::text AS amount_base, l.cost_center_id, l.memo
FROM fin_journal_entry_lines l
JOIN fin_accounts a ON a.id = l.account_id
WHERE l.journal_entry_id = @journal_entry_id
ORDER BY l.line_no;

-- name: AccountHasJournalEntryLines :one
SELECT EXISTS (SELECT 1 FROM fin_journal_entry_lines WHERE account_id = @account_id);
