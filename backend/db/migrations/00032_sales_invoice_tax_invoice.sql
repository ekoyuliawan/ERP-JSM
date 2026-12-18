-- +goose Up
-- Faktur Pajak (GLOSSARY: Faktur Pajak, spec #154) as Coretax issued it, recorded on the POSTED
-- Sales Invoice it levies PPN on. It is a tax note, not a transaction: it is outside the
-- Document Status and the invoice's version, and journals nothing.

INSERT INTO core_permissions (code) VALUES ('faktur_pajak.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'faktur_pajak.update'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

ALTER TABLE sls_sales_invoices
    -- 2 digits transaction code, 2 digits status code, 13 digits serial number, no separators
    -- (PER-11/PJ/2025 Pasal 37 ayat (1)).
    ADD COLUMN tax_invoice_number TEXT UNIQUE CHECK (tax_invoice_number ~ '^[0-9]{17}$'),
    ADD COLUMN tax_invoice_date DATE,
    ADD COLUMN tax_invoice_recorded_at TIMESTAMPTZ,
    ADD COLUMN tax_invoice_recorded_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_sales_invoices_tax_invoice_whole CHECK (
        (tax_invoice_number IS NULL) = (tax_invoice_date IS NULL)
        AND (tax_invoice_number IS NULL) = (tax_invoice_recorded_at IS NULL)
        AND (tax_invoice_number IS NULL) = (tax_invoice_recorded_by_user_id IS NULL)
    ),
    -- A DRAFT or SUBMITTED invoice has no Faktur Pajak: Coretax issues it after the invoice.
    ADD CONSTRAINT sls_sales_invoices_tax_invoice_after_posting CHECK (
        tax_invoice_number IS NULL OR status IN ('POSTED', 'VOIDED')
    );

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_tax_invoice_after_posting,
    DROP CONSTRAINT sls_sales_invoices_tax_invoice_whole,
    DROP COLUMN tax_invoice_recorded_by_user_id,
    DROP COLUMN tax_invoice_recorded_at,
    DROP COLUMN tax_invoice_date,
    DROP COLUMN tax_invoice_number;
DELETE FROM core_role_permissions WHERE permission_code = 'faktur_pajak.update';
DELETE FROM core_permissions WHERE code = 'faktur_pajak.update';
