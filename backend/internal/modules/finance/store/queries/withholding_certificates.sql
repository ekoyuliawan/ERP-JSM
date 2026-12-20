-- name: InsertWithholdingCertificate :exec
INSERT INTO fin_withholding_certificates (customer_id, customer_payment_id, customer_payment_number, line_no, invoice_kind,
                                          invoice_id, invoice_number, amount, withheld_date, created_at)
VALUES (@customer_id, @customer_payment_id, @customer_payment_number, @line_no, @invoice_kind,
        @invoice_id, @invoice_number, sqlc.arg(amount)::numeric, @withheld_date, @now);

-- name: LockWithholdingCertificatesOfPayment :many
-- The certificates of a Customer Payment, held until the tx ends so that none is received between
-- the check that refuses a void over a received one and the delete of the pending ones.
SELECT id, status, number
FROM fin_withholding_certificates
WHERE customer_payment_id = @customer_payment_id
ORDER BY id
FOR UPDATE;

-- name: DeletePendingWithholdingCertificatesOfPayment :exec
-- A pending certificate that no longer means anything is not kept: its trace is the Document Trail
-- of the payment (ADR 0003 forbids deleting only ledgers and documents already POSTED).
DELETE FROM fin_withholding_certificates
WHERE customer_payment_id = @customer_payment_id AND status = 'PENDING';

-- name: ListWithholdingCertificates :many
SELECT id, customer_id, customer_payment_id, customer_payment_number, invoice_kind, invoice_id, invoice_number,
       amount, withheld_date, status, number, received_date, received_at
FROM fin_withholding_certificates
WHERE (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR withheld_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR withheld_date <= sqlc.narg(date_to)::date)
ORDER BY withheld_date, customer_payment_number, line_no
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountWithholdingCertificates :one
SELECT count(*)
FROM fin_withholding_certificates
WHERE (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR withheld_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR withheld_date <= sqlc.narg(date_to)::date);

-- name: LockWithholdingCertificates :many
-- The certificates named, in id order, held until the tx ends so that two receipts of the same
-- certificate take turns and the second finds it no longer PENDING.
SELECT id, customer_id, status
FROM fin_withholding_certificates
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR UPDATE;

-- name: ReceiveWithholdingCertificates :execrows
UPDATE fin_withholding_certificates SET
    status              = 'RECEIVED',
    number              = @number,
    received_date       = @received_date,
    received_at         = @now,
    received_by_user_id = @by
WHERE id = ANY(@ids::uuid[]) AND status = 'PENDING';

-- name: CancelWithholdingCertificateReceipts :execrows
UPDATE fin_withholding_certificates SET
    status              = 'PENDING',
    number              = NULL,
    received_date       = NULL,
    received_at         = NULL,
    received_by_user_id = NULL
WHERE id = ANY(@ids::uuid[]) AND status = 'RECEIVED';

-- name: ListWithholdingCertificatesByID :many
SELECT id, customer_id, customer_payment_id, customer_payment_number, invoice_kind, invoice_id, invoice_number,
       amount, withheld_date, status, number, received_date, received_at
FROM fin_withholding_certificates
WHERE id = ANY(@ids::uuid[])
ORDER BY withheld_date, customer_payment_number, line_no;

-- name: UnreceivedWithholdingCertificateAging :many
-- The PENDING certificates of money received on or before as_of, per Customer, by the days from
-- that receipt to as_of.
SELECT customer_id,
       count(*)::bigint AS certificates,
       sum(amount)::numeric AS total,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date <= 30), 0)::numeric AS age_0_30,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date BETWEEN 31 AND 60), 0)::numeric AS age_31_60,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date BETWEEN 61 AND 90), 0)::numeric AS age_61_90,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date > 90), 0)::numeric AS age_over_90
FROM fin_withholding_certificates
WHERE status = 'PENDING' AND withheld_date <= sqlc.arg(as_of)::date
GROUP BY customer_id;
