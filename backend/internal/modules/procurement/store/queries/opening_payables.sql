-- name: NextOpeningPayableDraftNumber :one
SELECT nextval('prc_opening_payable_draft_seq')::bigint;

-- name: InsertOpeningPayable :one
INSERT INTO prc_opening_payables (draft_code, document_date, notes, currency_code, exchange_rate, total,
                                  created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@draft_code, @document_date, sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(total)::numeric, @now, @by, @now, @by)
RETURNING id;

-- name: InsertOpeningPayableLine :exec
INSERT INTO prc_opening_payable_lines (opening_payable_id, line_no, vendor_id, vendor_bill_number, bill_date,
                                       due_date, outstanding_amount)
VALUES (@opening_payable_id, @line_no, @vendor_id, @vendor_bill_number, @bill_date, @due_date,
        sqlc.arg(outstanding_amount)::numeric);

-- name: GetOpeningPayable :one
SELECT id, draft_code, number, status, document_date, notes, currency_code, exchange_rate, total, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
       posted_at, posted_by_user_id, journal_entry_id,
       voided_at, voided_by_user_id, void_date, void_reason, reversal_journal_entry_id,
       returned_at, returned_by_user_id, return_reason,
       approved_at, approved_by_user_id
FROM prc_opening_payables
WHERE id = @id;

-- name: ListOpeningPayableLines :many
SELECT l.id, l.line_no, l.vendor_id, v.code AS vendor_code, v.name AS vendor_name, l.vendor_bill_number,
       l.bill_date, l.due_date, l.outstanding_amount
FROM prc_opening_payable_lines l
JOIN prc_vendors v ON v.id = l.vendor_id
WHERE l.opening_payable_id = @opening_payable_id
ORDER BY l.line_no;

-- name: LockOpeningPayable :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM prc_opening_payables
WHERE id = @id
FOR UPDATE;

-- name: UpdateOpeningPayable :execrows
UPDATE prc_opening_payables SET
    document_date      = @document_date,
    notes              = sqlc.narg(notes),
    total              = sqlc.arg(total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteOpeningPayableLines :exec
-- Lines may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM prc_opening_payable_lines l
USING prc_opening_payables o
WHERE l.opening_payable_id = o.id AND o.id = @opening_payable_id AND o.status = 'DRAFT';

-- name: DeleteOpeningPayable :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM prc_opening_payables
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListOpeningPayables :many
-- The filters are those of SummarizeOpeningPayables: change both.
SELECT o.id, o.draft_code, o.number, o.status, o.document_date, o.currency_code, o.total, o.line_count,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM prc_opening_payables back
               WHERE back.id = o.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM prc_opening_payables signed
               WHERE signed.id = o.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM prc_opening_payable_list o
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND o.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_opening_payables w WHERE w.id = o.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR o.status = sqlc.narg(status)::text)
  AND (sqlc.narg(date_from)::date IS NULL OR o.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR o.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR o.search_text ILIKE sqlc.narg(search_pattern)::text
       OR o.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_opening_payables own WHERE own.id = o.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN o.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN o.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN o.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN o.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN o.total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN o.total END DESC,
    o.document_date DESC, o.created_at DESC, o.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeOpeningPayables :one
-- The documents in each queue, and the Total of the posted ones of the queue shown, on every page. The
-- filters are those of ListOpeningPayables: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE o.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE o.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(o.total) FILTER (WHERE o.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM prc_opening_payable_list o
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND o.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_opening_payables w WHERE w.id = o.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR o.status = sqlc.narg(status)::text)
  AND (sqlc.narg(date_from)::date IS NULL OR o.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR o.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR o.search_text ILIKE sqlc.narg(search_pattern)::text
       OR o.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_opening_payables own WHERE own.id = o.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: LockVendorsOfOpeningPayable :many
-- The Vendors a draft names, in id order, held until it is saved so none is deactivated meanwhile.
SELECT id, code, is_active
FROM prc_vendors
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR SHARE;

-- name: LockVendorsOfOpeningPayableToNumber :many
-- The same Vendors, held while a Saldo Awal Utang is submitted or posted. FOR NO KEY UPDATE conflicts
-- with itself and with the FOR SHARE a Tagihan Vendor takes to be submitted or posted, so of two
-- documents claiming one bill number of a Vendor the second sees what the first wrote; it does not
-- conflict with the FOR KEY SHARE that inserting a document naming the Vendor takes. In id order, so
-- two never wait on each other in a cycle.
SELECT id, code, is_active
FROM prc_vendors
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: ListPostedOpeningBillNumbers :many
-- Rows of other POSTED Saldo Awal Utang holding one of the bill numbers for one of the Vendors, whatever
-- its case; a VOIDED document releases its numbers. The caller pairs Vendor and number.
SELECT l.vendor_id, lower(l.vendor_bill_number)::text AS number_key, o.number
FROM prc_opening_payable_lines l
JOIN prc_opening_payables o ON o.id = l.opening_payable_id
WHERE o.status = 'POSTED' AND o.id <> @id
  AND l.vendor_id = ANY(@vendor_ids::uuid[])
  AND lower(l.vendor_bill_number) IN (SELECT lower(n) FROM unnest(@numbers::text[]) AS n)
ORDER BY o.number, l.line_no;

-- name: ListAPBillsHoldingNumbers :many
-- Tagihan Vendor and Uang Muka Vendor on their way to the ledger or in it holding one of the bill numbers for one of the
-- Vendors, whatever its case. The caller pairs Vendor and number.
SELECT vendor_id, kind, lower(vendor_bill_number)::text AS number_key, COALESCE(number, draft_code)::text AS label
FROM prc_ap_bills
WHERE status IN ('SUBMITTED', 'POSTED')
  AND vendor_id = ANY(@vendor_ids::uuid[])
  AND lower(vendor_bill_number) IN (SELECT lower(n) FROM unnest(@numbers::text[]) AS n)
ORDER BY created_at, id;

-- name: ListOpeningPayablesOfVendorNumber :many
-- The Saldo Awal Utang on their way to the ledger or in it holding a bill number of the Vendor, which
-- a Tagihan Vendor may not take.
SELECT o.number, o.draft_code
FROM prc_opening_payable_lines l
JOIN prc_opening_payables o ON o.id = l.opening_payable_id
WHERE o.status IN ('SUBMITTED', 'POSTED') AND l.vendor_id = @vendor_id
  AND lower(l.vendor_bill_number) = lower(@vendor_bill_number::text)
ORDER BY o.created_at, o.id;

-- name: SubmitOpeningPayable :execrows
UPDATE prc_opening_payables SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnOpeningPayableToDraft :execrows
UPDATE prc_opening_payables SET
    status               = 'DRAFT',
    submitted_at         = NULL,
    submitted_by_user_id = NULL,
    approved_at          = NULL,
    approved_by_user_id  = NULL,
    returned_at          = sqlc.arg(now)::timestamptz,
    returned_by_user_id  = sqlc.arg(by)::uuid,
    return_reason        = sqlc.narg(return_reason),
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: ApproveOpeningPayable :execrows
UPDATE prc_opening_payables SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostOpeningPayable :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE prc_opening_payables SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidOpeningPayable :execrows
-- The document keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE prc_opening_payables SET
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

-- name: CountSubmittedOpeningPayables :one
-- A SUBMITTED document waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM prc_opening_payables
WHERE status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;
