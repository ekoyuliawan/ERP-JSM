-- name: ListCustomers :many
SELECT c.id, c.code, c.name, c.npwp, c.nitku, c.billing_address, c.payment_term_id,
       c.withholds_pph23, c.vat_collector, c.is_active, c.version, c.created_at, c.created_by_user_id, c.updated_at, c.updated_by_user_id
FROM sls_customers c
WHERE (sqlc.narg(is_active)::boolean IS NULL OR c.is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR c.code ILIKE '%' || sqlc.narg(search) || '%'
       OR c.name ILIKE '%' || sqlc.narg(search) || '%'
       OR c.npwp LIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of codes.
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'name' THEN lower(c.name) END,
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(c.name) END DESC,
         CASE WHEN sqlc.arg(sort)::text = '-code' THEN lower(c.code) END DESC,
         lower(c.code), c.id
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
SELECT c.id, c.code, c.name, c.npwp, c.nitku, c.billing_address, c.payment_term_id,
       c.withholds_pph23, c.vat_collector, c.is_active, c.version, c.created_at, c.created_by_user_id, c.updated_at, c.updated_by_user_id
FROM sls_customers c
WHERE c.id = @id;

-- name: InsertCustomer :one
INSERT INTO sls_customers (code, name, npwp, nitku, billing_address, payment_term_id,
                           withholds_pph23, vat_collector, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, sqlc.narg(npwp), sqlc.narg(nitku), @billing_address, @payment_term_id,
        @withholds_pph23, @vat_collector, @now, @by, @now, @by)
RETURNING id;

-- name: LockCustomer :one
SELECT version, payment_term_id
FROM sls_customers
WHERE id = @id
FOR UPDATE;

-- name: UpdateCustomer :execrows
UPDATE sls_customers
SET name = @name, npwp = sqlc.narg(npwp), nitku = sqlc.narg(nitku),
    billing_address = @billing_address, payment_term_id = @payment_term_id,
    withholds_pph23 = @withholds_pph23, vat_collector = @vat_collector, is_active = @is_active, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListActiveCustomerRefs :many
SELECT c.id, c.code, c.name, c.npwp, c.nitku, c.payment_term_id,
       c.withholds_pph23, c.billing_address, c.vat_collector
FROM sls_customers c
WHERE c.is_active
ORDER BY lower(c.code);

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
-- The Customer as a submitted invoice freezes it, held until the submit ends so it can neither be
-- deactivated nor given another term meanwhile.
SELECT name, npwp, nitku, billing_address, is_active, payment_term_id, vat_collector
FROM sls_customers
WHERE id = @id
FOR SHARE;
