-- name: ListVendorWithholdings :many
-- The POSTED Tagihan Vendor and Uang Muka Vendor of the kinds asked that withhold PPh 23, net of what their
-- deducted Uang Muka already withheld, with what it was withheld from: the amounts of the lines that withhold
-- less the value of those Uang Muka that withheld. The Vendor is the one frozen on the bill, so it is what the Bukti Potong names.
SELECT w.id, w.kind, w.number, w.vendor_id, w.vendor_code, w.vendor_name, w.vendor_npwp, w.posting_date,
       w.base, w.net_pph23, w.withholding_certificate_number, w.withholding_certificate_date
FROM (
    SELECT b.id, b.kind, b.number, b.vendor_id, v.code AS vendor_code, b.vendor_name, b.vendor_npwp, b.posting_date,
           greatest(
               (SELECT coalesce(sum(l.amount), 0) FROM prc_ap_bill_lines l WHERE l.ap_bill_id = b.id AND l.pph23_amount > 0)
               - (SELECT coalesce(sum(u.amount), 0) FROM prc_ap_bill_deposits u
                  JOIN prc_ap_bills d ON d.id = u.vendor_deposit_id
                  WHERE u.ap_bill_id = b.id AND d.total_pph23 > 0),
               0)::numeric AS base,
           (b.total_pph23 - b.total_deposit_pph23)::numeric AS net_pph23,
           b.withholding_certificate_number, b.withholding_certificate_date
    FROM prc_ap_bills b
    JOIN prc_vendors v ON v.id = b.vendor_id
    WHERE b.kind = ANY(@kinds::text[]) AND b.status = 'POSTED' AND b.total_pph23 - b.total_deposit_pph23 > 0
      AND (sqlc.narg(vendor_id)::uuid IS NULL OR b.vendor_id = sqlc.narg(vendor_id)::uuid)
      AND (sqlc.narg(recorded)::boolean IS NULL
           OR sqlc.narg(recorded)::boolean = (b.withholding_certificate_number IS NOT NULL))
      AND (sqlc.narg(posting_date_from)::date IS NULL OR b.posting_date >= sqlc.narg(posting_date_from)::date)
      AND (sqlc.narg(posting_date_to)::date IS NULL OR b.posting_date <= sqlc.narg(posting_date_to)::date)
) w
WHERE (sqlc.narg(search_pattern)::text IS NULL
       OR w.number ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_name ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_code ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_npwp ILIKE sqlc.narg(search_pattern)::text
       OR w.withholding_certificate_number ILIKE sqlc.narg(search_pattern)::text
       OR w.base = sqlc.narg(search_amount)::numeric
       OR w.net_pph23 = sqlc.narg(search_amount)::numeric)
ORDER BY w.vendor_code, w.posting_date, w.number, w.id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: TotalVendorWithholdings :one
-- The same rows as ListVendorWithholdings, all of them.
SELECT count(*) AS rows,
       coalesce(sum(w.base), 0)::numeric AS base,
       coalesce(sum(w.net_pph23), 0)::numeric AS pph23
FROM (
    SELECT b.id, b.kind, b.number, b.vendor_id, v.code AS vendor_code, b.vendor_name, b.vendor_npwp, b.posting_date,
           greatest(
               (SELECT coalesce(sum(l.amount), 0) FROM prc_ap_bill_lines l WHERE l.ap_bill_id = b.id AND l.pph23_amount > 0)
               - (SELECT coalesce(sum(u.amount), 0) FROM prc_ap_bill_deposits u
                  JOIN prc_ap_bills d ON d.id = u.vendor_deposit_id
                  WHERE u.ap_bill_id = b.id AND d.total_pph23 > 0),
               0)::numeric AS base,
           (b.total_pph23 - b.total_deposit_pph23)::numeric AS net_pph23,
           b.withholding_certificate_number, b.withholding_certificate_date
    FROM prc_ap_bills b
    JOIN prc_vendors v ON v.id = b.vendor_id
    WHERE b.kind = ANY(@kinds::text[]) AND b.status = 'POSTED' AND b.total_pph23 - b.total_deposit_pph23 > 0
      AND (sqlc.narg(vendor_id)::uuid IS NULL OR b.vendor_id = sqlc.narg(vendor_id)::uuid)
      AND (sqlc.narg(recorded)::boolean IS NULL
           OR sqlc.narg(recorded)::boolean = (b.withholding_certificate_number IS NOT NULL))
      AND (sqlc.narg(posting_date_from)::date IS NULL OR b.posting_date >= sqlc.narg(posting_date_from)::date)
      AND (sqlc.narg(posting_date_to)::date IS NULL OR b.posting_date <= sqlc.narg(posting_date_to)::date)
) w
WHERE (sqlc.narg(search_pattern)::text IS NULL
       OR w.number ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_name ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_code ILIKE sqlc.narg(search_pattern)::text
       OR w.vendor_npwp ILIKE sqlc.narg(search_pattern)::text
       OR w.withholding_certificate_number ILIKE sqlc.narg(search_pattern)::text
       OR w.base = sqlc.narg(search_amount)::numeric
       OR w.net_pph23 = sqlc.narg(search_amount)::numeric);

-- name: LockAPBillsForWithholding :many
-- Locked in id order, the order a Vendor Payment locks bills in, so the two cannot deadlock. A bill
-- locked here cannot be voided until the recording commits, and a void under way is waited for.
-- FOR NO KEY UPDATE, as LockOpenBills: saving a draft payment that names the bill is not held up.
SELECT id, vendor_id, status, (total_pph23 - total_deposit_pph23)::numeric AS net_pph23, withholding_certificate_number
FROM prc_ap_bills
WHERE id = ANY(@ids::uuid[]) AND kind = ANY(@kinds::text[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: RecordAPBillWithholdingCertificates :execrows
-- Outside the version and updated_at: a Bukti Potong is a tax note on the bill, not a change of it.
UPDATE prc_ap_bills SET
    withholding_certificate_number              = sqlc.arg(number)::text,
    withholding_certificate_date                = sqlc.arg(date)::date,
    withholding_certificate_recorded_at         = sqlc.arg(now)::timestamptz,
    withholding_certificate_recorded_by_user_id = sqlc.arg(by)::uuid
WHERE id = ANY(@ids::uuid[]) AND kind = ANY(@kinds::text[]) AND status = 'POSTED' AND withholding_certificate_number IS NULL;

-- name: CancelAPBillWithholdingCertificates :execrows
UPDATE prc_ap_bills SET
    withholding_certificate_number              = NULL,
    withholding_certificate_date                = NULL,
    withholding_certificate_recorded_at         = NULL,
    withholding_certificate_recorded_by_user_id = NULL
WHERE id = ANY(@ids::uuid[]) AND kind = ANY(@kinds::text[]) AND withholding_certificate_number IS NOT NULL;

-- name: GetAPBillWithholdingNumber :one
SELECT withholding_certificate_number
FROM prc_ap_bills
WHERE id = @id AND kind = @kind;
