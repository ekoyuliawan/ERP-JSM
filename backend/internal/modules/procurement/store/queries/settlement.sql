-- The open bills (Tagihan terbuka) of the Vendors and what payments settled of them, in one place: the
-- Tagihan Vendor and Uang Muka Vendor (one table) and the rows of Saldo Awal Utang. Utang ke Vendor of a Tagihan is its net_payable, of an old
-- bill its Sisa tagihan, and only POSTED payments settle either.

-- name: LockOpenBills :many
-- The Tagihan Vendor and Uang Muka Vendor a payment names, in id order (a lock order every payment shares), held until its
-- tx ends so that none is voided or settled by another payment meanwhile. FOR NO KEY UPDATE conflicts
-- with the FOR UPDATE a void takes and with itself, but not with the FOR KEY SHARE that saving another
-- draft naming the bill takes.
SELECT id, COALESCE(number, draft_code)::text AS number, status, vendor_id, posting_date,
       net_payable
FROM prc_ap_bills
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: LockOpeningBills :many
-- The rows of Saldo Awal Utang a payment names, in id order and after its Tagihan Vendor: each row is
-- held FOR NO KEY UPDATE and its document FOR SHARE, which a void of the document waits for.
-- document_date is when the old bill entered the books, not its own old bill_date.
SELECT l.id, COALESCE(o.number, o.draft_code)::text AS document_number, o.status, l.vendor_id, l.vendor_bill_number,
       o.document_date, l.outstanding_amount
FROM prc_opening_payable_lines l
JOIN prc_opening_payables o ON o.id = l.opening_payable_id
WHERE l.id = ANY(@ids::uuid[])
ORDER BY l.id
FOR NO KEY UPDATE OF l
FOR SHARE OF o;

-- name: ReductionsOfBills :many
-- What each Vendor Payment other than excluded_payment_id takes off each open bill, POSTED or VOIDED, in
-- one statement: a Void locks no bill, so one committing meanwhile is read as one or the other, never missed.
SELECT COALESCE(a.ap_bill_id, a.opening_payable_line_id)::uuid AS bill_id, p.number::text AS number, p.document_date,
       p.void_date, (a.cash + a.discount)::numeric AS amount
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND p.id <> @excluded_payment_id
  AND (a.ap_bill_id = ANY(@ids::uuid[]) OR a.opening_payable_line_id = ANY(@ids::uuid[]));

-- name: ListOpenBills :many
-- The POSTED Tagihan Vendor and old bills of a Vendor in the books on or before a date (a Tagihan from
-- its posting date, an old bill from the date of its Saldo Awal Utang) that still owe something, oldest
-- due date first. A Tagihan carries the early payment discount it froze off its Payment Term; an old
-- bill has none. An old bill's number is that of its Saldo Awal Utang.
SELECT * FROM (
    SELECT b.kind, b.id, b.number::text AS number, b.vendor_bill_number,
           b.bill_date, b.posting_date, b.due_date, b.term_discount_percent, b.term_discount_days,
           b.net_payable::numeric AS total,
           (b.net_payable
            - COALESCE((SELECT sum(a.cash + a.discount)
                        FROM prc_vendor_payment_allocations a
                        JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                        WHERE p.status = 'POSTED' AND a.ap_bill_id = b.id), 0))::numeric AS outstanding
    FROM prc_ap_bills b
    WHERE b.status = 'POSTED' AND b.vendor_id = @vendor_id AND b.posting_date <= @as_of
    UNION ALL
    SELECT 'OPENING_PAYABLE'::text, l.id, o.number::text, l.vendor_bill_number,
           l.bill_date, o.document_date, l.due_date, NULL, NULL,
           l.outstanding_amount,
           (l.outstanding_amount
            - COALESCE((SELECT sum(a.cash + a.discount)
                        FROM prc_vendor_payment_allocations a
                        JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                        WHERE p.status = 'POSTED' AND a.opening_payable_line_id = l.id), 0))::numeric
    FROM prc_opening_payable_lines l
    JOIN prc_opening_payables o ON o.id = l.opening_payable_id
    WHERE o.status = 'POSTED' AND l.vendor_id = @vendor_id AND o.document_date <= @as_of
) open_bills
WHERE outstanding > 0
ORDER BY due_date, number, vendor_bill_number, id;

-- name: ListPayableVendorRefs :many
-- The Vendors a new payment may choose: the active ones, and a deactivated one that is still owed
-- something.
SELECT v.id, v.code, v.name
FROM prc_vendors v
WHERE v.is_active OR EXISTS (
    SELECT 1
    FROM prc_ap_bills b
    WHERE b.vendor_id = v.id AND b.status = 'POSTED'
      AND b.net_payable
          > COALESCE((SELECT sum(a.cash + a.discount)
                      FROM prc_vendor_payment_allocations a
                      JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                      WHERE p.status = 'POSTED' AND a.ap_bill_id = b.id), 0))
   OR EXISTS (
    SELECT 1
    FROM prc_opening_payable_lines l
    JOIN prc_opening_payables o ON o.id = l.opening_payable_id
    WHERE l.vendor_id = v.id AND o.status = 'POSTED'
      AND l.outstanding_amount
          > COALESCE((SELECT sum(a.cash + a.discount)
                      FROM prc_vendor_payment_allocations a
                      JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
                      WHERE p.status = 'POSTED' AND a.opening_payable_line_id = l.id), 0))
