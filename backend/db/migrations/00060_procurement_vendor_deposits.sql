-- +goose Up
-- Uang Muka Vendor (GLOSSARY: Vendor Deposit, spec #436) shares the table of Tagihan Vendor, told
-- apart by kind (ADR 0021, the pattern of ADR 0017). Its one value is its one line, whose Account is
-- not chosen but comes from the PURCHASE_DEPOSIT mapping.

INSERT INTO core_permissions (code) VALUES
    ('vendor_deposit.create'),
    ('vendor_deposit.read'),
    ('vendor_deposit.submit'),
    ('vendor_deposit.post'),
    ('vendor_deposit.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('vendor_deposit.create'), ('vendor_deposit.read'), ('vendor_deposit.submit'), ('vendor_deposit.post'),
    ('vendor_deposit.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('VENDOR_DEPOSIT', 'UMV/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

CREATE SEQUENCE prc_vendor_deposit_draft_seq;

ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_kind_check,
    ADD CONSTRAINT prc_ap_bills_kind_check CHECK (kind IN ('AP_BILL', 'VENDOR_DEPOSIT')),
    -- Each kind has its own draft codes and numbers.
    DROP CONSTRAINT prc_ap_bills_draft_code_key,
    DROP CONSTRAINT prc_ap_bills_number_key,
    ADD CONSTRAINT prc_ap_bills_draft_code_key UNIQUE (kind, draft_code),
    ADD CONSTRAINT prc_ap_bills_number_key UNIQUE (kind, number),
    ADD CONSTRAINT prc_ap_bills_deposit_no_deductions CHECK (kind <> 'VENDOR_DEPOSIT' OR total_deductions = 0);

ALTER TABLE prc_ap_bill_lines ALTER COLUMN account_id DROP NOT NULL;

-- +goose Down
-- Fails while a Uang Muka Vendor exists, rather than throwing it away.
ALTER TABLE prc_ap_bill_lines ALTER COLUMN account_id SET NOT NULL;
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_deposit_no_deductions,
    DROP CONSTRAINT prc_ap_bills_number_key,
    DROP CONSTRAINT prc_ap_bills_draft_code_key,
    ADD CONSTRAINT prc_ap_bills_draft_code_key UNIQUE (draft_code),
    ADD CONSTRAINT prc_ap_bills_number_key UNIQUE (number),
    DROP CONSTRAINT prc_ap_bills_kind_check,
    ADD CONSTRAINT prc_ap_bills_kind_check CHECK (kind IN ('AP_BILL'));
DROP SEQUENCE prc_vendor_deposit_draft_seq;
DELETE FROM core_document_sequences WHERE document_type = 'VENDOR_DEPOSIT';
DELETE FROM core_role_permissions WHERE permission_code IN
    ('vendor_deposit.create', 'vendor_deposit.read', 'vendor_deposit.submit', 'vendor_deposit.post', 'vendor_deposit.void');
DELETE FROM core_permissions WHERE code IN
    ('vendor_deposit.create', 'vendor_deposit.read', 'vendor_deposit.submit', 'vendor_deposit.post', 'vendor_deposit.void');
