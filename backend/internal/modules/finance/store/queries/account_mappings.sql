-- name: ListAccountMappings :many
SELECT m.code, m.account_id, a.code AS account_code, a.name AS account_name, m.version
FROM fin_account_mappings m
JOIN fin_accounts a ON a.id = m.account_id;

-- name: InsertAccountMapping :execrows
-- ON CONFLICT DO NOTHING lets a concurrent first mapping lose as a version conflict
-- (no row written) instead of a unique violation.
INSERT INTO fin_account_mappings (code, account_id, version, updated_at, updated_by_user_id)
VALUES (@code, @account_id, 1, @now, @by)
ON CONFLICT (code) DO NOTHING;

-- name: UpdateAccountMapping :execrows
UPDATE fin_account_mappings
SET account_id = @account_id, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE code = @code AND version = @version;

-- name: MappingCodesOfAccount :many
SELECT code FROM fin_account_mappings WHERE account_id = @account_id;

-- name: ListMappableAccounts :many
-- The active Akun Detail of one of the types, on one Report Line when report_line is given and needing
-- no Cost Center when cost_center_free is set, and owned by no Cash Account: what a mapping
-- may point at.
SELECT id, code, name
FROM fin_accounts
WHERE is_postable AND is_active AND account_type = ANY(@account_types::text[])
  AND (sqlc.narg(report_line)::text IS NULL OR report_line = sqlc.narg(report_line))
  AND NOT (@cost_center_free::boolean AND is_cost_center_required)
  AND NOT EXISTS (SELECT 1 FROM fin_cash_accounts c WHERE c.account_id = fin_accounts.id)
ORDER BY lower(code);

-- name: LockAccountMapping :one
-- FOR UPDATE: two Users changing one mapping take turns, and a posting reading it FOR SHARE
-- waits for the change. NOWAIT: MapAccount holds the target Account here, so it may not wait.
SELECT account_id, version
FROM fin_account_mappings
WHERE code = @code
FOR UPDATE NOWAIT;

-- name: AccountsWithJournalEntryLines :many
-- Which of ids already have a Journal Entry line.
SELECT DISTINCT account_id
FROM fin_journal_entry_lines
WHERE account_id = ANY(@ids::uuid[]);

-- name: MappedAccount :one
SELECT a.id, a.code, a.name
FROM fin_account_mappings m
JOIN fin_accounts a ON a.id = m.account_id
WHERE m.code = @code;

-- name: LockMappedAccounts :many
-- The Accounts codes are mapped to, held FOR SHARE so none is remapped while a document
-- checked against it is submitted or posted.
SELECT code, account_id
FROM fin_account_mappings
WHERE code = ANY(@codes::text[])
ORDER BY code
FOR SHARE;

-- name: MappingsOfAccounts :many
SELECT code, account_id
FROM fin_account_mappings
WHERE account_id = ANY(@account_ids::uuid[])
ORDER BY code;

-- name: LockMappingsOfAccounts :many
-- FOR SHARE: none is remapped while a document checked against it is submitted or posted.
SELECT code, account_id
FROM fin_account_mappings
WHERE account_id = ANY(@account_ids::uuid[])
ORDER BY code
FOR SHARE;
