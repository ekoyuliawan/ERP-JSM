-- +goose Up
-- Customer master (GLOSSARY: Customer, Payment Term), owned by sales.

INSERT INTO core_permissions (code) VALUES
    ('customer.create'),
    ('customer.read'),
    ('customer.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('customer.create'), ('customer.read'), ('customer.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- NPWP is not unique: branches of one taxpayer share it and differ by NITKU. A NITKU is
-- the NPWP followed by six digits, so it cannot stand without the NPWP it extends.
CREATE TABLE sls_customers (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    code               TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    npwp               TEXT CHECK (npwp ~ '^[0-9]{16}$'),
    nitku              TEXT CHECK (nitku IS NULL OR (nitku ~ '^[0-9]{22}$' AND npwp IS NOT NULL AND left(nitku, 16) = npwp)),
    billing_address    TEXT NOT NULL CHECK (billing_address = btrim(billing_address) AND billing_address <> ''),
    payment_term_days  INTEGER NOT NULL CHECK (payment_term_days BETWEEN 0 AND 365),
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- "ACME" and "acme" are one code, as for every other master.
CREATE UNIQUE INDEX sls_customers_code_key ON sls_customers (lower(code));

-- +goose Down
DROP TABLE sls_customers;
DELETE FROM core_role_permissions WHERE permission_code IN ('customer.create', 'customer.read', 'customer.update');
DELETE FROM core_permissions WHERE code IN ('customer.create', 'customer.read', 'customer.update');
