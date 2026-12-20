-- +goose Up
-- Cash Transfer (GLOSSARY: Cash Transfer, label Transfer Kas/Bank, spec #134), owned by finance:
-- money moved from one Cash Account to another, with an optional transfer fee that either side
-- bears. It names two Cash Accounts and no lines, so it keeps a table of its own beside
-- fin_cash_movements (ADR 0017), whose one-account shape it does not share.

INSERT INTO core_permissions (code) VALUES
    ('cash_transfer.create'),
    ('cash_transfer.read'),
    ('cash_transfer.submit'),
    ('cash_transfer.post'),
    ('cash_transfer.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('cash_transfer.create'), ('cash_transfer.read'), ('cash_transfer.submit'),
    ('cash_transfer.post'), ('cash_transfer.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- No Document Sequence is seeded: a Transfer is numbered per source Cash Account, and each
-- account's sequence is created from the registration's template when its first number is asked for.

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE fin_cash_transfer_draft_seq;

CREATE TABLE fin_cash_transfers (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    source_cash_account_id      UUID NOT NULL REFERENCES fin_cash_accounts (id),
    destination_cash_account_id UUID NOT NULL REFERENCES fin_cash_accounts (id),
    document_date               DATE NOT NULL,
    amount                      NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    reference                   TEXT CHECK (reference = btrim(reference) AND reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    -- The transfer fee: its Account, amount and bearer come together or not at all.
    fee_account_id              UUID REFERENCES fin_accounts (id),
    fee_amount                  NUMERIC(20, 4) CHECK (fee_amount > 0),
    fee_cost_center_id          UUID REFERENCES core_cost_centers (id),
    fee_bearer                  TEXT CHECK (fee_bearer IN ('SOURCE', 'DESTINATION')),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    journal_entry_id            UUID,
    reversal_journal_entry_id   UUID,
    void_date                   DATE,
    void_reason                 TEXT,
    version                     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at                  TIMESTAMPTZ NOT NULL,
    created_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    updated_at                  TIMESTAMPTZ NOT NULL,
    updated_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    submitted_at                TIMESTAMPTZ,
    submitted_by_user_id        UUID REFERENCES core_users (id),
    posted_at                   TIMESTAMPTZ,
    posted_by_user_id           UUID REFERENCES core_users (id),
    voided_at                   TIMESTAMPTZ,
    voided_by_user_id           UUID REFERENCES core_users (id),
    CHECK (source_cash_account_id <> destination_cash_account_id),
    CHECK ((fee_account_id IS NULL) = (fee_amount IS NULL) AND (fee_account_id IS NULL) = (fee_bearer IS NULL)),
    CHECK (fee_cost_center_id IS NULL OR fee_account_id IS NOT NULL),
    -- What the destination receives, amount less the fee it bears, must stay above zero.
    CHECK (fee_bearer IS DISTINCT FROM 'DESTINATION' OR fee_amount < amount),
    -- Only a POSTED (or later VOIDED) document carries its official number, its Journal Entry and
    -- who posted it; only a VOIDED one its reversal, void date and reason, and who voided it.
    CHECK ((number IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((journal_entry_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((posted_at IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((posted_by_user_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((submitted_at IS NULL) = (status = 'DRAFT')),
    CHECK ((submitted_by_user_id IS NULL) = (status = 'DRAFT')),
    CHECK ((reversal_journal_entry_id IS NULL) = (status <> 'VOIDED')),
    CHECK ((void_date IS NULL) = (status <> 'VOIDED')),
    CHECK ((void_reason IS NULL) = (status <> 'VOIDED')),
    CHECK ((voided_at IS NULL) = (status <> 'VOIDED')),
    CHECK ((voided_by_user_id IS NULL) = (status <> 'VOIDED'))
);

CREATE INDEX fin_cash_transfers_document_date_idx ON fin_cash_transfers (document_date DESC, created_at DESC);
CREATE INDEX fin_cash_transfers_source_idx ON fin_cash_transfers (source_cash_account_id, document_date DESC);
CREATE INDEX fin_cash_transfers_destination_idx ON fin_cash_transfers (destination_cash_account_id, document_date DESC);

-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX fin_cash_transfers_submitted_idx ON fin_cash_transfers (document_date) WHERE status = 'SUBMITTED';

-- +goose Down
DROP TABLE fin_cash_transfers;
DROP SEQUENCE fin_cash_transfer_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'CASH_TRANSFER';
DELETE FROM core_document_sequences WHERE document_type = 'CASH_TRANSFER';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'cash_transfer.%';
DELETE FROM core_permissions WHERE code LIKE 'cash_transfer.%';
