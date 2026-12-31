-- name: ListCashAccounts :many
SELECT c.id, c.code, c.name, c.kind, c.bank_name, c.account_number, c.account_holder, c.account_id,
       a.code AS account_code, a.name AS account_name, c.allow_overdraft, c.is_active, c.version,
       c.updated_at, c.updated_by_user_id
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE sqlc.narg(is_active)::boolean IS NULL OR c.is_active = sqlc.narg(is_active)
-- Case-insensitive, like the uniqueness of codes.
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'name' THEN lower(c.name) END,
         CASE WHEN sqlc.arg(sort)::text = '-name' THEN lower(c.name) END DESC,
         CASE WHEN sqlc.arg(sort)::text = '-code' THEN lower(c.code) END DESC,
         lower(c.code), c.id
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountCashAccounts :one
SELECT count(*)
FROM fin_cash_accounts
WHERE sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active);

-- name: GetCashAccount :one
SELECT c.id, c.code, c.name, c.kind, c.bank_name, c.account_number, c.account_holder, c.account_id,
       a.code AS account_code, a.name AS account_name, c.allow_overdraft, c.is_active, c.version,
       c.updated_at, c.updated_by_user_id
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE c.id = @id;

-- name: InsertCashAccount :one
INSERT INTO fin_cash_accounts (code, name, kind, bank_name, account_number, account_holder, account_id,
                               created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@code, @name, @kind, sqlc.narg(bank_name), sqlc.narg(account_number), sqlc.narg(account_holder),
        @account_id, @now, @by, @now, @by)
RETURNING id;

-- name: LockCashAccount :one
SELECT version, account_id
FROM fin_cash_accounts
WHERE id = @id
FOR UPDATE;

-- name: UpdateCashAccount :execrows
-- The code never changes: document numbers carry it.
UPDATE fin_cash_accounts
SET name = @name, kind = @kind, bank_name = sqlc.narg(bank_name), account_number = sqlc.narg(account_number),
    account_holder = sqlc.narg(account_holder), account_id = @account_id, allow_overdraft = @allow_overdraft,
    is_active = @is_active, version = version + 1, updated_at = @now, updated_by_user_id = @by
WHERE id = @id AND version = @version;

-- name: ListCashAccountRefs :many
SELECT c.id, c.code, c.name, c.kind, c.account_id, a.code AS account_code, a.name AS account_name,
       c.allow_overdraft, c.is_active
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE c.id = ANY(@ids::uuid[]);

-- name: LockCashAccountRefs :many
-- FOR SHARE: the Cash Accounts stay as checked until the caller's transaction ends. In id order like
-- LockCashAccountRefsForUpdate, so a transaction that locks two of them never waits on one that holds
-- them the other way round.
SELECT c.id, c.code, c.name, c.kind, c.account_id, a.code AS account_code, a.name AS account_name,
       c.allow_overdraft, c.is_active
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE c.id = ANY(@ids::uuid[])
ORDER BY c.id
FOR SHARE OF c;

-- name: ListCashAccountRefsByCode :many
-- Every Cash Account, or only the active ones, by code.
SELECT c.id, c.code, c.name, c.kind, c.account_id, a.code AS account_code, a.name AS account_name,
       c.allow_overdraft, c.is_active
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE c.is_active OR NOT @active_only::boolean
ORDER BY lower(c.code);

-- name: ListCashAccountCandidates :many
-- The active Akun Detail Aset that belong to no Cash Account and are mapped in no Account
-- Mapping: what a Cash Account may take as its Account.
SELECT a.id, a.code, a.name
FROM fin_accounts a
WHERE a.is_postable AND a.is_active AND a.account_type = 'ASSET'
  AND NOT EXISTS (SELECT 1 FROM fin_cash_accounts c WHERE c.account_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM fin_account_mappings m WHERE m.account_id = a.id)
ORDER BY lower(a.code);

-- name: CashAccountOfAccount :one
SELECT id, code
FROM fin_cash_accounts
WHERE account_id = @account_id;

-- name: AccountBalancesAsOf :many
-- The signed sum (Debit positive) of each Account's Journal Entry lines dated up to as_of;
-- an Account without lines is absent.
SELECT l.account_id,
       sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)::numeric AS balance
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE l.account_id = ANY(@ids::uuid[]) AND e.entry_date <= @as_of
GROUP BY l.account_id;

-- name: CashAccountsOfAccounts :many
-- The Cash Account that owns each of the Accounts, for the Accounts that have one.
SELECT id, code, account_id
FROM fin_cash_accounts
WHERE account_id = ANY(@account_ids::uuid[]);

-- name: LockCashAccountRefsForUpdate :many
-- FOR UPDATE, in id order: the Cash Accounts stay as checked, and no other action on their
-- balance runs until the caller's transaction ends, so two actions that each leave enough
-- in an Account cannot together leave too little. In id order, so two callers never wait on
-- each other.
SELECT c.id, c.code, c.name, c.kind, c.account_id, a.code AS account_code, a.name AS account_name,
       c.allow_overdraft, c.is_active
FROM fin_cash_accounts c
JOIN fin_accounts a ON a.id = c.account_id
WHERE c.id = ANY(@ids::uuid[])
ORDER BY c.id
FOR UPDATE OF c;

-- name: AccountMovementsFrom :many
-- The signed sum (Debit positive) of the Account's Journal Entry lines on each date from
-- from_date on, earliest first; a date without lines is absent.
SELECT e.entry_date,
       sum(CASE WHEN l.side = 'DEBIT' THEN l.amount_base ELSE -l.amount_base END)::numeric AS movement
FROM fin_journal_entry_lines l
JOIN fin_journal_entries e ON e.id = l.journal_entry_id
WHERE l.account_id = @account_id AND e.entry_date >= @from_date
GROUP BY e.entry_date
ORDER BY e.entry_date;
