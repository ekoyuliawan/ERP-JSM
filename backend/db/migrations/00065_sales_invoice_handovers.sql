-- +goose Up
-- Invoice Handover (GLOSSARY: Invoice Handover, label Tanda Terima Faktur, spec #488), owned by
-- sales: the record that Sales Invoices were handed to their Customer. It is not a Source Document:
-- it journals nothing and changes nothing about an invoice.

INSERT INTO core_permissions (code) VALUES
    ('invoice_handover.create'),
    ('invoice_handover.read'),
    ('invoice_handover.update'),
    ('invoice_handover.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('invoice_handover.create'), ('invoice_handover.read'), ('invoice_handover.update'),
    ('invoice_handover.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Numbered when it is created, counted again each month of its handover date.
INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('INVOICE_HANDOVER', 'TTF/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

CREATE TABLE sls_invoice_handovers (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    number                      TEXT NOT NULL UNIQUE,
    customer_id                 UUID NOT NULL REFERENCES sls_customers (id),
    -- As the Customer was when the handover was made, so a reprint of the signed paper reads the same.
    customer_name               TEXT NOT NULL,
    billing_address             TEXT NOT NULL,
    handover_date               DATE NOT NULL,
    enclosures                  TEXT[] NOT NULL DEFAULT '{}'
        CHECK (enclosures <@ ARRAY['INVOICE', 'TAX_INVOICE', 'RECEIPT', 'CONTRACT', 'WORK_REPORT']),
    other_enclosures            TEXT CHECK (other_enclosures = btrim(other_enclosures) AND other_enclosures <> ''),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    status                      TEXT NOT NULL DEFAULT 'AWAITING' CHECK (status IN ('AWAITING', 'RECEIVED', 'CANCELLED')),
    recipient_name              TEXT CHECK (recipient_name = btrim(recipient_name) AND recipient_name <> ''),
    received_date               DATE,
    receipt_recorded_at         TIMESTAMPTZ,
    receipt_recorded_by_user_id UUID REFERENCES core_users (id),
    cancel_reason               TEXT CHECK (cancel_reason = btrim(cancel_reason) AND cancel_reason <> ''),
    cancelled_at                TIMESTAMPTZ,
    cancelled_by_user_id        UUID REFERENCES core_users (id),
    version                     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at                  TIMESTAMPTZ NOT NULL,
    created_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    updated_at                  TIMESTAMPTZ NOT NULL,
    updated_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    CHECK (received_date >= handover_date),
    -- A receipt is whole or absent; a cancelled handover keeps the one it had.
    CHECK ((received_date IS NULL) = (recipient_name IS NULL)),
    CHECK ((received_date IS NULL) = (receipt_recorded_at IS NULL)),
    CHECK ((received_date IS NULL) = (receipt_recorded_by_user_id IS NULL)),
    CHECK (status <> 'AWAITING' OR received_date IS NULL),
    CHECK (status <> 'RECEIVED' OR received_date IS NOT NULL),
    CHECK ((cancelled_at IS NULL) = (status <> 'CANCELLED')),
    CHECK ((cancelled_by_user_id IS NULL) = (status <> 'CANCELLED')),
    CHECK ((cancel_reason IS NULL) = (status <> 'CANCELLED'))
);

CREATE INDEX sls_invoice_handovers_date_idx ON sls_invoice_handovers (handover_date DESC, created_at DESC);
CREATE INDEX sls_invoice_handovers_customer_idx ON sls_invoice_handovers (customer_id, handover_date DESC);

CREATE TABLE sls_invoice_handover_invoices (
    handover_id      UUID NOT NULL REFERENCES sls_invoice_handovers (id),
    line_no          INTEGER NOT NULL CHECK (line_no >= 1),
    sales_invoice_id UUID NOT NULL REFERENCES sls_sales_invoices (id),
    -- Set when the handover is cancelled, which frees the invoice for another one.
    released         BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (handover_id, line_no),
    UNIQUE (handover_id, sales_invoice_id)
);

-- An invoice is in one handover that is not cancelled, however many are made at once.
CREATE UNIQUE INDEX sls_invoice_handover_invoices_active_key
    ON sls_invoice_handover_invoices (sales_invoice_id) WHERE NOT released;

-- +goose Down
DROP TABLE sls_invoice_handover_invoices;
DROP TABLE sls_invoice_handovers;
DELETE FROM core_document_sequence_counters WHERE document_type = 'INVOICE_HANDOVER';
DELETE FROM core_document_sequences WHERE document_type = 'INVOICE_HANDOVER';
DELETE FROM core_role_permissions WHERE permission_code LIKE 'invoice_handover.%';
DELETE FROM core_permissions WHERE code LIKE 'invoice_handover.%';
