-- +goose Up
-- Cash Account master (GLOSSARY: Cash Account, spec #134), owned by finance.

INSERT INTO core_permissions (code) VALUES
    ('cash_account.create'),
    ('cash_account.read'),
    ('cash_account.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('cash_account.create'), ('cash_account.read'), ('cash_account.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A Cash Account is never deleted, only deactivated: the documents written against it keep
-- reading it. Its Account is its own for good: one Akun Detail, one Cash Account, so the
-- balance of the one is the balance of the other.
CREATE TABLE fin_cash_accounts (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    code               TEXT NOT NULL CHECK (code = btrim(code) AND code <> ''),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    kind               TEXT NOT NULL CHECK (kind IN ('CASH', 'BANK')),
    bank_name          TEXT CHECK (bank_name = btrim(bank_name) AND bank_name <> ''),
    account_number     TEXT CHECK (account_number ~ '^[0-9]+$' AND char_length(account_number) <= 30),
    account_holder     TEXT CHECK (account_holder = btrim(account_holder) AND account_holder <> ''),
    account_id         UUID NOT NULL REFERENCES fin_accounts (id),
    allow_overdraft    BOOLEAN NOT NULL DEFAULT false,
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id),
    -- Only a Bank has bank details, and it has all three.
    CONSTRAINT fin_cash_accounts_bank_details CHECK (
        (kind = 'BANK' AND bank_name IS NOT NULL AND account_number IS NOT NULL AND account_holder IS NOT NULL)
        OR (kind = 'CASH' AND bank_name IS NULL AND account_number IS NULL AND account_holder IS NULL)
    )
);

-- "BCA" and "bca" are one code: the code is part of document numbers.
CREATE UNIQUE INDEX fin_cash_accounts_code_key ON fin_cash_accounts (lower(code));
CREATE UNIQUE INDEX fin_cash_accounts_account_key ON fin_cash_accounts (account_id);

-- +goose Down
DROP TABLE fin_cash_accounts;
DELETE FROM core_role_permissions WHERE permission_code IN ('cash_account.create', 'cash_account.read', 'cash_account.update');
DELETE FROM core_permissions WHERE code IN ('cash_account.create', 'cash_account.read', 'cash_account.update');
