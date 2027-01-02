-- name: NextVendorPaymentDraftNumber :one
SELECT nextval('prc_vendor_payment_draft_seq')::bigint;

-- name: InsertVendorPayment :one
INSERT INTO prc_vendor_payments (draft_code, vendor_id, cash_account_id, document_date, reference, notes,
                                 currency_code, exchange_rate, fee_account_id, fee_amount, fee_cost_center_id,
                                 created_at, created_by_user_id,
                                 updated_at, updated_by_user_id)
VALUES (@draft_code, @vendor_id, @cash_account_id, @document_date, sqlc.narg(reference), sqlc.narg(notes),
        @currency_code, sqlc.arg(exchange_rate)::numeric, sqlc.narg(fee_account_id), sqlc.narg(fee_amount)::numeric,
        sqlc.narg(fee_cost_center_id), @now, @by, @now, @by)
RETURNING id;

-- name: InsertVendorPaymentAllocation :exec
INSERT INTO prc_vendor_payment_allocations (vendor_payment_id, line_no, ap_bill_id, opening_payable_line_id, cash, discount)
VALUES (@vendor_payment_id, @line_no, sqlc.narg(ap_bill_id), sqlc.narg(opening_payable_line_id),
        sqlc.arg(cash)::numeric, sqlc.arg(discount)::numeric);

-- name: GetVendorPayment :one
-- The Vendor's account as it is now; a payment no longer DRAFT reads the frozen columns instead.
SELECT p.id, p.draft_code, p.number, p.status, p.vendor_id, v.code AS vendor_code, v.name AS vendor_name,
       v.bank_name AS current_bank_name, v.bank_account_number AS current_bank_account_number,
       v.bank_account_holder AS current_bank_account_holder,
       p.cash_account_id, p.document_date, p.reference, p.notes, p.currency_code, p.exchange_rate,
       p.fee_account_id, p.fee_amount, p.fee_cost_center_id,
       p.vendor_bank_name, p.vendor_bank_account_number, p.vendor_bank_account_holder,
       p.version, p.created_at, p.created_by_user_id, p.updated_at, p.updated_by_user_id,
       p.submitted_at, p.submitted_by_user_id, p.posted_at, p.posted_by_user_id, p.journal_entry_id,
       p.voided_at, p.voided_by_user_id, p.void_date, p.void_reason, p.reversal_journal_entry_id,
       p.returned_at, p.returned_by_user_id, p.return_reason,
       p.approved_at, p.approved_by_user_id
FROM prc_vendor_payments p
JOIN prc_vendors v ON v.id = p.vendor_id
WHERE p.id = @id;

-- name: ListVendorPaymentAllocations :many
-- Each allocation with the bill it settles, as the bill names itself: a Tagihan Vendor, or a row of a
-- Saldo Awal Utang, which is numbered by its document.
SELECT a.line_no, a.ap_bill_id, a.opening_payable_line_id, a.cash, a.discount, (a.cash + a.discount)::numeric AS settled,
       b.kind AS bill_kind,
       COALESCE(b.id, o.id)::uuid AS document_id,
       COALESCE(b.number, b.draft_code, o.number, o.draft_code)::text AS bill_number,
       COALESCE(b.vendor_bill_number, l.vendor_bill_number)::text AS vendor_bill_number,
       COALESCE(b.posting_date, o.document_date)::date AS posting_date,
       COALESCE(b.due_date, l.due_date)::date AS due_date,
       COALESCE(b.net_payable, l.outstanding_amount)::numeric AS bill_total
FROM prc_vendor_payment_allocations a
LEFT JOIN prc_ap_bills b ON b.id = a.ap_bill_id
LEFT JOIN prc_opening_payable_lines l ON l.id = a.opening_payable_line_id
LEFT JOIN prc_opening_payables o ON o.id = l.opening_payable_id
WHERE a.vendor_payment_id = @vendor_payment_id
ORDER BY a.line_no;

-- name: LockVendorPayment :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM prc_vendor_payments
WHERE id = @id
FOR UPDATE;

-- name: LockVendorToPay :one
-- FOR SHARE: the account the money goes to cannot change while the payment is submitted.
SELECT bank_name, bank_account_number, bank_account_holder
FROM prc_vendors
WHERE id = @id
FOR SHARE;

