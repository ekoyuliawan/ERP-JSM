-- +goose Up
-- Account Mapping (GLOSSARY: Account Mapping): the Account the application uses for an
-- event code. Slice 2 knows only RETAINED_EARNINGS; a missing row means "not mapped yet".

INSERT INTO core_permissions (code) VALUES
    ('account_mapping.read'),
    ('account_mapping.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('account_mapping.read'), ('account_mapping.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

CREATE TABLE fin_account_mappings (
    code               TEXT PRIMARY KEY CHECK (code IN ('RETAINED_EARNINGS')),
    account_id         UUID NOT NULL REFERENCES fin_accounts (id),
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- +goose Down
DROP TABLE fin_account_mappings;
DELETE FROM core_role_permissions WHERE permission_code IN ('account_mapping.read', 'account_mapping.update');
DELETE FROM core_permissions WHERE code IN ('account_mapping.read', 'account_mapping.update');
