-- name: ListAccounts :many
SELECT a.id, a.code, a.name, a.account_type, a.parent_id, a.is_postable, a.is_active,
       a.is_cost_center_required, a.is_project_required, a.version, a.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email
FROM fin_accounts a
JOIN core_users u ON u.id = a.updated_by_user_id
ORDER BY a.code;

-- name: GetAccount :one
SELECT a.id, a.code, a.name, a.account_type, a.parent_id, a.is_postable, a.is_active,
       a.is_cost_center_required, a.is_project_required, a.version, a.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email
FROM fin_accounts a
JOIN core_users u ON u.id = a.updated_by_user_id
WHERE a.id = @id;

-- name: LockAccount :one
-- Locking the Account a change hangs off serialises it against concurrent changes to that
-- same Account, e.g. a child being added while the parent is turned into a leaf.
SELECT id, account_type, parent_id, is_postable, is_active, version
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
    is_project_required, created_at, created_by_user_id, updated_at, updated_by_user_id
) VALUES (
    @code, @name, @account_type, @parent_id, @is_postable, @is_cost_center_required,
    @is_project_required, @now, @by, @now, @by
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
    version = version + 1,
    updated_at = @now,
    updated_by_user_id = @by
WHERE id = @id AND version = @version;
