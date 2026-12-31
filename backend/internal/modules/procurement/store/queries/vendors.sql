-- name: ListVendors :many
SELECT v.id, v.code, v.name, v.vendor_type, v.npwp, v.nitku, v.is_pkp, v.address, v.payment_term_id,
       v.bank_name, v.bank_account_number, v.bank_account_holder, v.is_active, v.version,
       v.updated_at, v.updated_by_user_id, v.created_at, v.created_by_user_id
FROM prc_vendors v
WHERE (sqlc.narg(is_active)::boolean IS NULL OR v.is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR v.code ILIKE '%' || sqlc.narg(search) || '%'
       OR v.name ILIKE '%' || sqlc.narg(search) || '%'
       OR v.npwp LIKE '%' || sqlc.narg(search) || '%')
-- Case-insensitive, like the uniqueness of codes.
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'name' THEN lower(v.name) END,
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(v.name) END DESC,
         CASE WHEN sqlc.arg(sort)::text = '-code' THEN lower(v.code) END DESC,
         lower(v.code), v.id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountVendors :one
SELECT count(*)
FROM prc_vendors
WHERE (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
  AND (sqlc.narg(search)::text IS NULL
       OR code ILIKE '%' || sqlc.narg(search) || '%'
       OR name ILIKE '%' || sqlc.narg(search) || '%'
       OR npwp LIKE '%' || sqlc.narg(search) || '%');

-- name: GetVendor :one
SELECT v.id, v.code, v.name, v.vendor_type, v.npwp, v.nitku, v.is_pkp, v.address, v.payment_term_id,
       v.bank_name, v.bank_account_number, v.bank_account_holder, v.is_active, v.version,
       v.updated_at, v.updated_by_user_id, v.created_at, v.created_by_user_id
FROM prc_vendors v
WHERE v.id = @id;

-- name: InsertVendor :one
INSERT INTO prc_vendors (code, name, vendor_type, npwp, nitku, is_pkp, address, payment_term_id,
                         bank_name, bank_account_number, bank_account_holder,
                         created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, @vendor_type, sqlc.narg(npwp), sqlc.narg(nitku), @is_pkp, sqlc.narg(address), @payment_term_id,
        sqlc.narg(bank_name), sqlc.narg(bank_account_number), sqlc.narg(bank_account_holder),
        @now, @by, @now, @by)
RETURNING id;

-- name: LockVendor :one
SELECT version, payment_term_id
FROM prc_vendors
WHERE id = @id
FOR UPDATE;

-- name: UpdateVendor :execrows
UPDATE prc_vendors
SET name = @name, vendor_type = @vendor_type, npwp = sqlc.narg(npwp), nitku = sqlc.narg(nitku), is_pkp = @is_pkp,
    address = sqlc.narg(address), payment_term_id = @payment_term_id, bank_name = sqlc.narg(bank_name),
    bank_account_number = sqlc.narg(bank_account_number), bank_account_holder = sqlc.narg(bank_account_holder),
    is_active = @is_active, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: PaymentTermReferenced :one
-- Whether a Vendor holds the term, or an AP Bill submitted under it does: finance then keeps its
-- numbers as they are.
SELECT (EXISTS (SELECT 1 FROM prc_vendors v WHERE v.payment_term_id = @id)
        OR EXISTS (SELECT 1 FROM prc_ap_bills b WHERE b.term_id = @id::uuid))::boolean;

-- name: ListAllVendorRefs :many
-- Every Vendor, active or not: an old bill may name one no longer active.
SELECT id, code, name
FROM prc_vendors
ORDER BY lower(code);

-- name: ListBillableVendors :many
-- The active Vendors an AP Bill form may choose, with what a draft of one is worked out from.
SELECT id, code, name, vendor_type, npwp, nitku, is_pkp, payment_term_id
FROM prc_vendors
WHERE is_active
ORDER BY lower(code);

-- name: ListActiveVendorRefs :many
SELECT id, code, name
FROM prc_vendors
WHERE is_active
ORDER BY lower(code), id;
