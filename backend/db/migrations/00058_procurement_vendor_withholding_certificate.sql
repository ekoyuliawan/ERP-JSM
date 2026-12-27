-- +goose Up
-- Bukti Potong Vendor (GLOSSARY: Vendor Withholding Certificate, spec #436): the number and date of
-- the Bukti Potong PPh 23 the company made in Coretax for a POSTED AP Bill. A tax note: recording it
-- journals nothing and leaves the bill's version alone. One number may cover several bills of a Vendor.

INSERT INTO core_permissions (code) VALUES ('vendor_withholding_certificate.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'vendor_withholding_certificate.update'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

ALTER TABLE prc_ap_bills
    ADD COLUMN withholding_certificate_number TEXT,
    ADD COLUMN withholding_certificate_date DATE,
    ADD COLUMN withholding_certificate_recorded_at TIMESTAMPTZ,
    ADD COLUMN withholding_certificate_recorded_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT prc_ap_bills_withholding_certificate_whole CHECK (
        (withholding_certificate_number IS NULL) = (withholding_certificate_date IS NULL)
        AND (withholding_certificate_number IS NULL) = (withholding_certificate_recorded_at IS NULL)
        AND (withholding_certificate_number IS NULL) = (withholding_certificate_recorded_by_user_id IS NULL)
    ),
    -- Only a POSTED bill that withholds PPh 23 has one, so a bill cannot be voided while it is recorded.
    ADD CONSTRAINT prc_ap_bills_withholding_certificate_posted CHECK (
        withholding_certificate_number IS NULL OR (status = 'POSTED' AND total_pph23 > 0)
    );

-- +goose Down
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_withholding_certificate_posted,
    DROP CONSTRAINT prc_ap_bills_withholding_certificate_whole,
    DROP COLUMN withholding_certificate_recorded_by_user_id,
    DROP COLUMN withholding_certificate_recorded_at,
    DROP COLUMN withholding_certificate_date,
    DROP COLUMN withholding_certificate_number;
DELETE FROM core_role_permissions WHERE permission_code = 'vendor_withholding_certificate.update';
DELETE FROM core_permissions WHERE code = 'vendor_withholding_certificate.update';
