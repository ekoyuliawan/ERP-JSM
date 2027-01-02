-- Amounts and rates cross the boundary as text, so no float ever holds them; the service
-- parses them into decimals. Who created or changed a journal, and Cost Center codes, are
-- resolved through core.Service.

-- name: NextManualJournalDraftNumber :one
SELECT nextval('fin_manual_journal_draft_seq')::bigint;

-- name: InsertManualJournal :one
INSERT INTO fin_manual_journals (
    draft_code, journal_date, description, external_reference, currency_code, exchange_rate,
    created_at, created_by_user_id, updated_at, updated_by_user_id, reverses_manual_journal_id,
    reverse_next_month
) VALUES (
    @draft_code, @journal_date, @description, sqlc.narg(external_reference), @currency_code,
    sqlc.arg(exchange_rate)::numeric, @now, @by, @now, @by, sqlc.narg(reverses_manual_journal_id),
    @reverse_next_month
)
RETURNING id;

-- name: InsertManualJournalLine :execrows
-- amount_base converts at the journal header's exchange_rate, so the two cannot disagree.
INSERT INTO fin_manual_journal_lines (manual_journal_id, line_no, account_id, side, amount_tx, amount_base, cost_center_id, memo)
SELECT j.id, @line_no, sqlc.narg(account_id), @side, sqlc.narg(amount)::numeric,
       round(sqlc.narg(amount)::numeric * j.exchange_rate, 4), sqlc.narg(cost_center_id), sqlc.narg(memo)
FROM fin_manual_journals j
WHERE j.id = @manual_journal_id;

-- name: GetManualJournal :one
SELECT id, draft_code, number, journal_date, description, external_reference, status,
       currency_code, exchange_rate, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id,
       submitted_at, submitted_by_user_id, posted_at, posted_by_user_id, journal_entry_id,
       voided_at, voided_by_user_id, void_date, void_reason, reversal_journal_entry_id,
       returned_at, returned_by_user_id, return_reason,
       approved_at, approved_by_user_id, reverses_manual_journal_id, reverse_next_month,
       reversal_mark_removed_at, reversal_mark_removed_by_user_id
FROM fin_manual_journals
WHERE id = @id;

-- name: ListAccrualReversals :many
-- The accrual reversals made of a journal, voided ones too, in the order they were made. At most
-- one of them is not VOIDED.
SELECT id, draft_code, number, journal_date, status, void_date
FROM fin_manual_journals
WHERE reverses_manual_journal_id = sqlc.arg(id)::uuid
ORDER BY created_at, id;

-- name: ListManualJournalLines :many
SELECT l.account_id, COALESCE(a.code, '')::text AS account_code, COALESCE(a.name, '')::text AS account_name,
       COALESCE(a.account_type, '')::text AS account_type, l.side, l.amount_tx AS amount, l.cost_center_id, l.memo
FROM fin_manual_journal_lines l
LEFT JOIN fin_accounts a ON a.id = l.account_id
WHERE l.manual_journal_id = @manual_journal_id
ORDER BY l.line_no;

-- name: LockManualJournal :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at, reverses_manual_journal_id
FROM fin_manual_journals
WHERE id = @id
FOR UPDATE;

-- name: ChangeManualJournalStatus :execrows
-- Moves a journal from one status to another; submitted_at/by are set when it is submitted
-- and cleared when it goes back to DRAFT.
UPDATE fin_manual_journals SET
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

-- name: ApproveManualJournal :execrows
UPDATE fin_manual_journals SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostManualJournal :execrows
-- A SUBMITTED journal gets its official number and the Journal Entry posting made.
UPDATE fin_manual_journals SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidManualJournal :execrows
-- A POSTED journal records its void and the Reversing Journal Entry that undid it.
UPDATE fin_manual_journals SET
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

-- name: UpdateManualJournal :execrows
UPDATE fin_manual_journals SET
    journal_date       = @journal_date,
    description        = @description,
    external_reference = sqlc.narg(external_reference),
    reverse_next_month = @reverse_next_month,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: RemoveManualJournalReversalMark :exec
-- Outside the version and updated_at: the mark only reminds, so removing it is no change of the
-- journal. The caller has locked the row and found it Belum dibalik.
UPDATE fin_manual_journals SET
    reverse_next_month               = false,
    reversal_mark_removed_at         = sqlc.arg(now)::timestamptz,
    reversal_mark_removed_by_user_id = sqlc.arg(by)::uuid
WHERE id = @id;

-- name: DeleteManualJournalLines :exec
-- Lines may only be deleted while their journal is a DRAFT (ADR 0003).
DELETE FROM fin_manual_journal_lines l
USING fin_manual_journals j
WHERE l.manual_journal_id = j.id AND j.id = @manual_journal_id AND j.status = 'DRAFT';

-- name: DeleteManualJournal :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM fin_manual_journals
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListManualJournals :many
-- The filters are those of SummarizeManualJournals: change both.
SELECT j.id, j.draft_code, j.number, j.journal_date, j.description, j.external_reference,
       j.status, j.currency_code, j.total_debit, j.total_credit, j.provisional,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM fin_manual_journals back
               WHERE back.id = j.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM fin_manual_journals signed
               WHERE signed.id = j.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM fin_manual_journal_list j
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND j.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_manual_journals w WHERE w.id = j.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR j.status = sqlc.narg(status)::text)
  AND (sqlc.narg(date_from)::date IS NULL OR j.journal_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR j.journal_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the total debit exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR j.search_text ILIKE sqlc.narg(search_pattern)::text
       OR j.total_debit = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_manual_journals own WHERE own.id = j.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN j.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          WHEN 'UNREVERSED' THEN j.unreversed
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN j.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN j.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN j.journal_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN j.total_debit END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN j.total_debit END DESC,
    j.journal_date DESC, j.created_at DESC, j.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeManualJournals :one
-- The documents in each queue, and the total debit of the posted ones of the queue shown, on every page. The
-- filters are those of ListManualJournals: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE j.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE j.unreversed) AS unreversed_count,
       count(*) FILTER (WHERE j.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(j.total_debit) FILTER (WHERE j.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM fin_manual_journal_list j
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND j.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM fin_manual_journals w WHERE w.id = j.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR j.status = sqlc.narg(status)::text)
  AND (sqlc.narg(date_from)::date IS NULL OR j.journal_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR j.journal_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the total debit exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR j.search_text ILIKE sqlc.narg(search_pattern)::text
       OR j.total_debit = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM fin_manual_journals own WHERE own.id = j.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: CountUnreversedManualJournals :one
-- Those Belum dibalik dated before a day, as the queue of the list counts them.
SELECT count(*)
FROM fin_manual_journal_list
WHERE unreversed AND journal_date < @before::date;

-- name: ListAccountRefs :many
SELECT id, code, name
FROM fin_accounts
WHERE id = ANY(@ids::uuid[]);

-- name: ListPostableAccountRefs :many
-- The Accounts a journal line may name: active leaves, by code as the Chart of Accounts lists them.
SELECT id, code, name
FROM fin_accounts
WHERE is_postable AND is_active
ORDER BY lower(code);
