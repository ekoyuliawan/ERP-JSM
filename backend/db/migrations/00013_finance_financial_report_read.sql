-- +goose Up
-- financial_report.read opens the financial statements (Laba Rugi, Neraca). It is apart from
-- journal_entry.read, so staff who key in journals can read the ledger without them.

INSERT INTO core_permissions (code) VALUES ('financial_report.read');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'financial_report.read'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- +goose Down
DELETE FROM core_role_permissions WHERE permission_code = 'financial_report.read';
DELETE FROM core_permissions WHERE code = 'financial_report.read';
