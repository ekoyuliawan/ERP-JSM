-- name: ListCustomers :many
SELECT c.id, c.code, c.name, c.npwp, c.nitku, c.billing_address, c.payment_term_id,
       t.name AS payment_term_name, t.net_days AS payment_term_net_days,
       t.discount_percent AS payment_term_discount_percent, t.discount_days AS payment_term_discount_days,
       c.withholds_pph23, c.is_active, c.version, c.updated_at, c.updated_by_user_id
FROM sls_customers c
JOIN sls_payment_terms t ON t.id = c.payment_term_id
WHERE (sqlc.narg(is_active)::boolean IS NULL OR c.is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR c.code ILIKE '%' || sqlc.narg(search) || '%'
       OR c.name ILIKE '%' || sqlc.narg(search) || '%'
       OR c.npwp LIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of codes.
ORDER BY lower(c.code), c.id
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
       t.name AS payment_term_name, t.net_days AS payment_term_net_days,
       t.discount_percent AS payment_term_discount_percent, t.discount_days AS payment_term_discount_days,
       c.withholds_pph23, c.is_active, c.version, c.updated_at, c.updated_by_user_id
FROM sls_customers c
JOIN sls_payment_terms t ON t.id = c.payment_term_id
WHERE c.id = @id;

-- name: InsertCustomer :one
INSERT INTO sls_customers (code, name, npwp, nitku, billing_address, payment_term_id,
                           withholds_pph23, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, sqlc.narg(npwp), sqlc.narg(nitku), @billing_address, @payment_term_id,
        @withholds_pph23, @now, @by, @now, @by)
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
    withholds_pph23 = @withholds_pph23, is_active = @is_active, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListActiveCustomerRefs :many
SELECT c.id, c.code, c.name, c.npwp, c.nitku, c.payment_term_id,
       t.name AS payment_term_name, t.net_days AS payment_term_net_days,
       t.discount_percent AS payment_term_discount_percent, t.discount_days AS payment_term_discount_days,
       c.withholds_pph23, c.billing_address
FROM sls_customers c
JOIN sls_payment_terms t ON t.id = c.payment_term_id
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
-- The Customer and Payment Term as a submitted invoice freezes them, held until the submit ends
-- so neither can be deactivated, changed, or given another term meanwhile.
SELECT c.name, c.npwp, c.nitku, c.billing_address, c.is_active,
       t.id AS term_id, t.net_days AS term_net_days, t.discount_percent AS term_discount_percent,
       t.discount_days AS term_discount_days
FROM sls_customers c
JOIN sls_payment_terms t ON t.id = c.payment_term_id
WHERE c.id = @id
FOR SHARE OF c, t;
