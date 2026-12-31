-- Cash Disbursements (Kas Keluar) and Cash Receipts (Kas Masuk) share fin_cash_movements, told
-- apart by kind (ADR 0017). Every query names the kind it reads or writes, so one kind's id is
-- never taken for the other's. Who created or changed a document, and Cost Center codes, are
-- resolved through core.Service.

-- name: NextCashMovementDraftNumber :one
-- draft_sequence is the kind's own draft sequence, named by the code, never by a request.
SELECT nextval(sqlc.arg(draft_sequence)::text::regclass)::bigint;

-- name: InsertCashMovement :one
INSERT INTO fin_cash_movements (
    kind, draft_code, cash_account_id, document_date, counterparty, reference, notes, currency_code, exchange_rate,
    net_total, created_at, created_by_user_id, updated_at, updated_by_user_id
) VALUES (
    @kind, @draft_code, @cash_account_id, @document_date, sqlc.narg(counterparty), sqlc.narg(reference),
    sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric, sqlc.arg(net_total)::numeric,
    @now, @by, @now, @by
)
RETURNING id;

-- name: InsertCashMovementLine :execrows
INSERT INTO fin_cash_movement_lines (cash_movement_id, line_no, account_id, description, side, amount, cost_center_id)
SELECT d.id, @line_no, sqlc.narg(account_id), sqlc.narg(description), @side, sqlc.narg(amount)::numeric, sqlc.narg(cost_center_id)
FROM fin_cash_movements d
WHERE d.id = @cash_movement_id;

-- name: GetCashMovement :one
SELECT id, draft_code, number, status, cash_account_id, document_date, counterparty, reference, notes,
       currency_code, exchange_rate, net_total, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id,
       submitted_at, submitted_by_user_id, posted_at, posted_by_user_id, journal_entry_id,
       voided_at, voided_by_user_id, void_date, void_reason, reversal_journal_entry_id,
       returned_at, returned_by_user_id, return_reason,
       approved_at, approved_by_user_id
FROM fin_cash_movements
WHERE kind = @kind AND id = @id;

-- name: ListCashMovementLines :many
SELECT l.account_id, COALESCE(a.code, '')::text AS account_code, COALESCE(a.name, '')::text AS account_name,
       COALESCE(a.account_type, '')::text AS account_type, l.description, l.side, l.amount, l.cost_center_id
FROM fin_cash_movement_lines l
LEFT JOIN fin_accounts a ON a.id = l.account_id
WHERE l.cash_movement_id = @cash_movement_id
ORDER BY l.line_no;

-- name: LockCashMovement :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM fin_cash_movements
WHERE kind = @kind AND id = @id
FOR UPDATE;

-- name: ChangeCashMovementStatus :execrows
-- Moves a document from one status to another; submitted_at/by are set when it is submitted
-- and cleared when it goes back to DRAFT.
UPDATE fin_cash_movements SET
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
WHERE kind = @kind AND id = @id AND version = @version AND status = @from_status;

-- name: ApproveCashMovement :execrows
UPDATE fin_cash_movements SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE kind = @kind AND id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostCashMovement :execrows
UPDATE fin_cash_movements SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE kind = @kind AND id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCashMovement :execrows
UPDATE fin_cash_movements SET
    status                    = 'VOIDED',
    voided_at                 = sqlc.arg(now)::timestamptz,
    voided_by_user_id         = sqlc.arg(by)::uuid,
    void_date                 = sqlc.arg(void_date)::date,
    void_reason               = sqlc.arg(void_reason)::text,
    reversal_journal_entry_id = sqlc.arg(reversal_journal_entry_id)::uuid,
    updated_at                = @now,
    updated_by_user_id        = @by,
    version                   = version + 1
WHERE kind = @kind AND id = @id AND version = @version AND status = 'POSTED';

-- name: UpdateCashMovement :execrows
UPDATE fin_cash_movements SET
    cash_account_id    = @cash_account_id,
    document_date      = @document_date,
    counterparty       = sqlc.narg(counterparty),
    reference          = sqlc.narg(reference),
    notes              = sqlc.narg(notes),
    net_total          = sqlc.arg(net_total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE kind = @kind AND id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteCashMovementLines :exec
-- Lines may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM fin_cash_movement_lines l
USING fin_cash_movements d
WHERE l.cash_movement_id = d.id AND d.kind = @kind AND d.id = @cash_movement_id AND d.status = 'DRAFT';

-- name: DeleteCashMovement :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM fin_cash_movements
WHERE kind = @kind AND id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCashMovements :many
-- The filters are those of SummarizeCashMovements: change both.
SELECT d.id, d.draft_code, d.number, d.status, d.cash_account_id, c.code AS cash_account_code,
       c.name AS cash_account_name, c.kind AS cash_account_kind, c.account_id, a.code AS account_code,
       a.name AS account_name, c.allow_overdraft, c.is_active, d.document_date, d.counterparty, d.reference,
       d.currency_code, d.net_total, d.provisional,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM fin_cash_movements back
               WHERE back.id = d.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM fin_cash_movements signed
               WHERE signed.id = d.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM fin_cash_movement_list d
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND d.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_cash_movements w WHERE w.id = d.id
) approval
JOIN fin_cash_accounts c ON c.id = d.cash_account_id
JOIN fin_accounts a ON a.id = c.account_id
WHERE d.kind = @kind
  AND (sqlc.narg(status)::text IS NULL OR d.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR d.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR d.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR d.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR d.search_text ILIKE sqlc.narg(search_pattern)::text
       OR d.net_total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_cash_movements own WHERE own.id = d.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN d.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN d.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN d.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'counterparty' THEN lower(d.counterparty) END,
    CASE WHEN sqlc.arg(sort)::text = '-counterparty' THEN lower(d.counterparty) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN d.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN d.net_total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN d.net_total END DESC,
    d.document_date DESC, d.created_at DESC, d.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeCashMovements :one
-- The documents in each queue, and the Total of the posted ones of the queue shown, on every page. The
-- filters are those of ListCashMovements: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE d.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE d.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(d.net_total) FILTER (WHERE d.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM fin_cash_movement_list d
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND d.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_cash_movements w WHERE w.id = d.id
) approval
WHERE d.kind = @kind
  AND (sqlc.narg(status)::text IS NULL OR d.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR d.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR d.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR d.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR d.search_text ILIKE sqlc.narg(search_pattern)::text
       OR d.net_total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_cash_movements own WHERE own.id = d.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: CountPendingCashMovements :one
SELECT count(*)
FROM fin_cash_movements
WHERE kind = @kind AND status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;

-- name: CashAccountHasCashMovements :one
-- Whether any Kas Keluar, Kas Masuk or Transfer Kas/Bank names the Cash Account, or the Account
-- it owns already has a journal line: a document of another module, such as a Penerimaan
-- Pelanggan, names the Cash Account where finance cannot see it, but its journal shows.
SELECT EXISTS (
    SELECT 1 FROM fin_cash_movements WHERE cash_account_id = @cash_account_id
    UNION ALL
    SELECT 1 FROM fin_cash_transfers
    WHERE source_cash_account_id = @cash_account_id OR destination_cash_account_id = @cash_account_id
    UNION ALL
    SELECT 1 FROM fin_journal_entry_lines l
    JOIN fin_cash_accounts c ON c.account_id = l.account_id
    WHERE c.id = @cash_account_id
);
