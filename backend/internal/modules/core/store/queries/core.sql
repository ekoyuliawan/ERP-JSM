-- name: InsertCompanySettings :exec
INSERT INTO core_company_settings (legal_name, npwp, nitku, base_currency_code, updated_at)
VALUES (@legal_name, @npwp, @nitku, @base_currency_code, @updated_at);

-- name: InsertSystemRole :one
INSERT INTO core_roles (name, is_system) VALUES (@name, true)
RETURNING id;

-- name: GrantEntireCatalog :exec
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT @role_id, code FROM core_permissions;

-- name: InsertUser :one
INSERT INTO core_users (email, name, password_hash, created_at)
VALUES (@email, @name, @password_hash, @created_at)
RETURNING id;

-- name: AssignRole :exec
INSERT INTO core_user_roles (user_id, role_id) VALUES (@user_id, @role_id);

-- name: LockUserForLogin :one
SELECT id, email, name, password_hash, is_active, locked_until, must_change_password FROM core_users
WHERE lower(email) = lower(@email)
FOR UPDATE;

-- name: RecordFailedLogin :exec
-- The failure that reaches the limit locks the User and starts a fresh count, so after
-- the lock lifts the User again gets the full number of attempts.
UPDATE core_users SET
    failed_login_count = CASE WHEN failed_login_count + 1 >= @max_failures::int THEN 0
                              ELSE failed_login_count + 1 END,
    locked_until       = CASE WHEN failed_login_count + 1 >= @max_failures::int THEN @locked_until::timestamptz
                              ELSE locked_until END
WHERE id = @id;

-- name: ResetFailedLogins :exec
UPDATE core_users SET failed_login_count = 0, locked_until = NULL
WHERE id = @id;

-- name: LockUserForPasswordChange :one
SELECT email, name, password_hash, is_active, locked_until FROM core_users
WHERE id = @id
FOR UPDATE;

-- name: SetUserPassword :exec
-- The password a User chose themselves ends the Temporary Password, if they had one.
UPDATE core_users SET password_hash = @password_hash, must_change_password = false
WHERE id = @id;

-- name: IsSessionLive :one
SELECT EXISTS (
    SELECT 1 FROM core_sessions WHERE token_hash = @token_hash AND revoked_at IS NULL
);

-- name: InsertSession :exec
INSERT INTO core_sessions (token_hash, user_id, created_at, last_activity_at, expires_at)
VALUES (@token_hash, @user_id, @created_at, @created_at, @expires_at);

-- name: TouchSession :one
-- Validates a Session and slides its idle limit in one statement: only a Session that is
-- not revoked, inside its absolute limit and active within the idle window is touched.
UPDATE core_sessions s
SET last_activity_at = @now
FROM core_users u
WHERE u.id = s.user_id
  AND s.token_hash = @token_hash
  AND s.revoked_at IS NULL
  AND s.expires_at > @now
  AND s.last_activity_at >= @idle_cutoff::timestamptz
  AND u.is_active
RETURNING u.id, u.email, u.name, u.must_change_password;


-- name: RevokeAllSessionsOfUser :exec
UPDATE core_sessions SET revoked_at = @now::timestamptz
WHERE user_id = @user_id AND revoked_at IS NULL;

-- name: RevokeOtherSessionsOfUser :exec
UPDATE core_sessions SET revoked_at = @now::timestamptz
WHERE user_id = @user_id AND token_hash <> @kept_token_hash AND revoked_at IS NULL;

-- name: RevokeSession :exec
UPDATE core_sessions SET revoked_at = @now::timestamptz
WHERE token_hash = @token_hash AND revoked_at IS NULL;

-- name: ListEffectivePermissions :many
SELECT DISTINCT rp.permission_code
FROM core_user_roles ur
JOIN core_role_permissions rp ON rp.role_id = ur.role_id
WHERE ur.user_id = @user_id
ORDER BY rp.permission_code;

-- name: GetCompanySettings :one
SELECT cs.legal_name, cs.npwp, cs.nitku, cs.address, cs.payment_instructions, cs.base_currency_code,
       cs.signatory_name, cs.signatory_title, cs.signing_city, cs.phone, cs.email,
       l.version AS logo_version,
       cs.fiscal_year_start_month, cs.fiscal_year_start_month_locked, cs.version, cs.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name
FROM core_company_settings cs
LEFT JOIN core_users u ON u.id = cs.updated_by_user_id
LEFT JOIN core_company_logo l ON true;

