-- +goose Up
-- Faktur Pajak (GLOSSARY: Faktur Pajak) a Vendor issued for an AP Bill (spec #436), typed on the
-- Draf or recorded on the POSTED bill. A tax note: recording it journals nothing and leaves the
-- bill's version alone.

INSERT INTO core_permissions (code) VALUES ('vendor_tax_invoice.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'vendor_tax_invoice.update'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

ALTER TABLE prc_ap_bills
    ADD COLUMN tax_invoice_number TEXT CHECK (tax_invoice_number ~ '^[0-9]{17}$'),
    ADD COLUMN tax_invoice_date DATE,
    ADD COLUMN tax_invoice_recorded_at TIMESTAMPTZ,
    ADD COLUMN tax_invoice_recorded_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT prc_ap_bills_tax_invoice_whole CHECK (
        (tax_invoice_number IS NULL) = (tax_invoice_date IS NULL)
        AND (tax_invoice_number IS NULL) = (tax_invoice_recorded_at IS NULL)
        AND (tax_invoice_number IS NULL) = (tax_invoice_recorded_by_user_id IS NULL)
    );

-- One Faktur Pajak belongs to one purchasing document; a VOIDED one releases it.
CREATE UNIQUE INDEX prc_ap_bills_tax_invoice_number_key ON prc_ap_bills (tax_invoice_number)
    WHERE status <> 'VOIDED';

-- +goose Down
DROP INDEX prc_ap_bills_tax_invoice_number_key;
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_tax_invoice_whole,
    DROP COLUMN tax_invoice_recorded_by_user_id,
    DROP COLUMN tax_invoice_recorded_at,
    DROP COLUMN tax_invoice_date,
    DROP COLUMN tax_invoice_number;
DELETE FROM core_role_permissions WHERE permission_code = 'vendor_tax_invoice.update';
DELETE FROM core_permissions WHERE code = 'vendor_tax_invoice.update';
