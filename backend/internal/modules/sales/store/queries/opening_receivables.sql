-- name: NextOpeningReceivableDraftNumber :one
SELECT nextval('sls_opening_receivable_draft_seq')::bigint;

-- name: InsertOpeningReceivable :one
INSERT INTO sls_opening_receivables (draft_code, document_date, notes, currency_code, exchange_rate, total,
                                     created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@draft_code, @document_date, sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(total)::numeric, @now, @by, @now, @by)
RETURNING id;

-- name: InsertOpeningReceivableLine :exec
INSERT INTO sls_opening_receivable_lines (opening_receivable_id, line_no, customer_id, invoice_number, invoice_date,
                                          due_date, outstanding_amount, estimated_pph23)
VALUES (@opening_receivable_id, @line_no, @customer_id, @invoice_number, @invoice_date, @due_date,
        sqlc.arg(outstanding_amount)::numeric, sqlc.arg(estimated_pph23)::numeric);

-- name: GetOpeningReceivable :one
SELECT id, draft_code, number, status, document_date, notes, currency_code, exchange_rate, total, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
       posted_at, posted_by_user_id, journal_entry_id,
       voided_at, voided_by_user_id, void_date, void_reason, reversal_journal_entry_id,
       returned_at, returned_by_user_id, return_reason,
       approved_at, approved_by_user_id
FROM sls_opening_receivables
WHERE id = @id;

-- name: ListOpeningReceivableLines :many
SELECT l.id, l.line_no, l.customer_id, c.code AS customer_code, c.name AS customer_name, l.invoice_number,
       l.invoice_date, l.due_date, l.outstanding_amount, l.estimated_pph23
FROM sls_opening_receivable_lines l
JOIN sls_customers c ON c.id = l.customer_id
WHERE l.opening_receivable_id = @opening_receivable_id
ORDER BY l.line_no;

-- name: LockOpeningReceivable :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM sls_opening_receivables
WHERE id = @id
FOR UPDATE;

