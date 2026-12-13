-- +goose Up
-- Submitting a Sales Invoice: DRAFT → SUBMITTED checks it in full and freezes the Customer on
-- it, and a SUBMITTED invoice may go back to DRAFT (maker-checker through Permissions).

INSERT INTO core_permissions (code) VALUES
    ('sales_invoice.submit'),
    ('sales_invoice.post');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('sales_invoice.submit'), ('sales_invoice.post')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A DRAFT carries neither the frozen Customer nor who submitted it; every later status does.
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_billed_name_check CHECK ((customer_name IS NULL) = (status = 'DRAFT')),
    ADD CONSTRAINT sls_sales_invoices_billed_address_check CHECK ((customer_address IS NULL) = (status = 'DRAFT')),
    ADD CONSTRAINT sls_sales_invoices_submitted_at_check CHECK ((submitted_at IS NULL) = (status = 'DRAFT')),
    ADD CONSTRAINT sls_sales_invoices_submitted_by_check CHECK ((submitted_by_user_id IS NULL) = (status = 'DRAFT'));

-- Closing a Fiscal Period counts the SUBMITTED invoices dated in it (ADR 0012).
CREATE INDEX sls_sales_invoices_submitted_idx ON sls_sales_invoices (invoice_date) WHERE status = 'SUBMITTED';

-- +goose Down
DROP INDEX sls_sales_invoices_submitted_idx;
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_billed_name_check,
    DROP CONSTRAINT sls_sales_invoices_billed_address_check,
    DROP CONSTRAINT sls_sales_invoices_submitted_at_check,
    DROP CONSTRAINT sls_sales_invoices_submitted_by_check;

DELETE FROM core_role_permissions WHERE permission_code IN ('sales_invoice.submit', 'sales_invoice.post');
DELETE FROM core_permissions WHERE code IN ('sales_invoice.submit', 'sales_invoice.post');
