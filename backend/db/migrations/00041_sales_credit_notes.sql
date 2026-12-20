-- +goose Up
-- Credit Note (GLOSSARY: Credit Note, label Nota Kredit, spec #154), owned by sales: the cancellation
-- of the whole or part of the services on one POSTED Sales Invoice, line by line. Its Customer and
-- invoice are kept with foreign keys (the same module); Accounts and Tax Codes are those of the
-- invoice lines it names, read through them, so a Credit Note line cannot choose its own.

INSERT INTO core_permissions (code) VALUES
    ('credit_note.create'),
    ('credit_note.read'),
    ('credit_note.submit'),
    ('credit_note.post'),
    ('credit_note.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('credit_note.create'), ('credit_note.read'), ('credit_note.submit'),
    ('credit_note.post'), ('credit_note.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A Nota Kredit has a sequence of its own, global and counted again each month.
INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('CREDIT_NOTE', 'NK/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE sls_credit_note_draft_seq;

CREATE TABLE sls_credit_notes (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    sales_invoice_id            UUID NOT NULL REFERENCES sls_sales_invoices (id),
    -- The Customer of the invoice, taken from it each time the draft is saved.
    customer_id                 UUID NOT NULL REFERENCES sls_customers (id),
    document_date               DATE NOT NULL,
    reason                      TEXT NOT NULL CHECK (reason = btrim(reason) AND reason <> ''),
    -- The buyer's own cancellation note (nota pembatalan), kept for the follow-up that requires it.
    buyer_note_number           TEXT CHECK (buyer_note_number = btrim(buyer_note_number) AND buyer_note_number <> ''),
    buyer_note_date             DATE,
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    subtotal                    NUMERIC(20, 4) NOT NULL CHECK (subtotal >= 0),
    total_dpp                   NUMERIC(20, 4) NOT NULL CHECK (total_dpp >= 0),
    total_ppn                   NUMERIC(20, 4) NOT NULL CHECK (total_ppn >= 0),
    total                       NUMERIC(20, 4) NOT NULL CHECK (total = subtotal + total_ppn),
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
    CHECK ((voided_by_user_id IS NULL) = (status <> 'VOIDED')),
    CHECK ((buyer_note_number IS NULL) OR (buyer_note_date IS NOT NULL)),
    CHECK ((buyer_note_date IS NULL) OR (buyer_note_number IS NOT NULL))
);

CREATE INDEX sls_credit_notes_document_date_idx ON sls_credit_notes (document_date DESC, created_at DESC);
CREATE INDEX sls_credit_notes_customer_idx ON sls_credit_notes (customer_id, document_date DESC);

-- What a POSTED Credit Note took off an invoice is found by the invoice, in every reading of what it
-- still owes.
CREATE INDEX sls_credit_notes_posted_invoice_idx ON sls_credit_notes (sales_invoice_id) WHERE status = 'POSTED';

-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX sls_credit_notes_submitted_idx ON sls_credit_notes (document_date) WHERE status = 'SUBMITTED';

-- One row per invoice line a Credit Note cancels, and the value it cancels (Nilai dibatalkan). Its DPP
-- Nilai Lain and PPN are priced from that value with the Tax Code of the invoice line, as stored.
CREATE TABLE sls_credit_note_lines (
    id                      UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a document.
    credit_note_id          UUID NOT NULL REFERENCES sls_credit_notes (id) ON DELETE CASCADE,
    line_no                 INTEGER NOT NULL CHECK (line_no >= 1),
    sales_invoice_line_id   UUID NOT NULL REFERENCES sls_sales_invoice_lines (id),
    amount                  NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    dpp_amount              NUMERIC(20, 4) NOT NULL CHECK (dpp_amount >= 0),
    ppn_amount              NUMERIC(20, 4) NOT NULL CHECK (ppn_amount >= 0),
    UNIQUE (credit_note_id, line_no),
    UNIQUE (credit_note_id, sales_invoice_line_id)
);

-- What is left of an invoice line to cancel looks for the Credit Note lines that name it.
CREATE INDEX sls_credit_note_lines_invoice_line_idx ON sls_credit_note_lines (sales_invoice_line_id);

-- +goose Down
DROP TABLE sls_credit_note_lines;
DROP TABLE sls_credit_notes;
DROP SEQUENCE sls_credit_note_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'CREDIT_NOTE';
DELETE FROM core_document_sequences WHERE document_type = 'CREDIT_NOTE';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'credit_note.%';
DELETE FROM core_permissions WHERE code LIKE 'credit_note.%';
