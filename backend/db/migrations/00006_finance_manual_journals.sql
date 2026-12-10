-- +goose Up
-- Manual Journal (GLOSSARY: Manual Journal), a source document owned by finance. It
-- reaches the ledger only through the Posting Engine (ADR 0007).

INSERT INTO core_permissions (code) VALUES
    ('manual_journal.create'),
    ('manual_journal.read');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('manual_journal.create'), ('manual_journal.read')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE fin_manual_journal_draft_seq;

CREATE TABLE fin_manual_journals (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code         TEXT NOT NULL UNIQUE,
    number             TEXT UNIQUE,
    journal_date       DATE NOT NULL,
    description        TEXT NOT NULL CHECK (description = btrim(description) AND description <> ''),
    external_reference TEXT CHECK (external_reference = btrim(external_reference) AND external_reference <> ''),
    status             TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    currency_code      TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate      NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id),
    -- Only a POSTED (or later VOIDED) journal carries its official number.
    CHECK ((number IS NULL) = (status IN ('DRAFT', 'SUBMITTED')))
);

CREATE INDEX fin_manual_journals_journal_date_idx ON fin_manual_journals (journal_date DESC, created_at DESC);

CREATE TABLE fin_manual_journal_lines (
    id                UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a journal.
    manual_journal_id UUID NOT NULL REFERENCES fin_manual_journals (id) ON DELETE CASCADE,
    line_no           INTEGER NOT NULL CHECK (line_no >= 1),
    account_id        UUID NOT NULL REFERENCES fin_accounts (id),
    side              TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
    amount_tx         NUMERIC(20, 4) NOT NULL CHECK (amount_tx > 0),
    -- amount_tx in the Base Currency at the header exchange_rate (ADR 0003).
    amount_base       NUMERIC(20, 4) NOT NULL CHECK (amount_base > 0),
    cost_center_id    UUID REFERENCES core_cost_centers (id),
    -- The Project dimension has no master yet (spec Slice 1), so no line may name one.
    project_id        UUID CHECK (project_id IS NULL),
    memo              TEXT CHECK (memo = btrim(memo) AND memo <> ''),
    UNIQUE (manual_journal_id, line_no)
);

-- +goose Down
DROP TABLE fin_manual_journal_lines;
DROP TABLE fin_manual_journals;
DROP SEQUENCE fin_manual_journal_draft_seq;
DELETE FROM core_role_permissions WHERE permission_code IN ('manual_journal.create', 'manual_journal.read');
DELETE FROM core_permissions WHERE code IN ('manual_journal.create', 'manual_journal.read');
