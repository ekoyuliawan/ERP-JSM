-- Who changed an Account is resolved through core.Service, never by reading core's tables.

-- name: ListAccounts :many
SELECT id, code, name, account_type, parent_id, is_postable, is_active,
       is_cost_center_required, is_project_required, report_line, version, updated_at, updated_by_user_id
FROM fin_accounts
-- Case-insensitive, like the uniqueness of codes.
ORDER BY lower(code);

-- name: GetAccount :one
SELECT id, code, name, account_type, parent_id, is_postable, is_active,
       is_cost_center_required, is_project_required, report_line, version, updated_at, updated_by_user_id
FROM fin_accounts
WHERE id = @id;

-- name: LockAccount :one
-- Locking the Account a change hangs off serialises it against concurrent changes to that
-- same Account, e.g. a child being added while the parent is turned into a leaf.
SELECT id, account_type, parent_id, is_postable, is_active, is_cost_center_required, report_line, version
FROM fin_accounts
WHERE id = @id
FOR UPDATE;

-- name: CountChildren :one
SELECT count(*) AS total, count(*) FILTER (WHERE is_active) AS active
FROM fin_accounts
WHERE parent_id = @parent_id;

-- name: InsertAccount :one
INSERT INTO fin_accounts (
    code, name, account_type, parent_id, is_postable, is_cost_center_required,
    is_project_required, report_line, created_at, created_by_user_id, updated_at, updated_by_user_id
) VALUES (
    @code, @name, @account_type, @parent_id, @is_postable, @is_cost_center_required,
    @is_project_required, @report_line, @now, @by, @now, @by
)
RETURNING id;

-- name: UpdateAccount :execrows
UPDATE fin_accounts SET
    code = @code,
    name = @name,
    account_type = @account_type,
    parent_id = @parent_id,
    is_postable = @is_postable,
    is_active = @is_active,
    is_cost_center_required = @is_cost_center_required,
    is_project_required = @is_project_required,
    report_line = @report_line,
    version = version + 1,
    updated_at = @now,
    updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListPostingAccountRefs :many
SELECT id, code, name, account_type, is_postable, is_active, is_cost_center_required, report_line
FROM fin_accounts
WHERE id = ANY(@ids::uuid[]);

-- name: LockPostingAccountRefs :many
-- FOR SHARE: the Accounts stay as checked until the caller's transaction ends.
SELECT id, code, name, account_type, is_postable, is_active, is_cost_center_required, report_line
FROM fin_accounts
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: ListActiveLeafAccountRefs :many
SELECT id, code, name
FROM fin_accounts
WHERE is_postable AND is_active AND account_type = @account_type
ORDER BY lower(code);
