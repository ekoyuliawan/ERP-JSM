-- +goose Up
-- Cash Receipt (GLOSSARY: Cash Receipt, label Kas Masuk, spec #134), owned by finance: money
-- coming into one Cash Account that is no Customer Payment (e.g. jasa giro, pendapatan lain).
-- It is a Cash Disbursement's mirror field for field, so both are kept in one table,
-- fin_cash_movements, told apart by kind (ADR 0017); the Kas Keluar rows of 00034 move into it.

INSERT INTO core_permissions (code) VALUES
    ('cash_receipt.create'),
    ('cash_receipt.read'),
    ('cash_receipt.submit'),
    ('cash_receipt.post'),
    ('cash_receipt.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('cash_receipt.create'), ('cash_receipt.read'), ('cash_receipt.submit'),
    ('cash_receipt.post'), ('cash_receipt.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- No Document Sequence is seeded: Kas Masuk is numbered per Cash Account, and each account's
-- sequence is created from the registration's template when its first number is asked for.

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless. Each kind counts its own drafts, as it does its numbers;
-- Kas Keluar keeps fin_cash_disbursement_draft_seq of 00034.
CREATE SEQUENCE fin_cash_receipt_draft_seq;

CREATE TABLE fin_cash_movements (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    -- The Source Document this row is, as its Journal Entries name it.
    kind                        TEXT NOT NULL CHECK (kind IN ('CASH_DISBURSEMENT', 'CASH_RECEIPT')),
    draft_code                  TEXT NOT NULL,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    cash_account_id             UUID NOT NULL REFERENCES fin_cash_accounts (id),
    document_date               DATE NOT NULL,
    -- Who the money moved with: the payee (Penerima) of a Kas Keluar, the payer (Pemberi) of a
    -- Kas Masuk.
    counterparty                TEXT CHECK (counterparty = btrim(counterparty) AND counterparty <> ''),
    reference                   TEXT CHECK (reference = btrim(reference) AND reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    -- Lines on the kind's default side (Debit for Kas Keluar, Credit for Kas Masuk) less lines on
    -- the other, kept with the lines it sums so the amount posted to the Cash Account is the
    -- amount the User saw. A DRAFT may still hold a total that is not above zero; it cannot be
    -- submitted with one.
    net_total                   NUMERIC(20, 4) NOT NULL,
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
    UNIQUE (kind, draft_code),
    CHECK (status = 'DRAFT' OR net_total > 0),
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

CREATE INDEX fin_cash_movements_document_date_idx ON fin_cash_movements (kind, document_date DESC, created_at DESC);
CREATE INDEX fin_cash_movements_cash_account_idx ON fin_cash_movements (cash_account_id, document_date DESC);

-- Closing a Fiscal Period counts the SUBMITTED documents of each kind dated in it (ADR 0012).
CREATE INDEX fin_cash_movements_submitted_idx ON fin_cash_movements (kind, document_date) WHERE status = 'SUBMITTED';

CREATE TABLE fin_cash_movement_lines (
    id                UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a document.
    cash_movement_id  UUID NOT NULL REFERENCES fin_cash_movements (id) ON DELETE CASCADE,
    line_no           INTEGER NOT NULL CHECK (line_no >= 1),
    account_id        UUID NOT NULL REFERENCES fin_accounts (id),
    description       TEXT CHECK (description = btrim(description) AND description <> ''),
    side              TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
    amount            NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    cost_center_id    UUID REFERENCES core_cost_centers (id),
    UNIQUE (cash_movement_id, line_no)
);

INSERT INTO fin_cash_movements (
    id, kind, draft_code, number, status, cash_account_id, document_date, counterparty, reference, notes,
    currency_code, exchange_rate, net_total, journal_entry_id, reversal_journal_entry_id, void_date, void_reason,
    version, created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
    posted_at, posted_by_user_id, voided_at, voided_by_user_id
)
SELECT id, 'CASH_DISBURSEMENT', draft_code, number, status, cash_account_id, document_date, payee, reference, notes,
       currency_code, exchange_rate, net_total, journal_entry_id, reversal_journal_entry_id, void_date, void_reason,
       version, created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
       posted_at, posted_by_user_id, voided_at, voided_by_user_id
FROM fin_cash_disbursements;

INSERT INTO fin_cash_movement_lines (id, cash_movement_id, line_no, account_id, description, side, amount, cost_center_id)
SELECT id, cash_disbursement_id, line_no, account_id, description, side, amount, cost_center_id
FROM fin_cash_disbursement_lines;

DROP TABLE fin_cash_disbursement_lines;
DROP TABLE fin_cash_disbursements;

-- +goose Down
-- Kas Keluar goes back to its own tables of 00034; Kas Masuk goes away with its Permissions.
CREATE TABLE fin_cash_disbursements (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    cash_account_id             UUID NOT NULL REFERENCES fin_cash_accounts (id),
    document_date               DATE NOT NULL,
    payee                       TEXT CHECK (payee = btrim(payee) AND payee <> ''),
    reference                   TEXT CHECK (reference = btrim(reference) AND reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    net_total                   NUMERIC(20, 4) NOT NULL,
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
    CHECK (status = 'DRAFT' OR net_total > 0),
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

CREATE INDEX fin_cash_disbursements_document_date_idx ON fin_cash_disbursements (document_date DESC, created_at DESC);
CREATE INDEX fin_cash_disbursements_cash_account_idx ON fin_cash_disbursements (cash_account_id, document_date DESC);
CREATE INDEX fin_cash_disbursements_submitted_idx ON fin_cash_disbursements (document_date) WHERE status = 'SUBMITTED';

CREATE TABLE fin_cash_disbursement_lines (
    id                    UUID PRIMARY KEY DEFAULT uuidv7(),
    cash_disbursement_id  UUID NOT NULL REFERENCES fin_cash_disbursements (id) ON DELETE CASCADE,
    line_no               INTEGER NOT NULL CHECK (line_no >= 1),
    account_id            UUID NOT NULL REFERENCES fin_accounts (id),
    description           TEXT CHECK (description = btrim(description) AND description <> ''),
    side                  TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
    amount                NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    cost_center_id        UUID REFERENCES core_cost_centers (id),
    UNIQUE (cash_disbursement_id, line_no)
);

INSERT INTO fin_cash_disbursements (
    id, draft_code, number, status, cash_account_id, document_date, payee, reference, notes,
    currency_code, exchange_rate, net_total, journal_entry_id, reversal_journal_entry_id, void_date, void_reason,
    version, created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
    posted_at, posted_by_user_id, voided_at, voided_by_user_id
)
SELECT id, draft_code, number, status, cash_account_id, document_date, counterparty, reference, notes,
       currency_code, exchange_rate, net_total, journal_entry_id, reversal_journal_entry_id, void_date, void_reason,
       version, created_at, created_by_user_id, updated_at, updated_by_user_id, submitted_at, submitted_by_user_id,
       posted_at, posted_by_user_id, voided_at, voided_by_user_id
FROM fin_cash_movements
WHERE kind = 'CASH_DISBURSEMENT';

INSERT INTO fin_cash_disbursement_lines (id, cash_disbursement_id, line_no, account_id, description, side, amount, cost_center_id)
SELECT l.id, l.cash_movement_id, l.line_no, l.account_id, l.description, l.side, l.amount, l.cost_center_id
FROM fin_cash_movement_lines l
JOIN fin_cash_movements m ON m.id = l.cash_movement_id
WHERE m.kind = 'CASH_DISBURSEMENT';

DROP TABLE fin_cash_movement_lines;
DROP TABLE fin_cash_movements;
DROP SEQUENCE fin_cash_receipt_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'CASH_RECEIPT';
DELETE FROM core_document_sequences WHERE document_type = 'CASH_RECEIPT';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'cash_receipt.%';
DELETE FROM core_permissions WHERE code LIKE 'cash_receipt.%';
