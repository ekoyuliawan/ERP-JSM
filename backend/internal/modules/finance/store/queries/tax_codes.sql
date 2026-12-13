-- name: ListTaxCodes :many
SELECT id, code, name, dpp_numerator, dpp_denominator, ppn_rate::text AS ppn_rate,
       pph23_rate::text AS pph23_rate, is_active, version, updated_at, updated_by_user_id
FROM fin_tax_codes
WHERE sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active)
-- Case-insensitive, like the uniqueness of codes.
ORDER BY lower(code), id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountTaxCodes :one
SELECT count(*)
FROM fin_tax_codes
WHERE sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active);

-- name: GetTaxCode :one
SELECT id, code, name, dpp_numerator, dpp_denominator, ppn_rate::text AS ppn_rate,
       pph23_rate::text AS pph23_rate, is_active, version, updated_at, updated_by_user_id
FROM fin_tax_codes
WHERE id = @id;

-- name: InsertTaxCode :one
INSERT INTO fin_tax_codes (code, name, dpp_numerator, dpp_denominator, ppn_rate, pph23_rate,
                           created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, @dpp_numerator, @dpp_denominator, (sqlc.arg(ppn_rate)::text)::numeric,
        (sqlc.arg(pph23_rate)::text)::numeric, @now, @by, @now, @by)
RETURNING id;

-- name: LockTaxCode :one
SELECT version
FROM fin_tax_codes
WHERE id = @id
FOR UPDATE;

-- name: UpdateTaxCode :execrows
-- Only the name and status change: the ratio and rates are fixed once created.
UPDATE fin_tax_codes
SET name = @name, is_active = @is_active, version = version + 1,
    updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListTaxCodeRefs :many
SELECT id, code, name, dpp_numerator, dpp_denominator, ppn_rate::text AS ppn_rate,
       pph23_rate::text AS pph23_rate, is_active
FROM fin_tax_codes
WHERE id = ANY(@ids::uuid[]);

-- name: LockTaxCodeRefs :many
SELECT id, code, name, dpp_numerator, dpp_denominator, ppn_rate::text AS ppn_rate,
       pph23_rate::text AS pph23_rate, is_active
FROM fin_tax_codes
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: ListActiveTaxCodeRefs :many
SELECT id, code, name, dpp_numerator, dpp_denominator, ppn_rate::text AS ppn_rate,
       pph23_rate::text AS pph23_rate, is_active
FROM fin_tax_codes
WHERE is_active
ORDER BY lower(code);
