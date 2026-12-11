-- +goose Up
-- Voiding a Manual Journal: POSTED → VOIDED, with the Posting Engine writing a Reversing
-- Journal Entry on the void date. The original Journal Entry is never touched (ADR 0007).

INSERT INTO core_permissions (code) VALUES ('manual_journal.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'manual_journal.void'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Who voided the journal, when, on which date, why, and the Reversing Journal Entry it
-- made. Only a VOIDED journal has them.
ALTER TABLE fin_manual_journals
    ADD COLUMN voided_at                 TIMESTAMPTZ,
    ADD COLUMN voided_by_user_id         UUID REFERENCES core_users (id),
    ADD COLUMN void_date                 DATE,
    ADD COLUMN void_reason               TEXT CHECK (void_reason = btrim(void_reason) AND void_reason <> ''),
    ADD COLUMN reversal_journal_entry_id UUID UNIQUE REFERENCES fin_journal_entries (id),
    ADD CHECK ((voided_at IS NULL) = (status <> 'VOIDED')),
    ADD CHECK ((voided_by_user_id IS NULL) = (status <> 'VOIDED')),
    ADD CHECK ((void_date IS NULL) = (status <> 'VOIDED')),
    ADD CHECK ((void_reason IS NULL) = (status <> 'VOIDED')),
    ADD CHECK ((reversal_journal_entry_id IS NULL) = (status <> 'VOIDED'));

-- +goose Down
ALTER TABLE fin_manual_journals
    DROP COLUMN reversal_journal_entry_id,
    DROP COLUMN void_reason,
    DROP COLUMN void_date,
    DROP COLUMN voided_by_user_id,
    DROP COLUMN voided_at;

DELETE FROM core_role_permissions WHERE permission_code = 'manual_journal.void';
DELETE FROM core_permissions WHERE code = 'manual_journal.void';
