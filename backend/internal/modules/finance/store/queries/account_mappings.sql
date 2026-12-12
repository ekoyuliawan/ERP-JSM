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
-- The active Akun Detail of one type on one Report Line: what a mapping may point at.
SELECT id, code, name
FROM fin_accounts
WHERE is_postable AND is_active AND account_type = @account_type AND report_line = @report_line
ORDER BY lower(code);

-- name: MappedAccount :one
SELECT a.id, a.code, a.name
FROM fin_account_mappings m
JOIN fin_accounts a ON a.id = m.account_id
WHERE m.code = @code;
