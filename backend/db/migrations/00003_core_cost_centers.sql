-- +goose Up
-- Cost Center master (GLOSSARY: Cost Center), owned by core.

INSERT INTO core_permissions (code) VALUES
    ('cost_center.create'),
    ('cost_center.read'),
    ('cost_center.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('cost_center.create'), ('cost_center.read'), ('cost_center.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

CREATE TABLE core_cost_centers (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    code               TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- "BPO" and "bpo" are one code, as for Accounts.
CREATE UNIQUE INDEX core_cost_centers_code_key ON core_cost_centers (lower(code));

-- +goose Down
DROP TABLE core_cost_centers;
DELETE FROM core_role_permissions WHERE permission_code IN ('cost_center.create', 'cost_center.read', 'cost_center.update');
DELETE FROM core_permissions WHERE code IN ('cost_center.create', 'cost_center.read', 'cost_center.update');
