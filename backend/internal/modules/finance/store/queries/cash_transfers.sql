-- Cash Transfers (Transfer Kas/Bank) in fin_cash_transfers. Who created or changed a document, and
-- Cost Center codes, are resolved through core.Service; Cash Accounts through ListCashAccountRefs.

-- name: NextCashTransferDraftNumber :one
SELECT nextval('fin_cash_transfer_draft_seq')::bigint;

-- name: InsertCashTransfer :one
INSERT INTO fin_cash_transfers (
    draft_code, source_cash_account_id, destination_cash_account_id, document_date, amount, reference, notes,
    fee_account_id, fee_amount, fee_cost_center_id, fee_bearer, currency_code, exchange_rate,
    created_at, created_by_user_id, updated_at, updated_by_user_id
) VALUES (
    @draft_code, @source_cash_account_id, @destination_cash_account_id, @document_date, sqlc.arg(amount)::numeric,
    sqlc.narg(reference), sqlc.narg(notes), sqlc.narg(fee_account_id), sqlc.narg(fee_amount)::numeric,
    sqlc.narg(fee_cost_center_id), sqlc.narg(fee_bearer), @currency_code, sqlc.arg(exchange_rate)::numeric,
    @now, @by, @now, @by
)
RETURNING id;

-- name: GetCashTransfer :one
SELECT t.id, t.draft_code, t.number, t.status, t.source_cash_account_id, t.destination_cash_account_id,
       t.document_date, t.amount, t.reference, t.notes, t.fee_account_id, fa.code AS fee_account_code,
       fa.name AS fee_account_name, t.fee_amount, t.fee_cost_center_id, t.fee_bearer,
       t.currency_code, t.exchange_rate, t.version,
       t.created_at, t.created_by_user_id, t.updated_at, t.updated_by_user_id,
       t.submitted_at, t.submitted_by_user_id, t.posted_at, t.posted_by_user_id, t.journal_entry_id,
       t.voided_at, t.voided_by_user_id, t.void_date, t.void_reason, t.reversal_journal_entry_id,
       t.returned_at, t.returned_by_user_id, t.return_reason,
       t.approved_at, t.approved_by_user_id
FROM fin_cash_transfers t
LEFT JOIN fin_accounts fa ON fa.id = t.fee_account_id
WHERE t.id = @id;

-- name: LockCashTransfer :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM fin_cash_transfers
WHERE id = @id
FOR UPDATE;

-- name: ChangeCashTransferStatus :execrows
-- Moves a document from one status to another; submitted_at/by are set when it is submitted
-- and cleared when it goes back to DRAFT.
UPDATE fin_cash_transfers SET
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

-- name: ApproveCashTransfer :execrows
UPDATE fin_cash_transfers SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostCashTransfer :execrows
UPDATE fin_cash_transfers SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCashTransfer :execrows
UPDATE fin_cash_transfers SET
    status                    = 'VOIDED',
    voided_at                 = sqlc.arg(now)::timestamptz,
    voided_by_user_id         = sqlc.arg(by)::uuid,
    void_date                 = sqlc.arg(void_date)::date,
    void_reason               = sqlc.arg(void_reason)::text,
    reversal_journal_entry_id = sqlc.arg(reversal_journal_entry_id)::uuid,
    updated_at                = @now,
    updated_by_user_id        = @by,
    version                   = version + 1
WHERE id = @id AND version = @version AND status = 'POSTED';

-- name: UpdateCashTransfer :execrows
UPDATE fin_cash_transfers SET
    source_cash_account_id      = @source_cash_account_id,
    destination_cash_account_id = @destination_cash_account_id,
    document_date               = @document_date,
    amount                      = sqlc.arg(amount)::numeric,
    reference                   = sqlc.narg(reference),
    notes                       = sqlc.narg(notes),
    fee_account_id              = sqlc.narg(fee_account_id),
    fee_amount                  = sqlc.narg(fee_amount)::numeric,
    fee_cost_center_id          = sqlc.narg(fee_cost_center_id),
    fee_bearer                  = sqlc.narg(fee_bearer),
    updated_at                  = @now,
    updated_by_user_id          = @by,
    version                     = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteCashTransfer :execrows
-- Only a DRAFT is deleted.
DELETE FROM fin_cash_transfers
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCashTransfers :many
-- cash_account_id keeps the transfers that leave from it or arrive at it.
-- The filters are those of SummarizeCashTransfers: change both.
SELECT t.id, t.draft_code, t.number, t.status, t.source_cash_account_id, t.destination_cash_account_id,
       t.document_date, t.reference, t.currency_code, t.amount,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM fin_cash_transfers back
               WHERE back.id = t.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM fin_cash_transfers signed
               WHERE signed.id = t.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM fin_cash_transfer_list t
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND t.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_cash_transfers w WHERE w.id = t.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR t.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL
       OR t.source_cash_account_id = sqlc.narg(cash_account_id)::uuid
       OR t.destination_cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR t.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR t.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Nominal exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR t.search_text ILIKE sqlc.narg(search_pattern)::text
       OR t.amount = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_cash_transfers own WHERE own.id = t.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN t.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN t.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN t.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN t.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN t.amount END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN t.amount END DESC,
    t.document_date DESC, t.created_at DESC, t.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeCashTransfers :one
-- The documents in each queue, and the Nominal of the posted ones of the queue shown, on every page. The
-- filters are those of ListCashTransfers: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE t.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE t.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(t.amount) FILTER (WHERE t.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM fin_cash_transfer_list t
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND t.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_cash_transfers w WHERE w.id = t.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR t.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL
       OR t.source_cash_account_id = sqlc.narg(cash_account_id)::uuid
       OR t.destination_cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR t.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR t.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Nominal exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR t.search_text ILIKE sqlc.narg(search_pattern)::text
       OR t.amount = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_cash_transfers own WHERE own.id = t.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: CountPendingCashTransfers :one
SELECT count(*)
FROM fin_cash_transfers
WHERE status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;

-- name: ListFeeAccountRefs :many
-- The Accounts a transfer fee may be booked to: active Akun Detail Beban that no Cash Account owns.
SELECT a.id, a.code, a.name
FROM fin_accounts a
WHERE a.is_postable AND a.is_active AND a.account_type = 'EXPENSE'
  AND NOT EXISTS (SELECT 1 FROM fin_cash_accounts c WHERE c.account_id = a.id)
ORDER BY lower(a.code);
