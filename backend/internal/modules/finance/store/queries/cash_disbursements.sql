-- Who created or changed a Cash Disbursement, and Cost Center codes, are resolved through
-- core.Service.

-- name: NextCashDisbursementDraftNumber :one
SELECT nextval('fin_cash_disbursement_draft_seq')::bigint;

-- name: InsertCashDisbursement :one
INSERT INTO fin_cash_disbursements (
    draft_code, cash_account_id, document_date, payee, reference, notes, currency_code, exchange_rate, net_total,
    created_at, created_by_user_id, updated_at, updated_by_user_id
) VALUES (
    @draft_code, @cash_account_id, @document_date, sqlc.narg(payee), sqlc.narg(reference), sqlc.narg(notes),
    @currency_code, sqlc.arg(exchange_rate)::numeric, sqlc.arg(net_total)::numeric, @now, @by, @now, @by
)
RETURNING id;

-- name: InsertCashDisbursementLine :execrows
INSERT INTO fin_cash_disbursement_lines (cash_disbursement_id, line_no, account_id, description, side, amount, cost_center_id)
SELECT d.id, @line_no, @account_id, sqlc.narg(description), @side, sqlc.arg(amount)::numeric, sqlc.narg(cost_center_id)
FROM fin_cash_disbursements d
WHERE d.id = @cash_disbursement_id;

-- name: GetCashDisbursement :one
SELECT id, draft_code, number, status, cash_account_id, document_date, payee, reference, notes,
       currency_code, exchange_rate, net_total, version,
       created_at, created_by_user_id, updated_at, updated_by_user_id,
       submitted_at, submitted_by_user_id, posted_at, posted_by_user_id, journal_entry_id,
       voided_at, voided_by_user_id, void_date, void_reason, reversal_journal_entry_id
FROM fin_cash_disbursements
WHERE id = @id;

-- name: ListCashDisbursementLines :many
SELECT l.account_id, a.code AS account_code, a.name AS account_name, l.description, l.side,
       l.amount, l.cost_center_id
FROM fin_cash_disbursement_lines l
JOIN fin_accounts a ON a.id = l.account_id
WHERE l.cash_disbursement_id = @cash_disbursement_id
ORDER BY l.line_no;

-- name: LockCashDisbursement :one
SELECT status, version, journal_entry_id
FROM fin_cash_disbursements
WHERE id = @id
FOR UPDATE;

-- name: ChangeCashDisbursementStatus :execrows
-- Moves a document from one status to another; submitted_at/by are set when it is submitted
-- and cleared when it goes back to DRAFT.
UPDATE fin_cash_disbursements SET
    status               = @to_status,
    submitted_at         = sqlc.narg(submitted_at),
    submitted_by_user_id = sqlc.narg(submitted_by_user_id),
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND version = @version AND status = @from_status;

-- name: PostCashDisbursement :execrows
UPDATE fin_cash_disbursements SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCashDisbursement :execrows
UPDATE fin_cash_disbursements SET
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

-- name: UpdateCashDisbursement :execrows
UPDATE fin_cash_disbursements SET
    cash_account_id    = @cash_account_id,
    document_date      = @document_date,
    payee              = sqlc.narg(payee),
    reference          = sqlc.narg(reference),
    notes              = sqlc.narg(notes),
    net_total          = sqlc.arg(net_total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteCashDisbursementLines :exec
-- Lines may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM fin_cash_disbursement_lines l
USING fin_cash_disbursements d
WHERE l.cash_disbursement_id = d.id AND d.id = @cash_disbursement_id AND d.status = 'DRAFT';

-- name: DeleteCashDisbursement :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM fin_cash_disbursements
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCashDisbursements :many
SELECT d.id, d.draft_code, d.number, d.status, d.cash_account_id, c.code AS cash_account_code,
       c.name AS cash_account_name, c.kind AS cash_account_kind, c.account_id, a.code AS account_code,
       a.name AS account_name, c.allow_overdraft, c.is_active, d.document_date, d.payee, d.reference,
       d.currency_code, d.net_total
FROM fin_cash_disbursements d
JOIN fin_cash_accounts c ON c.id = d.cash_account_id
JOIN fin_accounts a ON a.id = c.account_id
WHERE (sqlc.narg(status)::text IS NULL OR d.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR d.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR d.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR d.document_date <= sqlc.narg(date_to)::date)
ORDER BY d.document_date DESC, d.created_at DESC, d.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountCashDisbursements :one
SELECT count(*)
FROM fin_cash_disbursements d
WHERE (sqlc.narg(status)::text IS NULL OR d.status = sqlc.narg(status)::text)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR d.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR d.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR d.document_date <= sqlc.narg(date_to)::date);

-- name: CountPendingCashDisbursements :one
SELECT count(*)
FROM fin_cash_disbursements
WHERE status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;

-- name: CashAccountHasCashDisbursements :one
SELECT EXISTS (SELECT 1 FROM fin_cash_disbursements WHERE cash_account_id = @cash_account_id);

-- name: CashAccountsOfAccounts :many
-- The Cash Account that owns each of the Accounts, for the Accounts that have one.
SELECT id, code, account_id
FROM fin_cash_accounts
WHERE account_id = ANY(@account_ids::uuid[]);
