-- +goose Up
-- Roles are managed in the application (ADR 0020). The Permissions over Users and Roles are
-- only ever held by ADMINISTRATOR, which core enforces.

INSERT INTO core_permissions (code) VALUES
    ('role.create'),
    ('role.read'),
    ('role.update'),
    ('user.create'),
    ('user.read'),
    ('user.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('role.create'), ('role.read'), ('role.update'),
                   ('user.create'), ('user.read'), ('user.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Roles made by hand before there was a screen for them are made to fit the new rule without
-- stopping the upgrade: a name is cut to what it may be, and of two names that then differ only
-- by case, the later one is numbered. The system Role keeps its name.
ALTER TABLE core_roles
    DROP CONSTRAINT core_roles_name_key,
    DROP CONSTRAINT core_roles_name_check;

UPDATE core_roles SET name = btrim(left(btrim(name), 100));

-- +goose StatementBegin
DO $$
DECLARE
    clash     record;
    suffix    text;
    candidate text;
    n         integer;
BEGIN
    FOR clash IN
        SELECT id, name FROM (
            SELECT id, name, row_number() OVER (PARTITION BY lower(name) ORDER BY is_system DESC, id) AS place
            FROM core_roles
        ) AS ranked
        WHERE place > 1
        ORDER BY id
    LOOP
        n := 1;
        LOOP
            n := n + 1;
            suffix := ' (' || n || ')';
            candidate := btrim(left(clash.name, 100 - char_length(suffix))) || suffix;
            EXIT WHEN NOT EXISTS (SELECT 1 FROM core_roles WHERE lower(name) = lower(candidate));
        END LOOP;
        UPDATE core_roles SET name = candidate WHERE id = clash.id;
    END LOOP;
END $$;
-- +goose StatementEnd

ALTER TABLE core_roles
    ADD COLUMN version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    ADD COLUMN updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- NULL means Provisioning or a migration wrote the Role, not a User.
    ADD COLUMN updated_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT core_roles_name_check CHECK (name = btrim(name) AND name <> '' AND char_length(name) <= 100);

CREATE UNIQUE INDEX core_roles_name_key ON core_roles (lower(name));

-- The starting Roles of spec #390, ordinary Roles an Instance may change or delete. Each
-- Permission is written out, not matched by a pattern, so a later catalog does not change what
-- this migration gives. A name already taken is left as it is, Permissions included.
WITH seed (name, permission_code) AS (
    VALUES
        ('Staf Penjualan', 'sales_invoice.create'),
        ('Staf Penjualan', 'sales_invoice.read'),
        ('Staf Penjualan', 'sales_invoice.submit'),
        ('Staf Penjualan', 'credit_note.create'),
        ('Staf Penjualan', 'credit_note.read'),
        ('Staf Penjualan', 'credit_note.submit'),
        ('Staf Penjualan', 'customer.create'),
        ('Staf Penjualan', 'customer.read'),
        ('Staf Penjualan', 'customer.update'),
        ('Staf Penjualan', 'item.create'),
        ('Staf Penjualan', 'item.read'),
        ('Staf Penjualan', 'item.update'),
        ('Staf Penjualan', 'payment_term.read'),
        ('Staf Penjualan', 'customer_payment.read'),

        ('Staf Kas & Bank', 'customer_payment.create'),
        ('Staf Kas & Bank', 'customer_payment.read'),
        ('Staf Kas & Bank', 'customer_payment.submit'),
        ('Staf Kas & Bank', 'customer_refund.create'),
        ('Staf Kas & Bank', 'customer_refund.read'),
        ('Staf Kas & Bank', 'customer_refund.submit'),
        ('Staf Kas & Bank', 'cash_receipt.create'),
        ('Staf Kas & Bank', 'cash_receipt.read'),
        ('Staf Kas & Bank', 'cash_receipt.submit'),
        ('Staf Kas & Bank', 'cash_disbursement.create'),
        ('Staf Kas & Bank', 'cash_disbursement.read'),
        ('Staf Kas & Bank', 'cash_disbursement.submit'),
        ('Staf Kas & Bank', 'cash_transfer.create'),
        ('Staf Kas & Bank', 'cash_transfer.read'),
        ('Staf Kas & Bank', 'cash_transfer.submit'),
        ('Staf Kas & Bank', 'bank_reconciliation.create'),
        ('Staf Kas & Bank', 'bank_reconciliation.read'),
        ('Staf Kas & Bank', 'withholding_certificate.read'),
        ('Staf Kas & Bank', 'withholding_certificate.update'),
        ('Staf Kas & Bank', 'cash_account.read'),
        ('Staf Kas & Bank', 'sales_invoice.read'),
        ('Staf Kas & Bank', 'customer.read'),

        ('Akuntan', 'company_settings.read'),
        ('Akuntan', 'account.create'),
        ('Akuntan', 'account.read'),
        ('Akuntan', 'account.update'),
        ('Akuntan', 'cost_center.create'),
        ('Akuntan', 'cost_center.read'),
        ('Akuntan', 'cost_center.update'),
        ('Akuntan', 'fiscal_period.create'),
        ('Akuntan', 'fiscal_period.read'),
        ('Akuntan', 'fiscal_period.update'),
        ('Akuntan', 'manual_journal.create'),
        ('Akuntan', 'manual_journal.read'),
        ('Akuntan', 'manual_journal.submit'),
        ('Akuntan', 'manual_journal.post'),
        ('Akuntan', 'manual_journal.void'),
        ('Akuntan', 'journal_entry.read'),
        ('Akuntan', 'account_mapping.read'),
        ('Akuntan', 'account_mapping.update'),
        ('Akuntan', 'financial_report.read'),
        ('Akuntan', 'tax_code.create'),
        ('Akuntan', 'tax_code.read'),
        ('Akuntan', 'tax_code.update'),
        ('Akuntan', 'cash_account.create'),
        ('Akuntan', 'cash_account.read'),
        ('Akuntan', 'cash_account.update'),
        ('Akuntan', 'bank_reconciliation.read'),
        ('Akuntan', 'bank_reconciliation.post'),
        ('Akuntan', 'bank_reconciliation.void'),
        ('Akuntan', 'customer.read'),
        ('Akuntan', 'payment_term.create'),
        ('Akuntan', 'payment_term.read'),
        ('Akuntan', 'payment_term.update'),
        ('Akuntan', 'item.read'),
        ('Akuntan', 'sales_invoice.read'),
        ('Akuntan', 'sales_invoice.post'),
        ('Akuntan', 'sales_invoice.void'),
        ('Akuntan', 'opening_receivable.create'),
        ('Akuntan', 'opening_receivable.read'),
        ('Akuntan', 'opening_receivable.submit'),
        ('Akuntan', 'opening_receivable.post'),
        ('Akuntan', 'opening_receivable.void'),
        ('Akuntan', 'customer_payment.read'),
        ('Akuntan', 'customer_payment.post'),
        ('Akuntan', 'customer_payment.void'),
        ('Akuntan', 'customer_refund.read'),
        ('Akuntan', 'customer_refund.post'),
        ('Akuntan', 'customer_refund.void'),
        ('Akuntan', 'credit_note.read'),
        ('Akuntan', 'credit_note.post'),
        ('Akuntan', 'credit_note.void'),
        ('Akuntan', 'withholding_certificate.read'),
        ('Akuntan', 'cash_disbursement.read'),
        ('Akuntan', 'cash_disbursement.post'),
        ('Akuntan', 'cash_disbursement.void'),
        ('Akuntan', 'cash_receipt.read'),
        ('Akuntan', 'cash_receipt.post'),
        ('Akuntan', 'cash_receipt.void'),
        ('Akuntan', 'cash_transfer.read'),
        ('Akuntan', 'cash_transfer.post'),
        ('Akuntan', 'cash_transfer.void'),
        ('Akuntan', 'faktur_pajak.update'),

        ('Pimpinan', 'company_settings.read'),
        ('Pimpinan', 'account.read'),
        ('Pimpinan', 'cost_center.read'),
        ('Pimpinan', 'fiscal_period.read'),
        ('Pimpinan', 'manual_journal.read'),
        ('Pimpinan', 'journal_entry.read'),
        ('Pimpinan', 'account_mapping.read'),
        ('Pimpinan', 'financial_report.read'),
        ('Pimpinan', 'tax_code.read'),
        ('Pimpinan', 'cash_account.read'),
        ('Pimpinan', 'bank_reconciliation.read'),
        ('Pimpinan', 'customer.read'),
        ('Pimpinan', 'payment_term.read'),
        ('Pimpinan', 'item.read'),
        ('Pimpinan', 'sales_invoice.read'),
        ('Pimpinan', 'opening_receivable.read'),
        ('Pimpinan', 'customer_payment.read'),
        ('Pimpinan', 'customer_refund.read'),
        ('Pimpinan', 'credit_note.read'),
        ('Pimpinan', 'withholding_certificate.read'),
        ('Pimpinan', 'cash_disbursement.read'),
        ('Pimpinan', 'cash_receipt.read'),
        ('Pimpinan', 'cash_transfer.read')
), created AS (
    INSERT INTO core_roles (name)
    SELECT DISTINCT name FROM seed
    ON CONFLICT (lower(name)) DO NOTHING
    RETURNING id, name
)
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT c.id, s.permission_code
FROM created c
JOIN seed s ON s.name = c.name;

-- +goose Down
DELETE FROM core_role_permissions WHERE permission_code LIKE 'role.%' OR permission_code LIKE 'user.%';
DELETE FROM core_permissions WHERE code LIKE 'role.%' OR code LIKE 'user.%';
DROP INDEX core_roles_name_key;
ALTER TABLE core_roles
    DROP COLUMN version,
    DROP COLUMN updated_at,
    DROP COLUMN updated_by_user_id,
    ADD CONSTRAINT core_roles_name_key UNIQUE (name);
