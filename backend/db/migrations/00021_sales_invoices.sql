-- +goose Up
-- Sales Invoice (GLOSSARY: Sales Invoice, label Faktur Penjualan), owned by sales. Account and
-- Tax Code ids are kept without a foreign key to fin_ tables (ADR 0014); sales checks them
-- through finance when it saves, submits and posts.

INSERT INTO core_permissions (code) VALUES
    ('sales_invoice.create'),
    ('sales_invoice.read');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('sales_invoice.create'), ('sales_invoice.read')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE sls_sales_invoice_draft_seq;

CREATE TABLE sls_sales_invoices (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    customer_id                 UUID NOT NULL REFERENCES sls_customers (id),
    invoice_date                DATE NOT NULL,
    due_date                    DATE NOT NULL CHECK (due_date >= invoice_date),
    customer_reference          TEXT CHECK (customer_reference = btrim(customer_reference) AND customer_reference <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    -- The Customer as invoiced, frozen on submit (GLOSSARY: Sales Invoice); null in a DRAFT.
    customer_name               TEXT,
    customer_npwp               TEXT,
    customer_nitku              TEXT,
    customer_address            TEXT,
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
    -- Only a POSTED (or later VOIDED) invoice carries its official number.
    CHECK ((number IS NULL) = (status IN ('DRAFT', 'SUBMITTED')))
);

CREATE INDEX sls_sales_invoices_invoice_date_idx ON sls_sales_invoices (invoice_date DESC, created_at DESC);

CREATE TABLE sls_sales_invoice_lines (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes an invoice.
    sales_invoice_id   UUID NOT NULL REFERENCES sls_sales_invoices (id) ON DELETE CASCADE,
    line_no            INTEGER NOT NULL CHECK (line_no >= 1),
    item_id            UUID NOT NULL REFERENCES core_items (id),
    description        TEXT NOT NULL CHECK (description = btrim(description) AND description <> ''),
    quantity           NUMERIC(20, 4) NOT NULL CHECK (quantity > 0),
    -- unit and revenue_account_id are copied from the Item on every save (spec #54).
    unit               TEXT NOT NULL,
    unit_price         NUMERIC(20, 4) NOT NULL CHECK (unit_price >= 0),
    amount             NUMERIC(20, 4) NOT NULL CHECK (amount >= 0),
    tax_code_id        UUID,
    -- A line without a Tax Code bears no PPN (ADR 0004).
    dpp_amount         NUMERIC(20, 4) NOT NULL CHECK (dpp_amount >= 0),
    ppn_amount         NUMERIC(20, 4) NOT NULL CHECK (ppn_amount >= 0),
    revenue_account_id UUID NOT NULL,
    cost_center_id     UUID REFERENCES core_cost_centers (id),
    UNIQUE (sales_invoice_id, line_no),
    CHECK (tax_code_id IS NOT NULL OR (dpp_amount = 0 AND ppn_amount = 0))
);

-- +goose Down
DROP TABLE sls_sales_invoice_lines;
DROP TABLE sls_sales_invoices;
DROP SEQUENCE sls_sales_invoice_draft_seq;
DELETE FROM core_role_permissions WHERE permission_code IN ('sales_invoice.create', 'sales_invoice.read');
DELETE FROM core_permissions WHERE code IN ('sales_invoice.create', 'sales_invoice.read');
