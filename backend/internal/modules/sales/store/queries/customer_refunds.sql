-- name: NextCustomerRefundDraftNumber :one
SELECT nextval('sls_customer_refund_draft_seq')::bigint;

-- name: InsertCustomerRefund :one
INSERT INTO sls_customer_refunds (draft_code, customer_id, cash_account_id, document_date, amount, reference,
                                  notes, currency_code, exchange_rate, created_at, created_by_user_id,
                                  updated_at, updated_by_user_id)
VALUES (@draft_code, @customer_id, @cash_account_id, @document_date, sqlc.arg(amount)::numeric,
        sqlc.narg(reference), sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric,
        @now, @by, @now, @by)
RETURNING id;

-- name: GetCustomerRefund :one
SELECT r.id, r.draft_code, r.number, r.status, r.customer_id, c.code AS customer_code, c.name AS customer_name,
       r.cash_account_id, r.document_date, r.amount, r.reference, r.notes, r.currency_code, r.exchange_rate,
       r.version, r.created_at, r.created_by_user_id, r.updated_at, r.updated_by_user_id,
       r.submitted_at, r.submitted_by_user_id, r.posted_at, r.posted_by_user_id, r.journal_entry_id,
       r.voided_at, r.voided_by_user_id, r.void_date, r.void_reason, r.reversal_journal_entry_id,
       r.returned_at, r.returned_by_user_id, r.return_reason,
       r.approved_at, r.approved_by_user_id
FROM sls_customer_refunds r
JOIN sls_customers c ON c.id = r.customer_id
WHERE r.id = @id;

-- name: LockCustomerRefund :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM sls_customer_refunds
WHERE id = @id
FOR UPDATE;

-- name: UpdateCustomerRefund :execrows
UPDATE sls_customer_refunds SET
    customer_id        = @customer_id,
    cash_account_id    = @cash_account_id,
    document_date      = @document_date,
    amount             = sqlc.arg(amount)::numeric,
    reference          = sqlc.narg(reference),
    notes              = sqlc.narg(notes),
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteCustomerRefund :execrows
DELETE FROM sls_customer_refunds
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCustomerRefunds :many
-- The filters are those of SummarizeCustomerRefunds: change both.
SELECT r.id, r.draft_code, r.number, r.status, r.customer_id, r.customer_code, r.customer_name,
       r.cash_account_id, r.document_date, r.currency_code, r.amount,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM sls_customer_refunds back
               WHERE back.id = r.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM sls_customer_refunds signed
               WHERE signed.id = r.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM sls_customer_refund_list r
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND r.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_customer_refunds w WHERE w.id = r.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR r.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR r.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR r.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR r.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Nominal exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR r.search_text ILIKE sqlc.narg(search_pattern)::text
       OR r.amount = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_customer_refunds own WHERE own.id = r.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN r.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN r.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN r.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'customer' THEN lower(r.customer_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-customer' THEN lower(r.customer_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN r.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN r.amount END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN r.amount END DESC,
    r.document_date DESC, r.created_at DESC, r.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeCustomerRefunds :one
-- The documents in each queue, and the Nominal of the posted ones of the queue shown, on every page. The
-- filters are those of ListCustomerRefunds: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE r.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE r.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(r.amount) FILTER (WHERE r.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM sls_customer_refund_list r
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND r.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_customer_refunds w WHERE w.id = r.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR r.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR r.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR r.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR r.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Nominal exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR r.search_text ILIKE sqlc.narg(search_pattern)::text
       OR r.amount = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_customer_refunds own WHERE own.id = r.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: ChangeCustomerRefundStatus :execrows
-- Moves a document from one status to another; submitted_at/by are set when it is submitted
-- and cleared when it goes back to DRAFT.
UPDATE sls_customer_refunds SET
    status               = @to_status,
    submitted_at         = sqlc.narg(submitted_at),
    submitted_by_user_id = sqlc.narg(submitted_by_user_id),
    -- Neither a submit nor a return leaves an Approval (ADR 0026).
    approved_at          = NULL,
    approved_by_user_id  = NULL,
    -- Set by a return to DRAFT alone, which keeps what the last one recorded otherwise.
    returned_at          = COALESCE(sqlc.narg(returned_at), returned_at),
    returned_by_user_id  = COALESCE(sqlc.narg(returned_by_user_id), returned_by_user_id),
    return_reason        = CASE WHEN sqlc.narg(returned_at)::timestamptz IS NULL THEN return_reason
                                ELSE sqlc.narg(return_reason) END,
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND version = @version AND status = @from_status;

-- name: ApproveCustomerRefund :execrows
UPDATE sls_customer_refunds SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostCustomerRefund :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE sls_customer_refunds SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCustomerRefund :execrows
-- The document keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE sls_customer_refunds SET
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

-- name: CountCustomerRefundsDated :one
-- What closing a Fiscal Period asks about: those in one status dated in it.
SELECT count(*)
FROM sls_customer_refunds
WHERE status = @status AND document_date BETWEEN @from_date AND @to_date;

-- name: DeleteCreditUsesOfRefund :exec
-- A Void of the refund that drew the credit gives it back.
DELETE FROM sls_customer_credit_uses WHERE user_refund_id = @user_refund_id;

-- name: ListCreditDrawnByRefund :many
-- The sources a refund drew credit from and how much of each, oldest source first.
SELECT (CASE WHEN u.source_payment_id IS NOT NULL THEN 'CUSTOMER_PAYMENT' ELSE 'CREDIT_NOTE' END)::text AS kind,
       COALESCE(u.source_payment_id, u.source_credit_note_id)::uuid AS source_id,
       COALESCE(p.number, n.number)::text AS source_number, u.amount
FROM sls_customer_credit_uses u
LEFT JOIN sls_customer_payments p ON p.id = u.source_payment_id
LEFT JOIN sls_credit_notes n ON n.id = u.source_credit_note_id
WHERE u.user_refund_id = @user_refund_id
ORDER BY COALESCE(p.document_date, n.document_date), COALESCE(p.posted_at, n.posted_at), COALESCE(u.source_payment_id, u.source_credit_note_id);

-- name: PendingRefundsOfCustomer :many
-- The SUBMITTED Customer Refunds of a Customer other than excluded_document_id, approved or not. They
-- draw no credit until posted, and are told so a credit is not paid back twice.
SELECT id AS customer_refund_id, draft_code, (approved_at IS NOT NULL)::boolean AS approved, amount
FROM sls_customer_refunds
WHERE customer_id = @customer_id AND status = 'SUBMITTED' AND id <> @excluded_document_id
ORDER BY draft_code, id;
