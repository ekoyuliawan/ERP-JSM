-- Reads the Posting Engine checks a journal against. They run in the caller's transaction.

-- name: LockPostingAccounts :many
-- FOR SHARE: an Account cannot be deactivated while a journal posting to it is being checked.
SELECT id, code, is_postable, is_active, is_cost_center_required
FROM fin_accounts
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: LockControlAccountMappings :many
-- The Account mapped to each of the control account codes (ADR 0013) that is mapped. FOR SHARE:
-- none can be remapped while a journal is checked against it. Run after LockPostingAccounts, as
-- its own statement, so it sees a remapping that committed while those locks were awaited.
SELECT code, account_id
FROM fin_account_mappings
WHERE code = ANY(@codes::text[])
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
VALUES (@journal_entry_id, @line_no, @account_id, @side, @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(amount_tx)::numeric, sqlc.arg(amount_base)::numeric, sqlc.narg(cost_center_id), sqlc.narg(memo));

-- name: GetJournalEntry :one
SELECT id, entry_date, source_type, source_id, source_number, entry_kind, reverses_journal_entry_id, description,
       created_at, created_by_user_id
FROM fin_journal_entries
WHERE id = @id;

-- name: ListJournalEntryLines :many
SELECT l.account_id, a.code AS account_code, a.name AS account_name, l.side, l.currency_code,
       l.exchange_rate, l.amount_tx, l.amount_base, l.cost_center_id, l.memo
FROM fin_journal_entry_lines l
JOIN fin_accounts a ON a.id = l.account_id
WHERE l.journal_entry_id = @journal_entry_id
ORDER BY l.line_no;

-- name: AccountHasJournalEntryLines :one
SELECT EXISTS (SELECT 1 FROM fin_journal_entry_lines WHERE account_id = @account_id);

-- name: LockJournalEntryToReverse :one
-- FOR NO KEY UPDATE: two reversals of one entry queue up here, so the second sees the first.
-- It leaves the entry itself unchanged: the ledger is append-only.
SELECT e.entry_date, e.entry_kind,
       EXISTS (SELECT 1 FROM fin_journal_entries r WHERE r.reverses_journal_entry_id = e.id) AS reversed
FROM fin_journal_entries e
WHERE e.id = @id
FOR NO KEY UPDATE;

-- name: InsertReversalJournalEntry :one
-- The Reversing Journal Entry carries its original's source document and number.
INSERT INTO fin_journal_entries (entry_date, source_type, source_id, source_number, entry_kind, reverses_journal_entry_id,
                                 description, created_at, created_by_user_id)
SELECT @entry_date, o.source_type, o.source_id, o.source_number, 'REVERSAL', o.id, @description, @now, @by
FROM fin_journal_entries o
WHERE o.id = @reverses_journal_entry_id
RETURNING id;

-- name: InsertReversalJournalEntryLines :exec
-- Every line of the original with its side swapped, amounts copied exactly as posted.
INSERT INTO fin_journal_entry_lines (journal_entry_id, line_no, account_id, side, currency_code, exchange_rate, amount_tx,
                                     amount_base, cost_center_id, project_id, memo)
SELECT @journal_entry_id, o.line_no, o.account_id, CASE o.side WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END,
       o.currency_code, o.exchange_rate, o.amount_tx, o.amount_base, o.cost_center_id, o.project_id, o.memo
FROM fin_journal_entry_lines o
WHERE o.journal_entry_id = @reverses_journal_entry_id;

-- name: FiscalPeriodOpenOn :one
-- Read in a snapshot, without the lock FiscalPeriodStatusOn takes for a Posting.
SELECT EXISTS (
    SELECT 1 FROM fin_fiscal_periods
    WHERE @journal_date::date BETWEEN start_date AND end_date AND status = 'OPEN'
)::boolean;
