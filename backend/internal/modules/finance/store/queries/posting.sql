-- Reads the Posting Engine checks a journal against. They run in the caller's transaction.

-- name: LockPostingAccounts :many
-- FOR SHARE: an Account cannot be deactivated while a journal posting to it is being checked.
SELECT id, code, is_postable, is_active, is_cost_center_required
FROM fin_accounts
WHERE id = ANY(@ids::uuid[])
FOR SHARE;

-- name: FiscalPeriodStatusOn :one
-- FOR SHARE: a period cannot be closed while a journal dated in it is being checked.
SELECT status
FROM fin_fiscal_periods
WHERE @journal_date::date BETWEEN start_date AND end_date
FOR SHARE;
