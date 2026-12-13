-- +goose Up
-- Tax Code master (GLOSSARY: Tax Code, DPP Nilai Lain), owned by finance.

INSERT INTO core_permissions (code) VALUES
    ('tax_code.create'),
    ('tax_code.read'),
    ('tax_code.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('tax_code.create'), ('tax_code.read'), ('tax_code.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- The DPP ratio is a fraction of integers, never a decimal: 11/12 has no exact decimal
-- form (ADR 0011). The ratio and both rates never change once created; a new tax rule is
-- a new Tax Code, so lines computed from an old one keep their meaning.
CREATE TABLE fin_tax_codes (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    code               TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    dpp_numerator      INTEGER NOT NULL CHECK (dpp_numerator >= 1),
    dpp_denominator    INTEGER NOT NULL CHECK (dpp_denominator >= dpp_numerator),
    ppn_rate           NUMERIC(20, 6) NOT NULL CHECK (ppn_rate >= 0 AND ppn_rate < 1),
    pph23_rate         NUMERIC(20, 6) NOT NULL CHECK (pph23_rate >= 0 AND pph23_rate < 1),
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- "PPN11" and "ppn11" are one code, as for Accounts and Cost Centers.
CREATE UNIQUE INDEX fin_tax_codes_code_key ON fin_tax_codes (lower(code));

-- +goose Down
DROP TABLE fin_tax_codes;
DELETE FROM core_role_permissions WHERE permission_code IN ('tax_code.create', 'tax_code.read', 'tax_code.update');
DELETE FROM core_permissions WHERE code IN ('tax_code.create', 'tax_code.read', 'tax_code.update');
