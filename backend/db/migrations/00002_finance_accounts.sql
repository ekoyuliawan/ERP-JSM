-- +goose Up
-- Chart of Accounts (GLOSSARY: Account / COA).

INSERT INTO core_permissions (code) VALUES
    ('account.create'),
    ('account.read'),
    ('account.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role, because Provisioning only grants the catalog as it was at that moment: an
-- Instance provisioned earlier would otherwise have no one able to use the new feature.
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('account.create'), ('account.read'), ('account.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

CREATE TABLE fin_accounts (
    id                      UUID PRIMARY KEY DEFAULT uuidv7(),
    code                    TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name                    TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    account_type            TEXT NOT NULL
        CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    parent_id               UUID REFERENCES fin_accounts (id),
    is_postable             BOOLEAN NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT true,
    is_cost_center_required BOOLEAN NOT NULL DEFAULT false,
    is_project_required     BOOLEAN NOT NULL DEFAULT false,
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at              TIMESTAMPTZ NOT NULL,
    created_by_user_id      UUID NOT NULL REFERENCES core_users (id),
    updated_at              TIMESTAMPTZ NOT NULL,
    updated_by_user_id      UUID NOT NULL REFERENCES core_users (id),
    CHECK (parent_id <> id)
);

-- "1101" and "1101 " are already rejected by the CHECK above; "kas" and "KAS" are one code.
CREATE UNIQUE INDEX fin_accounts_code_key ON fin_accounts (lower(code));
CREATE INDEX fin_accounts_parent_id_idx ON fin_accounts (parent_id);

-- +goose Down
DROP TABLE fin_accounts;
DELETE FROM core_role_permissions WHERE permission_code IN ('account.create', 'account.read', 'account.update');
DELETE FROM core_permissions WHERE code IN ('account.create', 'account.read', 'account.update');
