-- The open bills (Tagihan terbuka) of the Vendors and what payments settled of them, in one place:
-- Vendor Deposits (prc_ap_bills of their own kind) and Opening Payables join them here. Utang ke
-- Vendor of a bill is total - total_pph23 - total_deductions, and only POSTED payments settle it.

-- name: LockOpenBills :many
-- The bills a payment names, in id order (a lock order every payment shares), held until its tx ends
-- so that none is voided or settled by another payment meanwhile. FOR NO KEY UPDATE conflicts with
-- the FOR UPDATE a void takes and with itself, but not with the FOR KEY SHARE that saving another
-- draft naming the bill takes.
SELECT id, COALESCE(number, draft_code)::text AS number, status, vendor_id, posting_date,
       (total - total_pph23 - total_deductions)::numeric AS net_payable
FROM prc_ap_bills
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: ReductionsOfBills :many
-- What each Vendor Payment other than excluded_payment_id takes off each bill, POSTED or VOIDED, in one
-- statement: a Void locks no bill, so one committing meanwhile is read as one or the other, never missed.
SELECT a.ap_bill_id, p.number::text AS number, p.document_date, p.void_date, (a.cash + a.discount)::numeric AS amount
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND p.id <> @excluded_payment_id AND a.ap_bill_id = ANY(@ids::uuid[]);

-- name: ListOpenBills :many
-- The POSTED bills of a Vendor in the books on or before a date that still owe something, oldest due
-- date first, with the early payment discount each froze off its Payment Term.
SELECT * FROM (
    SELECT b.id, b.number::text AS number, b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date,
           b.term_discount_percent, b.term_discount_days,
           (b.total - b.total_pph23 - b.total_deductions)::numeric AS total,
           (b.total - b.total_pph23 - b.total_deductions
            - COALESCE((SELECT sum(a.cash + a.discount)
                        FROM prc_vendor_payment_allocations a
                        JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                        WHERE p.status = 'POSTED' AND a.ap_bill_id = b.id), 0))::numeric AS outstanding
    FROM prc_ap_bills b
    WHERE b.status = 'POSTED' AND b.vendor_id = @vendor_id AND b.posting_date <= @as_of
) open_bills
WHERE outstanding > 0
ORDER BY due_date, number, id;

-- name: ListPayableVendorRefs :many
-- The Vendors a new payment may choose: the active ones, and a deactivated one that is still owed
-- something.
SELECT v.id, v.code, v.name
FROM prc_vendors v
WHERE v.is_active OR EXISTS (
    SELECT 1
    FROM prc_ap_bills b
    WHERE b.vendor_id = v.id AND b.status = 'POSTED'
      AND b.total - b.total_pph23 - b.total_deductions
          > COALESCE((SELECT sum(a.cash + a.discount)
                      FROM prc_vendor_payment_allocations a
                      JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                      WHERE p.status = 'POSTED' AND a.ap_bill_id = b.id), 0))
ORDER BY lower(v.code), v.id;

-- name: ExistingAPBillIDs :many
-- Which of the ids are bills, whatever their status.
SELECT id FROM prc_ap_bills WHERE id = ANY(@ids::uuid[]);

-- name: ListAPBillPayments :many
-- The POSTED payments that settled a bill, in the order they were posted.
SELECT p.id AS vendor_payment_id, p.number::text AS number, p.document_date, (a.cash + a.discount)::numeric AS settled
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status = 'POSTED' AND a.ap_bill_id = @ap_bill_id
ORDER BY p.posted_at, p.id;

-- name: ListVendorPaymentVoidsAfterOfAPBill :many
-- The VOIDED payments that settled a bill and were voided after void_date, with that date.
SELECT p.number::text AS number, p.void_date::date AS void_date
FROM prc_vendor_payments p
WHERE p.status = 'VOIDED' AND p.void_date > @void_date AND EXISTS (
    SELECT 1
    FROM prc_vendor_payment_allocations a
    WHERE a.vendor_payment_id = p.id AND a.ap_bill_id = @ap_bill_id)
ORDER BY p.void_date, p.number;