-- name: LockCompanySettings :one
SELECT version, fiscal_year_start_month, fiscal_year_start_month_locked
FROM core_company_settings
FOR UPDATE;

-- name: UpdateCompanySettings :execrows
-- Optimistic locking: the row only changes when the caller saw the current version.
UPDATE core_company_settings SET
    legal_name         = @legal_name,
    npwp               = @npwp,
    nitku              = @nitku,
    address            = @address,
    payment_instructions = @payment_instructions,
    signatory_name     = @signatory_name,
    signatory_title    = @signatory_title,
    signing_city       = @signing_city,
    phone              = @phone,
    email              = @email,
    fiscal_year_start_month = @fiscal_year_start_month,
    version            = version + 1,
    updated_at         = @updated_at,
    updated_by_user_id = @updated_by_user_id
WHERE version = @version;

-- name: GetCompanyLogo :one
SELECT content_type, content FROM core_company_logo;

-- name: SaveCompanyLogo :exec
INSERT INTO core_company_logo (content_type, content, updated_at, updated_by_user_id)
VALUES (@content_type, @content, @updated_at, @updated_by_user_id)
ON CONFLICT (singleton) DO UPDATE SET
    content_type       = excluded.content_type,
    content            = excluded.content,
    version            = excluded.version,
    updated_at         = excluded.updated_at,
    updated_by_user_id = excluded.updated_by_user_id;

-- name: DeleteCompanyLogo :exec
DELETE FROM core_company_logo;

-- name: ListUserRefs :many
SELECT id, email, name
FROM core_users
WHERE id = ANY(@ids::uuid[]);

-- name: ListCostCenters :many
SELECT cc.id, cc.code, cc.name, cc.is_active, cc.version, cc.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name
FROM core_cost_centers cc
JOIN core_users u ON u.id = cc.updated_by_user_id
WHERE sqlc.narg(is_active)::boolean IS NULL OR cc.is_active = sqlc.narg(is_active)
-- Case-insensitive, like the uniqueness of codes.
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'name' THEN lower(cc.name) END,
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(cc.name) END DESC,
         CASE WHEN sqlc.arg(sort)::text = '-code' THEN lower(cc.code) END DESC,
         lower(cc.code), cc.id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountCostCenters :one
SELECT count(*)
FROM core_cost_centers
WHERE sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active);

-- name: GetCostCenter :one
SELECT cc.id, cc.code, cc.name, cc.is_active, cc.version, cc.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name
FROM core_cost_centers cc
JOIN core_users u ON u.id = cc.updated_by_user_id
WHERE cc.id = @id;

-- name: InsertCostCenter :one
INSERT INTO core_cost_centers (code, name, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, @now, @by, @now, @by)
RETURNING id;

-- name: LockCostCenter :one
SELECT version
FROM core_cost_centers
WHERE id = @id
FOR UPDATE;

-- name: UpdateCostCenter :execrows
UPDATE core_cost_centers
SET name = @name, is_active = @is_active, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: LockFiscalYearStartMonth :one
-- Updating the row also locks it until the caller's transaction ends, so the month cannot
-- change while a Fiscal Year is being created from it.
UPDATE core_company_settings SET fiscal_year_start_month_locked = true
RETURNING fiscal_year_start_month;

-- name: ListCostCenterRefs :many
SELECT id, code, name, is_active
FROM core_cost_centers
WHERE id = ANY(@ids::uuid[]);

-- name: LockCostCenterRefs :many
SELECT id, code, name, is_active
FROM core_cost_centers
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: ListActiveCostCenterRefs :many
SELECT id, code, name, is_active
FROM core_cost_centers
WHERE is_active
ORDER BY lower(code);

-- name: LockDocumentSequence :one
-- FOR UPDATE: numbers of one Document Sequence are given one at a time, so none is skipped or
-- given twice; a transaction that rolls back gives its number back.
SELECT format, reset_rule
FROM core_document_sequences
WHERE document_type = @document_type AND scope_key = @scope_key
FOR UPDATE;

-- name: CreateDocumentSequence :exec
-- A scope's sequence is created by the first number asked of it. A concurrent creator waits on
-- the key until the first one commits, then finds the row there; one that rolls back leaves
-- no sequence behind.
INSERT INTO core_document_sequences (document_type, scope_key, format, reset_rule)
VALUES (@document_type, @scope_key, @format, @reset_rule)
ON CONFLICT (document_type, scope_key) DO NOTHING;

