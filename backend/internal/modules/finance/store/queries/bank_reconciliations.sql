-- name: GetBankReconciliation :one
SELECT id, cash_account_id, statement_date, statement_balance, status, book_balance, receipts_in_transit,
       payments_in_transit, completed_at, completed_by_user_id, reopened_at, reopened_by_user_id, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id
FROM fin_bank_reconciliations
WHERE id = @id;

-- name: LockBankReconciliation :one
SELECT cash_account_id, statement_date, status, version
FROM fin_bank_reconciliations
WHERE id = @id
FOR UPDATE;

-- name: ListBankReconciliations :many
SELECT id, cash_account_id, statement_date, statement_balance, status, completed_at, completed_by_user_id, version
FROM fin_bank_reconciliations
WHERE sqlc.narg(cash_account_id)::uuid IS NULL OR cash_account_id = sqlc.narg(cash_account_id)
ORDER BY statement_date DESC, id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountBankReconciliations :one
SELECT count(*)
FROM fin_bank_reconciliations
WHERE sqlc.narg(cash_account_id)::uuid IS NULL OR cash_account_id = sqlc.narg(cash_account_id);

-- name: HasReconciliationDraft :one
SELECT EXISTS (SELECT 1 FROM fin_bank_reconciliations WHERE cash_account_id = @cash_account_id AND status = 'DRAFT');

-- name: LastCompletedStatementDate :one
-- The statement date of the latest completed reconciliation of the Cash Account; no row without one.
SELECT statement_date
FROM fin_bank_reconciliations
WHERE cash_account_id = @cash_account_id AND status = 'COMPLETED'
ORDER BY statement_date DESC
LIMIT 1;

-- name: InsertBankReconciliation :one
INSERT INTO fin_bank_reconciliations (cash_account_id, statement_date, statement_balance, status,
                                      created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@cash_account_id, @statement_date, @statement_balance, 'DRAFT', @now, @by, @now, @by)
RETURNING id;

-- name: UpdateBankReconciliationStatement :execrows
UPDATE fin_bank_reconciliations
SET statement_date = @statement_date, statement_balance = @statement_balance, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND status = 'DRAFT' AND version = @version;

-- name: CompleteBankReconciliation :execrows
UPDATE fin_bank_reconciliations
SET status = 'COMPLETED', book_balance = @book_balance, receipts_in_transit = @receipts_in_transit,
    payments_in_transit = @payments_in_transit, completed_at = @now, completed_by_user_id = @by,
    version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND status = 'DRAFT' AND version = @version;

-- name: ReopenBankReconciliation :execrows
UPDATE fin_bank_reconciliations
SET status = 'DRAFT', book_balance = NULL, receipts_in_transit = NULL, payments_in_transit = NULL,
    completed_at = NULL, completed_by_user_id = NULL, reopened_at = @now, reopened_by_user_id = @by,
    version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND status = 'COMPLETED' AND version = @version;

-- name: ListReconciliationCandidates :many
-- The lines of the Account dated up to as_of that no completed reconciliation other than
-- reconciliation_id has matched, each with whether reconciliation_id ticked it.
SELECT l.id, e.entry_date, e.source_type, e.source_number, e.description, l.memo, l.side, l.amount_base,
       COALESCE(own.is_ticked, false)::boolean AS is_ticked
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
LEFT JOIN fin_bank_reconciliation_lines own
       ON own.journal_entry_line_id = l.id AND own.reconciliation_id = @reconciliation_id AND own.is_ticked
WHERE l.account_id = @account_id AND e.entry_date <= @as_of
  AND NOT EXISTS (
      SELECT 1
      FROM fin_bank_reconciliation_lines other
      JOIN fin_bank_reconciliations r ON r.id = other.reconciliation_id
      WHERE other.journal_entry_line_id = l.id AND other.is_ticked AND r.status = 'COMPLETED'
        AND r.id <> @reconciliation_id)
ORDER BY e.entry_date, e.source_number, l.line_no;

-- name: ListReconciliationLines :many
-- The lines a completed reconciliation kept: those it ticked and those it left in transit.
SELECT l.id, e.entry_date, e.source_type, e.source_number, e.description, l.memo, l.side, l.amount_base,
       rl.is_ticked
FROM fin_bank_reconciliation_lines rl
JOIN fin_journal_entry_lines l ON l.id = rl.journal_entry_line_id
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE rl.reconciliation_id = @reconciliation_id
ORDER BY e.entry_date, e.source_number, l.line_no;

-- name: ListLinesForTicking :many
SELECT l.id, l.account_id, e.entry_date
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE l.id = ANY(@ids::uuid[]);

-- name: ListMatchedLines :many
-- Of the lines, those a completed reconciliation other than reconciliation_id already matched, with
-- its statement date.
SELECT rl.journal_entry_line_id AS line_id, r.statement_date
FROM fin_bank_reconciliation_lines rl
JOIN fin_bank_reconciliations r ON r.id = rl.reconciliation_id
WHERE rl.journal_entry_line_id = ANY(@ids::uuid[]) AND rl.is_ticked AND r.status = 'COMPLETED'
  AND r.id <> @reconciliation_id;

-- name: DeleteReconciliationLines :exec
DELETE FROM fin_bank_reconciliation_lines WHERE reconciliation_id = @reconciliation_id;

-- name: DeleteInTransitReconciliationLines :exec
DELETE FROM fin_bank_reconciliation_lines WHERE reconciliation_id = @reconciliation_id AND NOT is_ticked;

-- name: InsertReconciliationLines :exec
INSERT INTO fin_bank_reconciliation_lines (reconciliation_id, journal_entry_line_id, is_ticked)
SELECT @reconciliation_id, line_id, @is_ticked FROM unnest(@line_ids::uuid[]) AS line_id;

-- name: LockCashAccountsOfEntry :exec
-- In id order, so two voids never wait on each other. Selesai locks its Cash Account too, which
-- makes a void and a Selesai over the same lines run one after the other.
SELECT c.id
FROM fin_cash_accounts c
WHERE c.account_id IN (SELECT l.account_id FROM fin_journal_entry_lines l WHERE l.journal_entry_id = @journal_entry_id)
ORDER BY c.id
FOR UPDATE;

-- name: ListCompletedReconciliationsOfEntry :many
SELECT DISTINCT r.id, r.statement_date, c.name AS cash_account_name
FROM fin_bank_reconciliation_lines rl
JOIN fin_bank_reconciliations r ON r.id = rl.reconciliation_id
JOIN fin_cash_accounts c ON c.id = r.cash_account_id
JOIN fin_journal_entry_lines l ON l.id = rl.journal_entry_line_id
WHERE l.journal_entry_id = @journal_entry_id AND rl.is_ticked AND r.status = 'COMPLETED'
ORDER BY r.statement_date, r.id;
