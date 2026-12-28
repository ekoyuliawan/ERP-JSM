-- +goose Up
-- Uang Muka Pelanggan (GLOSSARY: Customer Deposit, spec #488) shares the table of Faktur Penjualan,
-- told apart by kind (ADR 0023, the pattern of ADR 0017 and 0021). Its one value is its one line, which
-- names no Item and whose Account is not chosen but comes from the SALES_DEPOSIT mapping.

INSERT INTO core_permissions (code) VALUES
    ('customer_deposit.create'),
    ('customer_deposit.read'),
    ('customer_deposit.submit'),
    ('customer_deposit.post'),
    ('customer_deposit.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('customer_deposit.create'), ('customer_deposit.read'), ('customer_deposit.submit'), ('customer_deposit.post'),
    ('customer_deposit.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('CUSTOMER_DEPOSIT', 'UMP/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

CREATE SEQUENCE sls_customer_deposit_draft_seq;

ALTER TABLE sls_sales_invoices
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'SALES_INVOICE' CHECK (kind IN ('SALES_INVOICE', 'CUSTOMER_DEPOSIT')),
    -- Each kind has its own draft codes and numbers. A Faktur Pajak number stays one of both.
    DROP CONSTRAINT sls_sales_invoices_draft_code_key,
    DROP CONSTRAINT sls_sales_invoices_number_key,
    ADD CONSTRAINT sls_sales_invoices_draft_code_key UNIQUE (kind, draft_code),
    ADD CONSTRAINT sls_sales_invoices_number_key UNIQUE (kind, number),
    -- The Account a Uang Muka Pelanggan credited when it was posted, which a deduction of it debits even
    -- after SALES_DEPOSIT is remapped. NULL on the other kind and before posting.
    ADD COLUMN deposit_account_id UUID,
    ADD CONSTRAINT sls_sales_invoices_deposit_account_check CHECK (kind = 'CUSTOMER_DEPOSIT' OR deposit_account_id IS NULL);

ALTER TABLE sls_sales_invoice_lines
    ALTER COLUMN item_id DROP NOT NULL,
    ALTER COLUMN revenue_account_id DROP NOT NULL;

-- +goose Down
-- Fails while a Uang Muka Pelanggan exists, rather than throwing it away.
ALTER TABLE sls_sales_invoice_lines
    ALTER COLUMN item_id SET NOT NULL,
    ALTER COLUMN revenue_account_id SET NOT NULL;
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_deposit_account_check,
    DROP COLUMN deposit_account_id,
    DROP CONSTRAINT sls_sales_invoices_number_key,
    DROP CONSTRAINT sls_sales_invoices_draft_code_key,
    ADD CONSTRAINT sls_sales_invoices_draft_code_key UNIQUE (draft_code),
    ADD CONSTRAINT sls_sales_invoices_number_key UNIQUE (number),
    DROP COLUMN kind;
DROP SEQUENCE sls_customer_deposit_draft_seq;
DELETE FROM core_document_sequences WHERE document_type = 'CUSTOMER_DEPOSIT';
DELETE FROM core_role_permissions WHERE permission_code IN
    ('customer_deposit.create', 'customer_deposit.read', 'customer_deposit.submit', 'customer_deposit.post', 'customer_deposit.void');
DELETE FROM core_permissions WHERE code IN
    ('customer_deposit.create', 'customer_deposit.read', 'customer_deposit.submit', 'customer_deposit.post', 'customer_deposit.void');
