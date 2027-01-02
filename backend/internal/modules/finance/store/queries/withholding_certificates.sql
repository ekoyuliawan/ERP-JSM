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
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR customer_payment_number ILIKE sqlc.narg(search_pattern)::text
       OR invoice_number ILIKE sqlc.narg(search_pattern)::text
       OR number ILIKE sqlc.narg(search_pattern)::text
       OR EXISTS (SELECT 1 FROM fin_withholding_certificate_numbers n
                  WHERE n.certificate_id = fin_withholding_certificates.id AND n.number ILIKE sqlc.narg(search_pattern)::text)
       OR customer_id = ANY(sqlc.arg(search_customer_ids)::uuid[])
       OR amount = sqlc.narg(search_amount)::numeric)
ORDER BY withheld_date, customer_payment_number, line_no
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: TotalWithholdingCertificates :one
-- How many the filters leave, and the PPh 23 they hold, over every page. A voided Customer Payment
-- leaves none behind, so nothing here is to be left out.
SELECT count(*) AS certificates, COALESCE(sum(amount), 0)::numeric AS amount
FROM fin_withholding_certificates
WHERE (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR withheld_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR withheld_date <= sqlc.narg(date_to)::date)
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR customer_payment_number ILIKE sqlc.narg(search_pattern)::text
       OR invoice_number ILIKE sqlc.narg(search_pattern)::text
       OR number ILIKE sqlc.narg(search_pattern)::text
       OR EXISTS (SELECT 1 FROM fin_withholding_certificate_numbers n
                  WHERE n.certificate_id = fin_withholding_certificates.id AND n.number ILIKE sqlc.narg(search_pattern)::text)
       OR customer_id = ANY(sqlc.arg(search_customer_ids)::uuid[])
       OR amount = sqlc.narg(search_amount)::numeric);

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
-- The PENDING and CORRECTION_PENDING certificates of money received on or before as_of, per Customer, by the days
-- from that receipt to as_of. One a Credit Note took down to nothing needs no Bukti Potong and is left out.
SELECT customer_id,
       count(*)::bigint AS certificates,
       sum(amount)::numeric AS total,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date <= 30), 0)::numeric AS age_0_30,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date BETWEEN 31 AND 60), 0)::numeric AS age_31_60,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date BETWEEN 61 AND 90), 0)::numeric AS age_61_90,
       COALESCE(sum(amount) FILTER (WHERE sqlc.arg(as_of)::date - withheld_date > 90), 0)::numeric AS age_over_90
FROM fin_withholding_certificates
WHERE status IN ('PENDING', 'CORRECTION_PENDING') AND amount > 0 AND withheld_date <= sqlc.arg(as_of)::date
GROUP BY customer_id;

-- name: LockWithholdingCertificatesOfSale :many
-- The certificates a Customer withheld from one Sales Invoice and from the Uang Muka Pelanggan it deducts, held until
-- the tx ends so that no receipt or other Credit Note changes them meanwhile: one deposit is deducted by several
-- invoices. Locked in one statement in id order, as every other lock of several certificates is.
SELECT id, invoice_kind, invoice_id, amount, withheld_date, created_at, line_no
FROM fin_withholding_certificates
WHERE (invoice_kind = 'SALES_INVOICE' AND invoice_id = @invoice_id)
   OR (invoice_kind = 'CUSTOMER_DEPOSIT' AND invoice_id = ANY(@deposit_ids::uuid[]))
ORDER BY id
FOR UPDATE;

-- name: SumWithholdingCertificatesOfDeposits :many
-- What the Bukti Potong of each Uang Muka Pelanggan still hold.
SELECT invoice_id AS deposit_id, sum(amount)::numeric AS amount
FROM fin_withholding_certificates
WHERE invoice_kind = 'CUSTOMER_DEPOSIT' AND invoice_id = ANY(@deposit_ids::uuid[])
GROUP BY invoice_id;

-- name: SumWithholdingReductionsOfDeposits :many
-- What each of the Credit Notes holds off the Bukti Potong of each Uang Muka Pelanggan.
SELECT c.invoice_id AS deposit_id, r.credit_note_id, sum(r.amount)::numeric AS amount
FROM fin_withholding_certificate_reductions r
JOIN fin_withholding_certificates c ON c.id = r.certificate_id
WHERE c.invoice_kind = 'CUSTOMER_DEPOSIT' AND c.invoice_id = ANY(@deposit_ids::uuid[])
  AND r.credit_note_id = ANY(@credit_note_ids::uuid[]) AND r.restored_at IS NULL
