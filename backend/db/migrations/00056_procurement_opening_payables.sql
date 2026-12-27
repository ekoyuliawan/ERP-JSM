-- +goose Up
-- Saldo Awal Utang (GLOSSARY: Opening Payable, spec #436), owned by procurement: what is still owed on
-- the bills of before Go-Live, one row per old bill. A row is an open bill that Pembayaran Vendor
-- settles like a Tagihan Vendor, so an allocation names either a bill or such a row.

INSERT INTO core_permissions (code) VALUES
    ('opening_payable.create'),
    ('opening_payable.read'),
    ('opening_payable.submit'),
    ('opening_payable.post'),
    ('opening_payable.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('opening_payable.create'), ('opening_payable.read'), ('opening_payable.submit'),
    ('opening_payable.post'), ('opening_payable.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('OPENING_PAYABLE', 'SAU/{YYYY}/{SEQ:4}', 'YEARLY');

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE prc_opening_payable_draft_seq;

CREATE TABLE prc_opening_payables (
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

CREATE INDEX prc_opening_payables_document_date_idx ON prc_opening_payables (document_date DESC, created_at DESC);
-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX prc_opening_payables_submitted_idx ON prc_opening_payables (document_date) WHERE status = 'SUBMITTED';

-- One row per old bill, numbered as the Vendor numbered it, kept as typed.
CREATE TABLE prc_opening_payable_lines (
    id                   UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a document.
    opening_payable_id   UUID NOT NULL REFERENCES prc_opening_payables (id) ON DELETE CASCADE,
    line_no              INTEGER NOT NULL CHECK (line_no >= 1),
    vendor_id            UUID NOT NULL REFERENCES prc_vendors (id),
    vendor_bill_number   TEXT NOT NULL CHECK (vendor_bill_number = btrim(vendor_bill_number) AND vendor_bill_number <> ''),
    bill_date            DATE NOT NULL,
    due_date             DATE NOT NULL CHECK (due_date >= bill_date),
    outstanding_amount   NUMERIC(20, 4) NOT NULL CHECK (outstanding_amount > 0),
    UNIQUE (opening_payable_id, line_no)
);

-- A bill number of a Vendor is looked for here and in prc_ap_bills, whatever its case.
CREATE INDEX prc_opening_payable_lines_number_idx ON prc_opening_payable_lines (vendor_id, lower(vendor_bill_number));

ALTER TABLE prc_vendor_payment_allocations
    ALTER COLUMN ap_bill_id DROP NOT NULL,
    ADD COLUMN opening_payable_line_id UUID REFERENCES prc_opening_payable_lines (id),
    ADD CONSTRAINT prc_vendor_payment_allocations_bill_check
        CHECK ((ap_bill_id IS NULL) <> (opening_payable_line_id IS NULL)),
    ADD CONSTRAINT prc_vendor_payment_allocations_opening_key
        UNIQUE (vendor_payment_id, opening_payable_line_id);

CREATE INDEX prc_vendor_payment_allocations_opening_idx
    ON prc_vendor_payment_allocations (opening_payable_line_id) WHERE opening_payable_line_id IS NOT NULL;

-- +goose Down
DELETE FROM prc_vendor_payment_allocations WHERE opening_payable_line_id IS NOT NULL;
ALTER TABLE prc_vendor_payment_allocations
    DROP CONSTRAINT prc_vendor_payment_allocations_bill_check,
    DROP COLUMN opening_payable_line_id,
    ALTER COLUMN ap_bill_id SET NOT NULL;
DROP TABLE prc_opening_payable_lines;
DROP TABLE prc_opening_payables;
DROP SEQUENCE prc_opening_payable_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'OPENING_PAYABLE';
DELETE FROM core_document_sequences WHERE document_type = 'OPENING_PAYABLE';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'opening_payable.%';
DELETE FROM core_permissions WHERE code LIKE 'opening_payable.%';
