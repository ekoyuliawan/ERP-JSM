-- name: ListPaymentTerms :many
SELECT id, name, net_days, discount_percent, discount_days, is_active, version, updated_at, updated_by_user_id
FROM fin_payment_terms
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL OR name ILIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of names.
ORDER BY CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(name) END DESC, lower(name), id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountPaymentTerms :one
SELECT count(*)
FROM fin_payment_terms
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL OR name ILIKE '%' || sqlc.narg(search) || '%');

-- name: GetPaymentTerm :one
SELECT id, name, net_days, discount_percent, discount_days, is_active, version, updated_at, updated_by_user_id
FROM fin_payment_terms
WHERE id = @id;

-- name: InsertPaymentTerm :one
INSERT INTO fin_payment_terms (name, net_days, discount_percent, discount_days,
                               created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@name, @net_days, sqlc.narg(discount_percent)::numeric, sqlc.narg(discount_days),
        @now, @by, @now, @by)
RETURNING id;

-- name: LockPaymentTerm :one
SELECT name, net_days, discount_percent, discount_days, version
FROM fin_payment_terms
WHERE id = @id
FOR UPDATE;

-- name: UpdatePaymentTerm :execrows
UPDATE fin_payment_terms
SET name = @name, net_days = @net_days, discount_percent = sqlc.narg(discount_percent)::numeric,
    discount_days = sqlc.narg(discount_days), is_active = @is_active, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListActivePaymentTermRefs :many
SELECT id, name, net_days, discount_percent, discount_days, is_active
FROM fin_payment_terms
WHERE is_active
ORDER BY lower(name);

-- name: ListPaymentTermRefs :many
SELECT id, name, net_days, discount_percent, discount_days, is_active
FROM fin_payment_terms
WHERE id = ANY(@ids::uuid[]);

-- name: LockPaymentTermRefs :many
-- Held until the caller's transaction ends, so a term it chose cannot be deactivated or changed
-- meanwhile. Ordered by id so two callers locking several take them the same way.
SELECT id, name, net_days, discount_percent, discount_days, is_active
FROM fin_payment_terms
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR SHARE;
