-- +goose Up
-- Voiding a Sales Invoice: POSTED → VOIDED writes its Reversing Journal Entry on the void date,
-- as a Manual Journal is voided (ADR 0007).

INSERT INTO core_permissions (code) VALUES ('sales_invoice.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, 'sales_invoice.void'
FROM core_roles r
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A VOIDED invoice carries its reversal, the void date and reason, and who voided it; no
-- other status carries any of them.
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_reversal_check CHECK ((reversal_journal_entry_id IS NULL) = (status <> 'VOIDED')),
    ADD CONSTRAINT sls_sales_invoices_void_date_check CHECK ((void_date IS NULL) = (status <> 'VOIDED')),
    ADD CONSTRAINT sls_sales_invoices_void_reason_check CHECK ((void_reason IS NULL) = (status <> 'VOIDED')),
    ADD CONSTRAINT sls_sales_invoices_voided_at_check CHECK ((voided_at IS NULL) = (status <> 'VOIDED')),
    ADD CONSTRAINT sls_sales_invoices_voided_by_check CHECK ((voided_by_user_id IS NULL) = (status <> 'VOIDED'));

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_reversal_check,
    DROP CONSTRAINT sls_sales_invoices_void_date_check,
    DROP CONSTRAINT sls_sales_invoices_void_reason_check,
    DROP CONSTRAINT sls_sales_invoices_voided_at_check,
    DROP CONSTRAINT sls_sales_invoices_voided_by_check;

DELETE FROM core_role_permissions WHERE permission_code = 'sales_invoice.void';
DELETE FROM core_permissions WHERE code = 'sales_invoice.void';
