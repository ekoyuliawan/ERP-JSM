-- +goose Up
-- Vendor is procurement's first master (GLOSSARY: Vendor, spec #436). The Payment Term it names
-- is finance's, held by id without a foreign key (ADR 0014); finance asks procurement whether a
-- term is in use (ADR 0012).
INSERT INTO core_permissions (code) VALUES
    ('vendor.create'),
    ('vendor.read'),
    ('vendor.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR Role
-- (see 00002_finance_accounts.sql). The other starting Roles stay as they are (ADR 0020).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('vendor.create'), ('vendor.read'), ('vendor.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- NPWP is not unique, as for a Customer: branches of one taxpayer share it and differ by NITKU.
CREATE TABLE prc_vendors (
    id                  UUID PRIMARY KEY DEFAULT uuidv7(),
    code                TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name                TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    vendor_type         TEXT NOT NULL CHECK (vendor_type IN ('COMPANY', 'INDIVIDUAL', 'GOVERNMENT')),
    npwp                TEXT CHECK (npwp ~ '^[0-9]{16}$'),
    nitku               TEXT CHECK (nitku IS NULL OR (nitku ~ '^[0-9]{22}$' AND npwp IS NOT NULL AND left(nitku, 16) = npwp)),
    is_pkp              BOOLEAN NOT NULL CHECK (NOT is_pkp OR npwp IS NOT NULL),
    address             TEXT CHECK (address = btrim(address) AND address <> ''),
    payment_term_id     UUID NOT NULL,
    bank_name           TEXT CHECK (bank_name = btrim(bank_name) AND bank_name <> ''),
    bank_account_number TEXT CHECK (bank_account_number ~ '^[0-9]{1,30}$'),
    bank_account_holder TEXT CHECK (bank_account_holder = btrim(bank_account_holder) AND bank_account_holder <> ''),
    is_active           BOOLEAN NOT NULL DEFAULT true,
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at          TIMESTAMPTZ NOT NULL,
    created_by_user_id  UUID NOT NULL REFERENCES core_users (id),
    updated_at          TIMESTAMPTZ NOT NULL,
    updated_by_user_id  UUID NOT NULL REFERENCES core_users (id),
    CONSTRAINT prc_vendors_bank_account_check
        CHECK (num_nonnulls(bank_name, bank_account_number, bank_account_holder) IN (0, 3))
);

CREATE UNIQUE INDEX prc_vendors_code_key ON prc_vendors (lower(code));
CREATE INDEX prc_vendors_payment_term_idx ON prc_vendors (payment_term_id);

-- +goose Down
DROP TABLE prc_vendors;
DELETE FROM core_role_permissions WHERE permission_code IN ('vendor.create', 'vendor.read', 'vendor.update');
DELETE FROM core_permissions WHERE code IN ('vendor.create', 'vendor.read', 'vendor.update');
