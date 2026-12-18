-- +goose Up
-- Opening Receivable (GLOSSARY: Opening Receivable, label Saldo Awal Piutang, spec #144), owned by
-- sales: the receivables of old invoices at Go-Live, one row per old invoice. Its Customers are
-- kept with a foreign key (the same module); Accounts are reached through finance.

INSERT INTO core_permissions (code) VALUES
    ('opening_receivable.create'),
    ('opening_receivable.read'),
    ('opening_receivable.submit'),
    ('opening_receivable.post'),
    ('opening_receivable.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('opening_receivable.create'), ('opening_receivable.read'), ('opening_receivable.submit'),
    ('opening_receivable.post'), ('opening_receivable.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- OPENING_BALANCE_EQUITY (Ekuitas Saldo Awal) is the Account the Opening Receivable credits.
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY'));

-- An Opening Receivable has a sequence of its own, global and counted again each year, not that of
-- the Sales Invoice.
INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('OPENING_RECEIVABLE', 'SAP/{YYYY}/{SEQ:4}', 'YEARLY');

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE sls_opening_receivable_draft_seq;

CREATE TABLE sls_opening_receivables (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    document_date               DATE NOT NULL,
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    total                       NUMERIC(20, 4) NOT NULL CHECK (total >= 0),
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

CREATE INDEX sls_opening_receivables_document_date_idx ON sls_opening_receivables (document_date DESC, created_at DESC);

-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX sls_opening_receivables_submitted_idx ON sls_opening_receivables (document_date) WHERE status = 'SUBMITTED';

-- One row per old invoice, as the old system numbered it, kept as typed. Its estimated PPh 23
-- is what the Customer is expected to withhold when paying it.
CREATE TABLE sls_opening_receivable_lines (
    id                     UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a document.
    opening_receivable_id  UUID NOT NULL REFERENCES sls_opening_receivables (id) ON DELETE CASCADE,
    line_no                INTEGER NOT NULL CHECK (line_no >= 1),
    customer_id            UUID NOT NULL REFERENCES sls_customers (id),
    invoice_number         TEXT NOT NULL CHECK (invoice_number = btrim(invoice_number) AND invoice_number <> ''),
    invoice_date           DATE NOT NULL,
    due_date               DATE NOT NULL CHECK (due_date >= invoice_date),
    outstanding_amount     NUMERIC(20, 4) NOT NULL CHECK (outstanding_amount > 0),
    estimated_pph23        NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (estimated_pph23 >= 0 AND estimated_pph23 < outstanding_amount),
    UNIQUE (opening_receivable_id, line_no)
);

-- Posting looks for the same old invoice number of a Customer in other documents.
CREATE INDEX sls_opening_receivable_lines_old_invoice_idx ON sls_opening_receivable_lines (customer_id, invoice_number);

-- +goose Down
DROP TABLE sls_opening_receivable_lines;
DROP TABLE sls_opening_receivables;
DROP SEQUENCE sls_opening_receivable_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'OPENING_RECEIVABLE';
DELETE FROM core_document_sequences WHERE document_type = 'OPENING_RECEIVABLE';
DELETE FROM fin_account_mappings WHERE code = 'OPENING_BALANCE_EQUITY';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT'));
DELETE FROM core_role_permissions WHERE permission_code LIKE 'opening_receivable.%';
DELETE FROM core_permissions WHERE code LIKE 'opening_receivable.%';