-- name: NextDocumentSequenceValue :one
INSERT INTO core_document_sequence_counters (document_type, scope_key, period_key, last_value)
VALUES (@document_type, @scope_key, @period_key, 1)
ON CONFLICT (document_type, scope_key, period_key)
DO UPDATE SET last_value = core_document_sequence_counters.last_value + 1
RETURNING last_value;

-- name: GetBaseCurrencyCode :one
SELECT base_currency_code FROM core_company_settings;

-- name: ListAllCostCenterRefs :many
SELECT id, code, name, is_active
FROM core_cost_centers
ORDER BY lower(code);

-- name: ListItems :many
SELECT i.id, i.code, i.name, i.item_type, i.unit, i.is_active, i.version, i.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name
FROM core_items i
JOIN core_users u ON u.id = i.updated_by_user_id
WHERE (sqlc.narg(is_active)::boolean IS NULL OR i.is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR i.code ILIKE '%' || sqlc.narg(search) || '%'
       OR i.name ILIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of codes.
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'name' THEN lower(i.name) END,
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(i.name) END DESC,
         CASE WHEN sqlc.arg(sort)::text = '-code' THEN lower(i.code) END DESC,
         lower(i.code), i.id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountItems :one
SELECT count(*)
FROM core_items
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR code ILIKE '%' || sqlc.narg(search) || '%'
       OR name ILIKE '%' || sqlc.narg(search) || '%');

-- name: GetItem :one
SELECT i.id, i.code, i.name, i.item_type, i.unit, i.is_active, i.version, i.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name
FROM core_items i
JOIN core_users u ON u.id = i.updated_by_user_id
WHERE i.id = @id;

-- name: InsertItem :one
INSERT INTO core_items (code, name, item_type, unit, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, @item_type, @unit, @now, @by, @now, @by)
RETURNING id;

-- name: LockItem :one
SELECT version
FROM core_items
WHERE id = @id
FOR UPDATE;

-- name: UpdateItem :execrows
UPDATE core_items
SET name = @name, unit = @unit, is_active = @is_active, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListItemRefs :many
SELECT id, code, name, item_type, unit, is_active
FROM core_items
WHERE id = ANY(@ids::uuid[]);

-- name: LockItemRefs :many
SELECT id, code, name, item_type, unit, is_active
FROM core_items
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: ListActiveItemRefs :many
SELECT id, code, name, item_type, unit, is_active
FROM core_items
WHERE is_active
ORDER BY lower(code);

-- name: ListRoles :many
SELECT r.id, r.name, r.is_system, r.version, r.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name,
       (SELECT count(*) FROM core_user_roles ur WHERE ur.role_id = r.id) AS user_count
FROM core_roles r
LEFT JOIN core_users u ON u.id = r.updated_by_user_id
-- Case-insensitive, like the uniqueness of names.
ORDER BY lower(r.name), r.id;

-- name: GetRole :one
SELECT r.id, r.name, r.is_system, r.version, r.updated_at,
       u.id AS updated_by_id, u.email AS updated_by_email, u.name AS updated_by_name,
       (SELECT count(*) FROM core_user_roles ur WHERE ur.role_id = r.id) AS user_count
FROM core_roles r
LEFT JOIN core_users u ON u.id = r.updated_by_user_id
WHERE r.id = @id;

-- name: ListRolePermissions :many
SELECT permission_code FROM core_role_permissions
WHERE role_id = @role_id
ORDER BY permission_code;

-- name: ListPermissionCodes :many
SELECT code FROM core_permissions;

-- name: InsertRole :one
INSERT INTO core_roles (name, updated_at, updated_by_user_id) VALUES (@name, @updated_at, @updated_by_user_id)
RETURNING id;

-- name: LockRole :one
-- FOR UPDATE also holds off a User being given the Role, whose foreign key locks it.
SELECT is_system, version FROM core_roles
WHERE id = @id
FOR UPDATE;

-- name: UpdateRole :exec
UPDATE core_roles
SET name = @name, version = version + 1, updated_at = @updated_at, updated_by_user_id = @updated_by_user_id
WHERE id = @id;

-- name: CountUsersOfRole :one
SELECT count(*) FROM core_user_roles WHERE role_id = @role_id;

-- name: GrantPermissions :exec
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT @role_id, unnest(@permission_codes::text[]);

-- name: RevokeRolePermissions :exec
DELETE FROM core_role_permissions WHERE role_id = @role_id;

-- name: DeleteRole :exec
DELETE FROM core_roles WHERE id = @id;

