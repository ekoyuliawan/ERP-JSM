-- name: ListPaymentTerms :many
SELECT id, name, net_days, discount_percent, discount_days, is_active, version, updated_at, updated_by_user_id
FROM sls_payment_terms
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL OR name ILIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of names.
ORDER BY lower(name), id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountPaymentTerms :one
SELECT count(*)
FROM sls_payment_terms
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL OR name ILIKE '%' || sqlc.narg(search) || '%');

-- name: GetPaymentTerm :one
SELECT id, name, net_days, discount_percent, discount_days, is_active, version, updated_at, updated_by_user_id
FROM sls_payment_terms
WHERE id = @id;

-- name: InsertPaymentTerm :one
INSERT INTO sls_payment_terms (name, net_days, discount_percent, discount_days,
                               created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@name, @net_days, sqlc.narg(discount_percent)::numeric, sqlc.narg(discount_days),
        @now, @by, @now, @by)
RETURNING id;

-- name: LockPaymentTerm :one
SELECT name, net_days, discount_percent, discount_days, version
FROM sls_payment_terms
WHERE id = @id
FOR UPDATE;

-- name: UpdatePaymentTerm :execrows
UPDATE sls_payment_terms
SET name = @name, net_days = @net_days, discount_percent = sqlc.narg(discount_percent)::numeric,
    discount_days = sqlc.narg(discount_days), is_active = @is_active, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: PaymentTermInUse :one
-- Whether a Customer refers to the term, or a submitted invoice was made under it: its numbers are
-- then fixed.
SELECT (EXISTS (SELECT 1 FROM sls_customers WHERE payment_term_id = @id)
    OR EXISTS (SELECT 1 FROM sls_sales_invoices WHERE term_id = @id))::boolean;

-- name: ListActivePaymentTermRefs :many
SELECT id, name, net_days, discount_percent, discount_days
FROM sls_payment_terms
WHERE is_active
ORDER BY lower(name);

-- name: LockPaymentTermToAssign :one
-- Held until the saving transaction ends, so the term cannot be deactivated or changed meanwhile.
SELECT is_active
FROM sls_payment_terms
WHERE id = @id
FOR SHARE;
