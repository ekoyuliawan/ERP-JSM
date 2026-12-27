-- +goose Up
-- Pembayaran Vendor (GLOSSARY: Vendor Payment, spec #436), owned by procurement: money paid out of
-- one Cash Account, settled against the open AP Bills of one Vendor. The Cash Account is reached
-- through finance, the AP Bills are the module's own and kept with a foreign key.

INSERT INTO core_permissions (code) VALUES
    ('vendor_payment.create'),
    ('vendor_payment.read'),
    ('vendor_payment.submit'),
    ('vendor_payment.post'),
    ('vendor_payment.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('vendor_payment.create'), ('vendor_payment.read'), ('vendor_payment.submit'),
    ('vendor_payment.post'), ('vendor_payment.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- No Document Sequence is seeded: a Pembayaran Vendor is numbered per Cash Account, and each
-- account's sequence is created from the registration's template when its first number is asked for.

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE prc_vendor_payment_draft_seq;

CREATE TABLE prc_vendor_payments (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    vendor_id                   UUID NOT NULL REFERENCES prc_vendors (id),
    -- The Cash Account is finance's: no foreign key across modules.
    cash_account_id             UUID NOT NULL,
    document_date               DATE NOT NULL,
    reference                   TEXT CHECK (reference = btrim(reference) AND reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    -- The Vendor's account the money goes to, frozen on submit; null in a DRAFT, and all three null
    -- for a Vendor who has none.
    vendor_bank_name            TEXT,
    vendor_bank_account_number  TEXT,
    vendor_bank_account_holder  TEXT,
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
    CHECK ((vendor_bank_name IS NULL) = (vendor_bank_account_number IS NULL)
           AND (vendor_bank_name IS NULL) = (vendor_bank_account_holder IS NULL)),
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

CREATE INDEX prc_vendor_payments_document_date_idx ON prc_vendor_payments (document_date DESC, created_at DESC);
CREATE INDEX prc_vendor_payments_vendor_idx ON prc_vendor_payments (vendor_id, document_date DESC);
CREATE INDEX prc_vendor_payments_cash_account_idx ON prc_vendor_payments (cash_account_id, document_date DESC);
-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX prc_vendor_payments_submitted_idx ON prc_vendor_payments (document_date) WHERE status = 'SUBMITTED';

-- One row per open bill a payment settles. Dilunasi is cash + discount; discount (Potongan) stays 0
-- until its ticket.
CREATE TABLE prc_vendor_payment_allocations (
    id                  UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Allocations go with their draft when it is deleted; nothing else ever deletes a document.
    vendor_payment_id   UUID NOT NULL REFERENCES prc_vendor_payments (id) ON DELETE CASCADE,
    line_no             INTEGER NOT NULL CHECK (line_no >= 1),
    ap_bill_id          UUID NOT NULL REFERENCES prc_ap_bills (id),
    cash                NUMERIC(20, 4) NOT NULL CHECK (cash >= 0),
    discount            NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (discount >= 0),
    UNIQUE (vendor_payment_id, line_no),
    UNIQUE (vendor_payment_id, ap_bill_id),
    CHECK (cash + discount > 0)
);

-- Reading what a bill has left looks for the allocations that name it.
CREATE INDEX prc_vendor_payment_allocations_bill_idx ON prc_vendor_payment_allocations (ap_bill_id);

-- +goose Down
DROP TABLE prc_vendor_payment_allocations;
DROP TABLE prc_vendor_payments;
DROP SEQUENCE prc_vendor_payment_draft_seq;
DELETE FROM core_document_sequence_counters WHERE document_type = 'VENDOR_PAYMENT';
DELETE FROM core_document_sequences WHERE document_type = 'VENDOR_PAYMENT';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'vendor_payment.%';
DELETE FROM core_permissions WHERE code LIKE 'vendor_payment.%';