-- name: ListUsers :many
SELECT u.id, u.email, u.name, u.is_active, u.version, u.updated_at,
       editor.id AS updated_by_id, editor.email AS updated_by_email, editor.name AS updated_by_name
FROM core_users u
LEFT JOIN core_users editor ON editor.id = u.updated_by_user_id
WHERE (sqlc.narg(is_active)::boolean IS NULL OR u.is_active = sqlc.narg(is_active))
  -- strpos, not LIKE: what is searched for is text, not a pattern.
  AND (strpos(lower(u.name), lower(@search::text)) > 0 OR strpos(lower(u.email), lower(@search::text)) > 0)
ORDER BY CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(u.name) END DESC, 
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(u.email) END DESC, lower(u.name), lower(u.email)
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountUsers :one
SELECT count(*)
FROM core_users
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (strpos(lower(name), lower(@search::text)) > 0 OR strpos(lower(email), lower(@search::text)) > 0);

-- name: GetUser :one
SELECT u.id, u.email, u.name, u.is_active, u.version, u.updated_at,
       editor.id AS updated_by_id, editor.email AS updated_by_email, editor.name AS updated_by_name
FROM core_users u
LEFT JOIN core_users editor ON editor.id = u.updated_by_user_id
WHERE u.id = @id;

-- name: ListLastLogins :many
-- When each of the Users last logged in; none for one who never did.
SELECT user_id, max(created_at)::timestamptz AS last_login_at
FROM core_sessions
WHERE user_id = ANY(@user_ids::uuid[])
GROUP BY user_id;

-- name: ListRolesOfUsers :many
SELECT ur.user_id, r.id, r.name, r.is_system
FROM core_user_roles ur
JOIN core_roles r ON r.id = ur.role_id
WHERE ur.user_id = ANY(@user_ids::uuid[])
ORDER BY lower(r.name), r.id;

-- name: LockRolesToAssign :many
-- FOR KEY SHARE, as the foreign key of an assignment takes: a Role being deleted is waited for
-- and then missing, instead of failing the insert.
SELECT id FROM core_roles
WHERE id = ANY(@ids::uuid[])
FOR KEY SHARE;

-- name: AssignRoles :exec
INSERT INTO core_user_roles (user_id, role_id)
SELECT @user_id, unnest(@role_ids::uuid[]);

-- name: InsertNewUser :one
-- A User added in the application starts with a Temporary Password.
INSERT INTO core_users (email, name, password_hash, created_at, must_change_password, updated_at, updated_by_user_id)
VALUES (@email, @name, @password_hash, @now, true, @now, @by::uuid)
RETURNING id;

-- name: LockAdministratorRole :one
-- A change that can take an Administrator away (UpdateUser) takes this lock before the User's, so
-- two Administrators cannot each count the other as the one who remains (ADR 0020).
SELECT id FROM core_roles
WHERE is_system
FOR UPDATE;

-- name: LockUser :one
-- NO KEY UPDATE, not FOR UPDATE: a change that records who made it locks the key of that User,
-- and two Users changing each other must not wait on one another.
SELECT id, email, name, is_active, version FROM core_users
WHERE id = @id
FOR NO KEY UPDATE;

-- name: LockUserByEmail :one
SELECT id, email, name, is_active, version FROM core_users
WHERE lower(email) = lower(@email)
FOR NO KEY UPDATE;

-- name: CountOtherActiveHolders :one
SELECT count(*)
FROM core_user_roles ur
JOIN core_users u ON u.id = ur.user_id
WHERE ur.role_id = @role_id AND u.is_active AND u.id <> @user_id;

-- name: HoldsRole :one
SELECT EXISTS (
    SELECT 1 FROM core_user_roles WHERE user_id = @user_id AND role_id = @role_id
);

-- name: UpdateUser :exec
UPDATE core_users
SET email = @email, name = @name, is_active = @is_active, version = version + 1,
    updated_at = @updated_at, updated_by_user_id = @updated_by_user_id
WHERE id = @id;

-- name: TouchUser :exec
-- A change that writes no other field of the User, such as a reset of their password.
UPDATE core_users
SET version = version + 1, updated_at = @updated_at, updated_by_user_id = @updated_by_user_id
WHERE id = @id;

-- name: SetTemporaryPassword :exec
-- Also lifts the lock of too many wrong passwords.
UPDATE core_users
SET password_hash = @password_hash, must_change_password = true, failed_login_count = 0, locked_until = NULL
WHERE id = @id;

-- name: RemoveRolesOfUser :exec
DELETE FROM core_user_roles WHERE user_id = @user_id;
