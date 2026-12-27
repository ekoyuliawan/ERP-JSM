-- The Uang Muka Vendor a Tagihan Vendor deducts (spec #436). What is left of a deposit is its Nominal
-- (subtotal) less the value deducted by POSTED bills, worked out and never stored.

-- name: InsertAPBillDeposit :exec
INSERT INTO prc_ap_bill_deposits (ap_bill_id, line_no, vendor_deposit_id, amount, ppn_amount, pph23_amount)
VALUES (@ap_bill_id, @line_no, @vendor_deposit_id, sqlc.arg(amount)::numeric, sqlc.arg(ppn_amount)::numeric,
        sqlc.arg(pph23_amount)::numeric);

-- name: DeleteAPBillDeposits :exec
-- Like lines, only while their bill is a DRAFT (ADR 0003).
DELETE FROM prc_ap_bill_deposits u
USING prc_ap_bills b
WHERE u.ap_bill_id = b.id AND b.id = @ap_bill_id AND b.status = 'DRAFT';

-- name: ListAPBillDeposits :many
SELECT u.line_no, u.vendor_deposit_id, u.amount, u.ppn_amount, u.pph23_amount,
       COALESCE(d.number, d.draft_code)::text AS number, d.vendor_bill_number
FROM prc_ap_bill_deposits u
JOIN prc_ap_bills d ON d.id = u.vendor_deposit_id
WHERE u.ap_bill_id = @ap_bill_id
ORDER BY u.line_no;

-- name: SetAPBillDepositShare :exec
-- The PPN and PPh 23 a deducted deposit takes with it, worked out again at submit and post.
UPDATE prc_ap_bill_deposits SET ppn_amount = sqlc.arg(ppn_amount)::numeric, pph23_amount = sqlc.arg(pph23_amount)::numeric
WHERE ap_bill_id = @ap_bill_id AND line_no = @line_no;

-- name: SetAPBillDepositTotals :exec
UPDATE prc_ap_bills SET
    total_deposit_ppn   = sqlc.arg(total_deposit_ppn)::numeric,
    total_deposit_pph23 = sqlc.arg(total_deposit_pph23)::numeric
WHERE id = @id;

-- name: LockVendorDeposits :many
-- The Uang Muka Vendor named, in id order (a lock order every user of them shares), held until tx ends
-- so none is deducted, paid, or voided meanwhile. FOR NO KEY UPDATE conflicts with itself and with the
-- FOR UPDATE a void takes, but not with the FOR KEY SHARE that saving a draft naming one takes.
SELECT d.id, COALESCE(d.number, d.draft_code)::text AS number, d.status, d.vendor_id, d.posting_date, d.vendor_bill_number,
       d.subtotal, d.total_ppn, d.total_pph23, d.net_payable::numeric AS net_payable, d.deposit_account_id,
       (SELECT l.ppn_creditable FROM prc_ap_bill_lines l WHERE l.ap_bill_id = d.id AND l.line_no = 1)::boolean AS ppn_creditable
FROM prc_ap_bills d
WHERE d.id = ANY(@ids::uuid[]) AND d.kind = 'VENDOR_DEPOSIT'
ORDER BY d.id
FOR NO KEY UPDATE;

-- name: ListDepositDeductions :many
-- What each Tagihan Vendor other than excluded_bill_id deducts of each deposit, POSTED or VOIDED, in one
-- statement: a Void locks no deposit, so one committing meanwhile is read as one or the other, never missed.
SELECT u.vendor_deposit_id, u.ap_bill_id, b.number::text AS number, b.posting_date, b.void_date,
       u.amount, u.ppn_amount, u.pph23_amount
FROM prc_ap_bill_deposits u
JOIN prc_ap_bills b ON b.id = u.ap_bill_id
WHERE u.vendor_deposit_id = ANY(@ids::uuid[]) AND b.status IN ('POSTED', 'VOIDED') AND b.id <> @excluded_bill_id
ORDER BY b.posting_date, b.number;

-- name: ListDepositPayments :many
-- The POSTED payments of the deposits, in the order of their dates.
SELECT a.ap_bill_id::uuid AS vendor_deposit_id, p.document_date, (a.cash + a.discount)::numeric AS settled
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status = 'POSTED' AND a.ap_bill_id = ANY(@ids::uuid[])
ORDER BY a.ap_bill_id, p.document_date;

-- name: ListDepositIDsOfPayment :many
SELECT b.id
FROM prc_vendor_payment_allocations a
JOIN prc_ap_bills b ON b.id = a.ap_bill_id
WHERE a.vendor_payment_id = @vendor_payment_id AND b.kind = 'VENDOR_DEPOSIT';

-- name: ListPostedVendorDeposits :many
-- The POSTED Uang Muka Vendor of a Vendor, oldest first.
SELECT d.id, d.number::text AS number, d.vendor_bill_number, d.posting_date, d.subtotal, d.total_ppn, d.total_pph23,
       d.net_payable::numeric AS net_payable, l.description
FROM prc_ap_bills d
JOIN prc_ap_bill_lines l ON l.ap_bill_id = d.id AND l.line_no = 1
WHERE d.kind = 'VENDOR_DEPOSIT' AND d.status = 'POSTED' AND d.vendor_id = @vendor_id
ORDER BY d.posting_date, d.number, d.id;

-- name: SetVendorDepositAccount :exec
UPDATE prc_ap_bills SET deposit_account_id = $2 WHERE id = $1 AND kind = 'VENDOR_DEPOSIT';