ORDER BY lower(v.code), v.id;

-- name: ExistingAPBillIDs :many
-- Which of the ids are documents of the kind, whatever their status.
SELECT id FROM prc_ap_bills WHERE id = ANY(@ids::uuid[]) AND kind = @kind;

-- name: ExistingOpeningLineIDs :many
-- Which of the ids are rows of a posted Saldo Awal Utang, voided since or not: a Draf's rows are
-- replaced or deleted with it, so no allocation may hold one.
SELECT l.id
FROM prc_opening_payable_lines l
JOIN prc_opening_payables o ON o.id = l.opening_payable_id
WHERE l.id = ANY(@ids::uuid[]) AND o.status IN ('POSTED', 'VOIDED');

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

-- name: ListOpeningPayableSettlements :many
-- The POSTED payments that settled each old bill of a Saldo Awal Utang, in the order they were posted.
SELECT l.line_no, p.id AS vendor_payment_id, p.number::text AS number, p.document_date, (a.cash + a.discount)::numeric AS settled
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
JOIN prc_opening_payable_lines l ON l.id = a.opening_payable_line_id
WHERE p.status = 'POSTED' AND l.opening_payable_id = @opening_payable_id
ORDER BY l.line_no, p.posted_at, p.id;

-- name: ListPostedVendorPaymentNumbersOfOpeningPayable :many
-- The numbers of the POSTED payments that settled any old bill of a Saldo Awal Utang.
SELECT DISTINCT p.number::text AS number
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
JOIN prc_opening_payable_lines l ON l.id = a.opening_payable_line_id
WHERE p.status = 'POSTED' AND l.opening_payable_id = @opening_payable_id
ORDER BY 1;

-- name: ListVendorPaymentVoidsAfterOfOpeningPayable :many
-- The VOIDED payments that settled any old bill of a Saldo Awal Utang and were voided after void_date,
-- with that date: a void of the document dated before them would take its credit away while their debit
-- still stands.
SELECT p.number::text AS number, p.void_date::date AS void_date
FROM prc_vendor_payments p
WHERE p.status = 'VOIDED' AND p.void_date > @void_date AND EXISTS (
    SELECT 1
    FROM prc_vendor_payment_allocations a
    JOIN prc_opening_payable_lines l ON l.id = a.opening_payable_line_id
    WHERE a.vendor_payment_id = p.id AND l.opening_payable_id = @opening_payable_id)
ORDER BY p.void_date, p.number;

-- name: ListAgingBills :many
-- What each Tagihan Vendor, Uang Muka Vendor and old bill still owed on as_of, as the ledger stood that
-- day: a document counts from the date its Journal Entry was written (a Tagihan or Uang Muka from its
-- posting date, an old bill from the date of its Saldo Awal Utang) until the date its reversal was, so a
-- VOIDED document counts on days before its void date. A payment settles from its document date, and a
-- VOIDED one settled until its void date. Ordered by Vendor code, then oldest due date first.
WITH settled AS (
    SELECT a.ap_bill_id, a.opening_payable_line_id, a.cash + a.discount AS amount
    FROM prc_vendor_payment_allocations a
    JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
    WHERE p.document_date <= @as_of::date AND (p.status = 'POSTED' OR (p.status = 'VOIDED' AND p.void_date > @as_of::date))
)
SELECT * FROM (
    SELECT v.id AS vendor_id, v.code AS vendor_code, v.name AS vendor_name, b.kind, b.id, b.number::text AS number,
           b.vendor_bill_number, b.bill_date, b.due_date,
           (b.net_payable - COALESCE((SELECT sum(s.amount) FROM settled s WHERE s.ap_bill_id = b.id), 0))::numeric AS outstanding
    FROM prc_ap_bills b
    JOIN prc_vendors v ON v.id = b.vendor_id
    WHERE b.posting_date <= @as_of::date AND (b.status = 'POSTED' OR (b.status = 'VOIDED' AND b.void_date > @as_of::date))
    UNION ALL
    SELECT v.id, v.code, v.name, 'OPENING_PAYABLE'::text, l.id, o.number::text, l.vendor_bill_number, l.bill_date, l.due_date,
           (l.outstanding_amount - COALESCE((SELECT sum(s.amount) FROM settled s WHERE s.opening_payable_line_id = l.id), 0))::numeric
    FROM prc_opening_payable_lines l
    JOIN prc_opening_payables o ON o.id = l.opening_payable_id
    JOIN prc_vendors v ON v.id = l.vendor_id
    WHERE o.document_date <= @as_of::date AND (o.status = 'POSTED' OR (o.status = 'VOIDED' AND o.void_date > @as_of::date))
) owed
WHERE outstanding > 0
ORDER BY lower(vendor_code), vendor_id, due_date, number, vendor_bill_number, id;
