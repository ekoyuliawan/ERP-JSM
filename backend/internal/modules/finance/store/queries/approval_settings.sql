-- Approval Settings (ADR 0026) is one row. Posting and Setujui read it FOR SHARE, so it cannot change
-- under them.

-- name: GetApprovalSettings :one
SELECT document_types, version, updated_at, updated_by_user_id
FROM fin_approval_settings;

-- name: LockApprovalSettingsForShare :one
SELECT document_types
FROM fin_approval_settings
FOR SHARE;

-- name: UpdateApprovalSettings :execrows
UPDATE fin_approval_settings SET
    document_types     = @document_types::text[],
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE version = @version;
