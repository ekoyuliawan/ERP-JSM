-- +goose Up
-- Reading the ledger: Buku Besar and Neraca Saldo.

INSERT INTO core_permissions (code) VALUES ('journal_entry.read');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'journal_entry.read'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- The Buku Besar reads one Account's lines in date order, from a date on.
CREATE INDEX fin_journal_entries_entry_date_idx ON fin_journal_entries (entry_date);

-- +goose Down
DROP INDEX fin_journal_entries_entry_date_idx;
DELETE FROM core_role_permissions WHERE permission_code = 'journal_entry.read';
DELETE FROM core_permissions WHERE code = 'journal_entry.read';
