-- +goose Up
-- Submitting a Manual Journal: DRAFT → SUBMITTED runs the Posting Engine's checks, and a
-- SUBMITTED journal may go back to DRAFT (ADR 0007, maker-checker through Permissions).

INSERT INTO core_permissions (code) VALUES
    ('manual_journal.submit'),
    ('manual_journal.post');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('manual_journal.submit'), ('manual_journal.post')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Who submitted the journal and when. A journal sent back to DRAFT is no longer submitted,
-- so both are cleared again; who sent it back is its last updater.
ALTER TABLE fin_manual_journals
    ADD COLUMN submitted_at         TIMESTAMPTZ,
    ADD COLUMN submitted_by_user_id UUID REFERENCES core_users (id),
    ADD CHECK ((submitted_at IS NULL) = (status = 'DRAFT')),
    ADD CHECK ((submitted_by_user_id IS NULL) = (status = 'DRAFT'));

-- +goose Down
ALTER TABLE fin_manual_journals
    DROP COLUMN submitted_by_user_id,
    DROP COLUMN submitted_at;

DELETE FROM core_role_permissions WHERE permission_code IN ('manual_journal.submit', 'manual_journal.post');
DELETE FROM core_permissions WHERE code IN ('manual_journal.submit', 'manual_journal.post');
