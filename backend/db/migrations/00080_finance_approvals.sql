-- +goose Up
-- Approval of a Source Document before Posting (ADR 0026, spec #675). Approval is who and when on a
-- SUBMITTED document, not a Document Status. The Faktur Penjualan is the first kind that takes one.

INSERT INTO core_permissions (code) VALUES
    ('approval_settings.read'),
    ('approval_settings.update'),
    ('sales_invoice.approve');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('approval_settings.read'), ('approval_settings.update'), ('sales_invoice.approve')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Approval Settings (GLOSSARY), owned by finance: one row, the kinds that need an Approval. It starts
-- empty, so an Instance that upgrades works as it did.
CREATE TABLE fin_approval_settings (
    singleton          BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    document_types     TEXT[] NOT NULL DEFAULT '{}',
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at         TIMESTAMPTZ,
    updated_by_user_id UUID REFERENCES core_users (id),
    CHECK ((updated_at IS NULL) = (updated_by_user_id IS NULL))
);
INSERT INTO fin_approval_settings DEFAULT VALUES;

-- A Uang Muka Pelanggan shares the table (ADR 0023) and takes no Approval yet.
ALTER TABLE sls_sales_invoices
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_sales_invoices_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT sls_sales_invoices_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
DROP TABLE fin_approval_settings;
DELETE FROM core_role_permissions
WHERE permission_code IN ('approval_settings.read', 'approval_settings.update', 'sales_invoice.approve');
DELETE FROM core_permissions
WHERE code IN ('approval_settings.read', 'approval_settings.update', 'sales_invoice.approve');