-- name: UpdateVendorPayment :execrows
UPDATE prc_vendor_payments SET
    vendor_id          = @vendor_id,
    cash_account_id    = @cash_account_id,
    document_date      = @document_date,
    reference          = sqlc.narg(reference),
    notes              = sqlc.narg(notes),
    fee_account_id     = sqlc.narg(fee_account_id),
    fee_amount         = sqlc.narg(fee_amount)::numeric,
    fee_cost_center_id = sqlc.narg(fee_cost_center_id),
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteVendorPaymentAllocations :exec
-- Allocations may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM prc_vendor_payment_allocations a
USING prc_vendor_payments p
WHERE a.vendor_payment_id = p.id AND p.id = @vendor_payment_id AND p.status = 'DRAFT';

-- name: DeleteVendorPayment :execrows
-- Only a DRAFT is deleted; its allocations go with it (ON DELETE CASCADE).
DELETE FROM prc_vendor_payments
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListVendorPayments :many
-- The filters are those of SummarizeVendorPayments: change both.
SELECT p.id, p.draft_code, p.number, p.status, p.vendor_id, p.vendor_code, p.vendor_name,
       p.cash_account_id, p.document_date, p.currency_code, p.total_cash,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM prc_vendor_payments back
               WHERE back.id = p.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM prc_vendor_payments signed
               WHERE signed.id = p.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM prc_vendor_payment_list p
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND p.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_vendor_payments w WHERE w.id = p.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status)::text)
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR p.vendor_id = sqlc.narg(vendor_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR p.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR p.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR p.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total Tunai exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR p.search_text ILIKE sqlc.narg(search_pattern)::text
       OR p.total_cash = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_vendor_payments own WHERE own.id = p.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN p.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN p.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN p.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'vendor' THEN lower(p.vendor_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-vendor' THEN lower(p.vendor_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN p.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN p.total_cash END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN p.total_cash END DESC,
    p.document_date DESC, p.created_at DESC, p.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeVendorPayments :one
-- The documents in each queue, and the Tunai of the posted ones of the queue shown, on every page. The
-- filters are those of ListVendorPayments: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE p.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE p.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(p.total_cash) FILTER (WHERE p.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM prc_vendor_payment_list p
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND p.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_vendor_payments w WHERE w.id = p.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status)::text)
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR p.vendor_id = sqlc.narg(vendor_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR p.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR p.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR p.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total Tunai exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR p.search_text ILIKE sqlc.narg(search_pattern)::text
       OR p.total_cash = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_vendor_payments own WHERE own.id = p.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: FreezeVendorPaymentBank :exec
-- The Vendor's account is frozen on a DRAFT being submitted; the submit's status write follows in
-- the same transaction.
UPDATE prc_vendor_payments SET
    vendor_bank_name           = sqlc.narg(bank_name),
    vendor_bank_account_number = sqlc.narg(bank_account_number),
    vendor_bank_account_holder = sqlc.narg(bank_account_holder)
WHERE id = @id AND status = 'DRAFT';

-- name: SubmitVendorPayment :execrows
UPDATE prc_vendor_payments SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnVendorPaymentToDraft :execrows
-- The frozen account is dropped and taken again on the next submit.
UPDATE prc_vendor_payments SET
    status                     = 'DRAFT',
    vendor_bank_name           = NULL,
    vendor_bank_account_number = NULL,
    vendor_bank_account_holder = NULL,
    submitted_at               = NULL,
    submitted_by_user_id       = NULL,
    approved_at          = NULL,
    approved_by_user_id  = NULL,
    returned_at          = sqlc.arg(now)::timestamptz,
    returned_by_user_id  = sqlc.arg(by)::uuid,
    return_reason        = sqlc.narg(return_reason),
    updated_at                 = @now,
    updated_by_user_id         = @by,
    version                    = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: ApproveVendorPayment :execrows
UPDATE prc_vendor_payments SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostVendorPayment :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE prc_vendor_payments SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidVendorPayment :execrows
-- The document keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE prc_vendor_payments SET
    status                    = 'VOIDED',
    void_date                 = sqlc.arg(void_date)::date,
    void_reason               = sqlc.arg(void_reason)::text,
    reversal_journal_entry_id = sqlc.arg(reversal_journal_entry_id)::uuid,
    voided_at                 = sqlc.arg(now)::timestamptz,
    voided_by_user_id         = sqlc.arg(by)::uuid,
    updated_at                = sqlc.arg(now)::timestamptz,
    updated_by_user_id        = sqlc.arg(by)::uuid,
    version                   = version + 1
WHERE id = @id AND version = @version AND status = 'POSTED';

-- name: CountVendorPaymentsDated :one
-- What closing a Fiscal Period asks about: those in one status dated in it.
SELECT count(*)
FROM prc_vendor_payments
WHERE status = @status AND document_date BETWEEN @from_date AND @to_date;