-- name: UpdateOpeningReceivable :execrows
UPDATE sls_opening_receivables SET
    document_date      = @document_date,
    notes              = sqlc.narg(notes),
    total              = sqlc.arg(total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteOpeningReceivableLines :exec
-- Lines may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM sls_opening_receivable_lines l
USING sls_opening_receivables r
WHERE l.opening_receivable_id = r.id AND r.id = @opening_receivable_id AND r.status = 'DRAFT';

-- name: DeleteOpeningReceivable :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM sls_opening_receivables
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListOpeningReceivables :many
-- The filters are those of SummarizeOpeningReceivables, and its queues those counted there: change both.
SELECT o.id, o.draft_code, o.number, o.status, o.document_date, o.currency_code, o.total, o.line_count,
       -- Of the oldest old invoice still owed; 0 when none is past due.
       COALESCE(CASE WHEN o.status = 'POSTED' AND o.oldest_due < sqlc.arg(today)::date
                     THEN sqlc.arg(today)::date - o.oldest_due END, 0)::integer AS days_overdue,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM sls_opening_receivables back
               WHERE back.id = o.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM sls_opening_receivables signed
               WHERE signed.id = o.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM sls_opening_receivable_list o
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND o.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_opening_receivables w WHERE w.id = o.id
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
       OR EXISTS (SELECT 1 FROM sls_opening_receivables own WHERE own.id = o.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'OPEN' THEN o.status = 'POSTED' AND o.outstanding > 0
          WHEN 'OVERDUE' THEN o.status = 'POSTED' AND o.oldest_due < sqlc.arg(today)::date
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
    CASE WHEN sqlc.arg(sort)::text = 'due_date' AND o.status = 'POSTED' THEN o.oldest_due END ASC NULLS LAST,
    CASE WHEN sqlc.arg(sort)::text = '-due_date' AND o.status = 'POSTED' THEN o.oldest_due END DESC NULLS LAST,
    o.document_date DESC, o.created_at DESC, o.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeOpeningReceivables :one
-- The documents in each queue, and the Total and Sisa of the posted ones of the queue shown, on every
-- page. The filters are those of ListOpeningReceivables: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE o.status = 'POSTED' AND o.outstanding > 0) AS open_count,
       count(*) FILTER (WHERE o.status = 'POSTED' AND o.oldest_due < sqlc.arg(today)::date) AS overdue_count,
       count(*) FILTER (WHERE o.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE o.status = 'POSTED' AND shown.is_shown) AS posted_count,
       COALESCE(sum(o.total) FILTER (WHERE o.status = 'POSTED' AND shown.is_shown), 0)::numeric AS posted_total,
       COALESCE(sum(o.outstanding) FILTER (WHERE o.status = 'POSTED' AND shown.is_shown), 0)::numeric
           AS posted_outstanding
FROM sls_opening_receivable_list o
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND o.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_opening_receivables w WHERE w.id = o.id
) approval
CROSS JOIN LATERAL (
    SELECT CASE sqlc.arg(queue)::text
               WHEN 'OPEN' THEN o.outstanding > 0
               WHEN 'OVERDUE' THEN COALESCE(o.oldest_due < sqlc.arg(today)::date, false)
               WHEN 'SUBMITTED' THEN false
               WHEN 'AWAITING_APPROVAL' THEN false
               ELSE true
           END AS is_shown
) shown
WHERE (sqlc.narg(status)::text IS NULL OR o.status = sqlc.narg(status)::text)
  AND (sqlc.narg(date_from)::date IS NULL OR o.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR o.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR o.search_text ILIKE sqlc.narg(search_pattern)::text
       OR o.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_opening_receivables own WHERE own.id = o.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: LockOpeningCustomersShared :many
-- The Customers an Opening Receivable names, in id order, held until the submit ends so none is
-- deactivated meanwhile.
SELECT id, code, is_active
FROM sls_customers
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR SHARE;

-- name: LockOpeningCustomersExclusive :many
-- The same Customers, locked so that two documents whose checks read what the other writes wait for
-- each other, the second seeing the first's rows: two Opening Receivables posting an old invoice
-- number of one Customer (GLOSSARY: Opening Receivable), and two documents taking one Customer's
-- credit, a payment or refund posting or a source of credit being voided (GLOSSARY: Customer Credit).
-- In id order, so two posts never wait on each other in a cycle. FOR NO KEY UPDATE conflicts with
-- itself and with FOR SHARE, but not with the FOR KEY SHARE that inserting a document naming the
-- Customer takes. Saving a payment or refund draft takes FOR SHARE and so waits for it, after the
-- Cash Account (partyFieldErrors).
SELECT id, code, is_active
FROM sls_customers
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: ListPostedOldInvoiceNumbers :many
-- Rows of other POSTED Opening Receivables holding an old invoice number of a Customer; a VOIDED
-- document releases its numbers. The caller pairs Customer and number.
SELECT l.customer_id, l.invoice_number, r.number
FROM sls_opening_receivable_lines l
JOIN sls_opening_receivables r ON r.id = l.opening_receivable_id
WHERE r.status = 'POSTED' AND r.id <> @id
  AND l.customer_id = ANY(@customer_ids::uuid[])
  AND l.invoice_number = ANY(@invoice_numbers::text[])
ORDER BY r.number, l.line_no;

-- name: SubmitOpeningReceivable :execrows
UPDATE sls_opening_receivables SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnOpeningReceivableToDraft :execrows
UPDATE sls_opening_receivables SET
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

-- name: ApproveOpeningReceivable :execrows
UPDATE sls_opening_receivables SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostOpeningReceivable :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE sls_opening_receivables SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidOpeningReceivable :execrows
-- The document keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE sls_opening_receivables SET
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

-- name: CountSubmittedOpeningReceivables :one
-- A SUBMITTED document waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM sls_opening_receivables
WHERE status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;
