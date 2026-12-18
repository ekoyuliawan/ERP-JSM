-- name: ListCustomers :many
SELECT id, code, name, npwp, nitku, billing_address, payment_term_days, withholds_pph23, is_active, version,
       updated_at, updated_by_user_id
FROM sls_customers
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR code ILIKE '%' || sqlc.narg(search) || '%'
       OR name ILIKE '%' || sqlc.narg(search) || '%'
       OR npwp LIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of codes.
ORDER BY lower(code), id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountCustomers :one
SELECT count(*)
FROM sls_customers
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR code ILIKE '%' || sqlc.narg(search) || '%'
       OR name ILIKE '%' || sqlc.narg(search) || '%'
       OR npwp LIKE '%' || sqlc.narg(search) || '%');

-- name: GetCustomer :one
SELECT id, code, name, npwp, nitku, billing_address, payment_term_days, withholds_pph23, is_active, version,
       updated_at, updated_by_user_id
FROM sls_customers
WHERE id = @id;

-- name: InsertCustomer :one
INSERT INTO sls_customers (code, name, npwp, nitku, billing_address, payment_term_days,
                           withholds_pph23, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, sqlc.narg(npwp), sqlc.narg(nitku), @billing_address, @payment_term_days,
        @withholds_pph23, @now, @by, @now, @by)
RETURNING id;

-- name: LockCustomer :one
SELECT version
FROM sls_customers
WHERE id = @id
FOR UPDATE;

-- name: UpdateCustomer :execrows
UPDATE sls_customers
SET name = @name, npwp = sqlc.narg(npwp), nitku = sqlc.narg(nitku),
    billing_address = @billing_address, payment_term_days = @payment_term_days,
    withholds_pph23 = @withholds_pph23, is_active = @is_active, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListActiveCustomerRefs :many
SELECT id, code, name, npwp, nitku, payment_term_days, withholds_pph23
FROM sls_customers
WHERE is_active
ORDER BY lower(code);

-- name: ListAllCustomerRefs :many
-- Every Customer, active or not: an old invoice may name one no longer active.
SELECT id, code, name
FROM sls_customers
ORDER BY lower(code);

-- name: LockCustomerActivity :one
-- Held until the saving transaction ends, so the Customer cannot be deactivated meanwhile.
SELECT is_active
FROM sls_customers
WHERE id = @id
FOR SHARE;

-- name: LockCustomerToBill :one
-- The Customer as a submitted invoice freezes it, held until the submit ends so it cannot be
-- deactivated meanwhile.
SELECT name, npwp, nitku, billing_address, is_active
FROM sls_customers
WHERE id = @id
FOR SHARE;
