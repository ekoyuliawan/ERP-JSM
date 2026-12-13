-- +goose Up
-- Item identity (GLOSSARY: Item; ADR 0014): kept in core because sales, and later procurement
-- and inventory, all use one catalog. Accounts and Tax Codes per Item live in the modules that
-- use them (sls_item_sales_settings).

INSERT INTO core_permissions (code) VALUES
    ('item.create'),
    ('item.read'),
    ('item.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('item.create'), ('item.read'), ('item.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Slice 3 sells services only; the inventory module widens item_type.
CREATE TABLE core_items (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    code               TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    item_type          TEXT NOT NULL CHECK (item_type IN ('SERVICE')),
    unit               TEXT NOT NULL CHECK (unit = btrim(unit) AND unit <> ''),
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- "JASA-01" and "jasa-01" are one code, as for every other master.
CREATE UNIQUE INDEX core_items_code_key ON core_items (lower(code));

-- +goose Down
DROP TABLE core_items;
DELETE FROM core_role_permissions WHERE permission_code IN ('item.create', 'item.read', 'item.update');
DELETE FROM core_permissions WHERE code IN ('item.create', 'item.read', 'item.update');
