-- +goose Up
-- Customer Refund (GLOSSARY: Customer Refund, label Pengembalian Dana Pelanggan, spec #154), owned
-- by sales: cash paid back to a Customer out of one Cash Account, as much as the Customer's Kredit
-- Pelanggan available on its date. The credit it draws is recorded per source in
-- sls_customer_credit_uses beside what Customer Payments draw, so a Void of a source can name it.

INSERT INTO core_permissions (code) VALUES
    ('customer_refund.create'),
    ('customer_refund.read'),
    ('customer_refund.submit'),
    ('customer_refund.post'),
    ('customer_refund.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('customer_refund.create'), ('customer_refund.read'), ('customer_refund.submit'),
    ('customer_refund.post'), ('customer_refund.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- No Document Sequence is seeded: a Pengembalian Dana Pelanggan is numbered per Cash Account, and
-- each account's sequence is created from the registration's template when its first number is asked for.

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE sls_customer_refund_draft_seq;

CREATE TABLE sls_customer_refunds (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    customer_id                 UUID NOT NULL REFERENCES sls_customers (id),
    -- The Cash Account is finance's: no foreign key across modules.
    cash_account_id             UUID NOT NULL,
    document_date               DATE NOT NULL,
    amount                      NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    reference                   TEXT CHECK (reference = btrim(reference) AND reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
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

CREATE INDEX sls_customer_refunds_document_date_idx ON sls_customer_refunds (document_date DESC, created_at DESC);
CREATE INDEX sls_customer_refunds_customer_idx ON sls_customer_refunds (customer_id, document_date DESC);
CREATE INDEX sls_customer_refunds_cash_account_idx ON sls_customer_refunds (cash_account_id, document_date DESC);

-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX sls_customer_refunds_submitted_idx ON sls_customer_refunds (document_date) WHERE status = 'SUBMITTED';

-- A credit use is drawn by a Customer Payment (Kredit dipakai) or by a Customer Refund: exactly one
-- of the two users is named. A row still exists only while its user is POSTED.
ALTER TABLE sls_customer_credit_uses ALTER COLUMN user_payment_id DROP NOT NULL;
ALTER TABLE sls_customer_credit_uses ADD COLUMN user_refund_id UUID REFERENCES sls_customer_refunds (id);
ALTER TABLE sls_customer_credit_uses ADD CONSTRAINT sls_customer_credit_uses_one_user_check CHECK ((user_payment_id IS NULL) <> (user_refund_id IS NULL));
ALTER TABLE sls_customer_credit_uses ADD CONSTRAINT sls_customer_credit_uses_refund_source_key UNIQUE (user_refund_id, source_payment_id);

CREATE INDEX sls_customer_credit_uses_refund_idx ON sls_customer_credit_uses (user_refund_id) WHERE user_refund_id IS NOT NULL;

-- +goose Down
DROP INDEX sls_customer_credit_uses_refund_idx;
ALTER TABLE sls_customer_credit_uses DROP CONSTRAINT sls_customer_credit_uses_refund_source_key;
ALTER TABLE sls_customer_credit_uses DROP CONSTRAINT sls_customer_credit_uses_one_user_check;
DELETE FROM sls_customer_credit_uses WHERE user_payment_id IS NULL;
ALTER TABLE sls_customer_credit_uses DROP COLUMN user_refund_id;
ALTER TABLE sls_customer_credit_uses ALTER COLUMN user_payment_id SET NOT NULL;
DROP TABLE sls_customer_refunds;
DROP SEQUENCE sls_customer_refund_draft_seq;
DELETE FROM core_role_permissions WHERE permission_code LIKE 'customer_refund.%';
DELETE FROM core_permissions WHERE code LIKE 'customer_refund.%';
