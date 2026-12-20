-- +goose Up
-- Customer Payment (GLOSSARY: Customer Payment, label Penerimaan Pelanggan, spec #144), owned by
-- sales: money a Customer paid into one Cash Account, settled against the open invoices it names
-- (Sales Invoices and old invoices of a POSTED Opening Receivable). Its Customer and the invoices
-- are kept with foreign keys (the same module); the Cash Account is reached through finance.

INSERT INTO core_permissions (code) VALUES
    ('customer_payment.create'),
    ('customer_payment.read'),
    ('customer_payment.submit'),
    ('customer_payment.post'),
    ('customer_payment.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('customer_payment.create'), ('customer_payment.read'), ('customer_payment.submit'),
    ('customer_payment.post'), ('customer_payment.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- No Document Sequence is seeded: a Penerimaan Pelanggan is numbered per Cash Account, and each
-- account's sequence is created from the registration's template when its first number is asked for.

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE sls_customer_payment_draft_seq;

CREATE TABLE sls_customer_payments (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    customer_id                 UUID NOT NULL REFERENCES sls_customers (id),
    -- The Cash Account is finance's: no foreign key across modules.
    cash_account_id             UUID NOT NULL,
    document_date               DATE NOT NULL,
    cash_received               NUMERIC(20, 4) NOT NULL CHECK (cash_received >= 0),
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

CREATE INDEX sls_customer_payments_document_date_idx ON sls_customer_payments (document_date DESC, created_at DESC);
CREATE INDEX sls_customer_payments_customer_idx ON sls_customer_payments (customer_id, document_date DESC);
CREATE INDEX sls_customer_payments_cash_account_idx ON sls_customer_payments (cash_account_id, document_date DESC);

-- Closing a Fiscal Period counts the SUBMITTED documents dated in it (ADR 0012).
CREATE INDEX sls_customer_payments_submitted_idx ON sls_customer_payments (document_date) WHERE status = 'SUBMITTED';

-- One row per open invoice a payment settles, either a Sales Invoice or one old invoice of an
-- Opening Receivable: exactly one of the two references is set. settled (Dilunasi) is the sum of
-- the four components; discount, pph23_withheld and credit_used stay 0 until their tickets.
CREATE TABLE sls_customer_payment_allocations (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Allocations go with their draft when it is deleted; nothing else ever deletes a document.
    customer_payment_id         UUID NOT NULL REFERENCES sls_customer_payments (id) ON DELETE CASCADE,
    line_no                     INTEGER NOT NULL CHECK (line_no >= 1),
    sales_invoice_id            UUID REFERENCES sls_sales_invoices (id),
    opening_receivable_line_id  UUID REFERENCES sls_opening_receivable_lines (id),
    cash                        NUMERIC(20, 4) NOT NULL CHECK (cash >= 0),
    discount                    NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (discount >= 0),
    pph23_withheld              NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (pph23_withheld >= 0),
    credit_used                 NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (credit_used >= 0),
    UNIQUE (customer_payment_id, line_no),
    UNIQUE (customer_payment_id, sales_invoice_id),
    UNIQUE (customer_payment_id, opening_receivable_line_id),
    CHECK ((sales_invoice_id IS NULL) <> (opening_receivable_line_id IS NULL)),
    CHECK (cash + discount + pph23_withheld + credit_used > 0)
);

-- Reading what an invoice has left looks for the allocations that name it.
CREATE INDEX sls_customer_payment_allocations_invoice_idx ON sls_customer_payment_allocations (sales_invoice_id) WHERE sales_invoice_id IS NOT NULL;
CREATE INDEX sls_customer_payment_allocations_old_invoice_idx ON sls_customer_payment_allocations (opening_receivable_line_id) WHERE opening_receivable_line_id IS NOT NULL;

-- +goose Down
DROP TABLE sls_customer_payment_allocations;
DROP TABLE sls_customer_payments;
DROP SEQUENCE sls_customer_payment_draft_seq;
DELETE FROM core_role_permissions WHERE permission_code LIKE 'customer_payment.%';
DELETE FROM core_permissions WHERE code LIKE 'customer_payment.%';
