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
INSERT INTO core_users (email, password_hash, created_at)
VALUES (@email, @password_hash, @created_at)
RETURNING id;

-- name: AssignRole :exec
INSERT INTO core_user_roles (user_id, role_id) VALUES (@user_id, @role_id);

-- name: FindUserForLogin :one
SELECT id, email, password_hash FROM core_users
WHERE lower(email) = lower(@email);

-- name: InsertSession :exec
INSERT INTO core_sessions (token_hash, user_id, created_at, last_activity_at, expires_at)
VALUES (@token_hash, @user_id, @created_at, @created_at, @expires_at);

-- name: FindSessionUser :one
SELECT u.id, u.email
FROM core_sessions s
JOIN core_users u ON u.id = s.user_id
WHERE s.token_hash = @token_hash
  AND s.revoked_at IS NULL
  AND s.expires_at > @now;

-- name: RevokeSession :exec
UPDATE core_sessions SET revoked_at = @now::timestamptz
WHERE token_hash = @token_hash AND revoked_at IS NULL;