GROUP BY c.invoice_id, r.credit_note_id;

-- name: ReduceWithholdingCertificate :exec
-- A RECEIVED certificate now worth less than the Bukti Potong in the Customer's hands waits for its correction;
-- one not yet received stays so.
UPDATE fin_withholding_certificates SET
    amount = amount - sqlc.arg(reduction)::numeric,
    status = CASE WHEN status = 'RECEIVED' THEN 'CORRECTION_PENDING' ELSE status END
WHERE id = @id;

-- name: InsertWithholdingCertificateReduction :exec
INSERT INTO fin_withholding_certificate_reductions (certificate_id, credit_note_id, credit_note_number, amount, created_at)
VALUES (@certificate_id, @credit_note_id, @credit_note_number, sqlc.arg(amount)::numeric, @now);

-- name: ListWithholdingCertificateNumbers :many
-- The Bukti Potong numbers a correction replaced, oldest first.
SELECT certificate_id, number, received_date
FROM fin_withholding_certificate_numbers
WHERE certificate_id = ANY(@ids::uuid[])
ORDER BY certificate_id, replaced_at, id;

-- name: KeepWithholdingCertificateNumbers :exec
-- The Bukti Potong the certificates hold now becomes history, before a corrected one replaces it.
INSERT INTO fin_withholding_certificate_numbers (certificate_id, number, received_date, received_at, received_by_user_id, replaced_at)
SELECT id, number, received_date, received_at, received_by_user_id, @now
FROM fin_withholding_certificates
WHERE id = ANY(@ids::uuid[]) AND status = 'CORRECTION_PENDING';

-- name: MarkWithholdingReductionsCorrected :exec
-- What the certificates lost to Credit Notes so far is in the corrected Bukti Potong from now on.
UPDATE fin_withholding_certificate_reductions SET corrected_at = @now
WHERE certificate_id = ANY(@ids::uuid[]) AND restored_at IS NULL AND corrected_at IS NULL;

-- name: ReceiveWithholdingCorrections :execrows
UPDATE fin_withholding_certificates SET
    status              = 'RECEIVED',
    number              = @number,
    received_date       = @received_date,
    received_at         = @now,
    received_by_user_id = @by
WHERE id = ANY(@ids::uuid[]) AND status = 'CORRECTION_PENDING';

-- name: ListActiveWithholdingReductionsOfPayment :many
-- The Credit Notes that still hold something off the certificates of a Customer Payment, by number.
SELECT DISTINCT r.credit_note_number
FROM fin_withholding_certificate_reductions r
JOIN fin_withholding_certificates c ON c.id = r.certificate_id
WHERE c.customer_payment_id = @customer_payment_id AND r.restored_at IS NULL
ORDER BY r.credit_note_number;

-- name: LockActiveWithholdingReductionsOfCreditNote :many
-- What a Credit Note holds off certificates, with the certificate locked until the tx ends so that no corrected Bukti Potong
-- is recorded between the check that refuses a void over it and the restoring of the amounts. The reductions are
-- locked with it, so what a receipt committed meanwhile is read as it is.
SELECT r.id, r.certificate_id, r.amount, r.corrected_at, c.number AS certificate_number
FROM fin_withholding_certificate_reductions r
JOIN fin_withholding_certificates c ON c.id = r.certificate_id
WHERE r.credit_note_id = @credit_note_id AND r.restored_at IS NULL
ORDER BY r.certificate_id
FOR UPDATE OF c, r;

-- name: RestoreWithholdingReduction :exec
-- corrected_at goes with it: a reduction can be restored while its corrected Bukti Potong was cancelled meanwhile.
UPDATE fin_withholding_certificate_reductions SET restored_at = @now, corrected_at = NULL WHERE id = @id;

-- name: AddBackToWithholdingCertificate :exec
UPDATE fin_withholding_certificates SET amount = amount + sqlc.arg(amount)::numeric WHERE id = @id;

-- name: ReceiveBackWithholdingCertificates :exec
-- A certificate waiting for a correction that nothing it lost still asks for is RECEIVED again, with the number it kept.
UPDATE fin_withholding_certificates c SET status = 'RECEIVED'
WHERE c.id = ANY(@ids::uuid[]) AND c.status = 'CORRECTION_PENDING'
  AND NOT EXISTS (SELECT 1 FROM fin_withholding_certificate_reductions r
                  WHERE r.certificate_id = c.id AND r.restored_at IS NULL AND r.corrected_at IS NULL);
