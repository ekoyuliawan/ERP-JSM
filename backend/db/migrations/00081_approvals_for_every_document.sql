-- +goose Up
-- Approval reaches every other Source Document (#677, ADR 0026), and the starting Role Pimpinan gets
-- the Permission to approve all of them. A document already there stays valid and holds no Approval;
-- nothing needs one until an Administrator says so.
ALTER TABLE sls_customer_payments
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_customer_payments_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT sls_customer_payments_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE sls_credit_notes
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_credit_notes_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT sls_credit_notes_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE sls_customer_refunds
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_customer_refunds_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT sls_customer_refunds_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE sls_opening_receivables
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT sls_opening_receivables_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT sls_opening_receivables_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE prc_ap_bills
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT prc_ap_bills_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT prc_ap_bills_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE prc_vendor_payments
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT prc_vendor_payments_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT prc_vendor_payments_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE prc_opening_payables
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT prc_opening_payables_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT prc_opening_payables_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE fin_cash_movements
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT fin_cash_movements_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT fin_cash_movements_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE fin_cash_transfers
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT fin_cash_transfers_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT fin_cash_transfers_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);
ALTER TABLE fin_manual_journals
    ADD COLUMN approved_at TIMESTAMPTZ,
    ADD COLUMN approved_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT fin_manual_journals_approval_check CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT fin_manual_journals_approval_of_draft_check CHECK (status <> 'DRAFT' OR approved_at IS NULL);

INSERT INTO core_permissions (code) VALUES
    ('customer_deposit.approve'), ('customer_payment.approve'), ('credit_note.approve'),
    ('customer_refund.approve'), ('opening_receivable.approve'), ('ap_bill.approve'),
    ('vendor_deposit.approve'), ('vendor_payment.approve'), ('opening_payable.approve'),
    ('cash_disbursement.approve'), ('cash_receipt.approve'), ('cash_transfer.approve'),
    ('manual_journal.approve');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('customer_deposit.approve'), ('customer_payment.approve'), ('credit_note.approve'),
    ('customer_refund.approve'), ('opening_receivable.approve'), ('ap_bill.approve'),
    ('vendor_deposit.approve'), ('vendor_payment.approve'), ('opening_payable.approve'),
    ('cash_disbursement.approve'), ('cash_receipt.approve'), ('cash_transfer.approve'),
    ('manual_journal.approve')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- Pimpinan is completed as in 00078: only while nobody changed it, so it still has its name, no User
-- saved it, and it holds exactly what 00078 left it with. Each Permission is written out, as there.
WITH seeded (permission_code) AS (
    VALUES
    ('company_settings.read'), ('account.read'), ('cost_center.read'),
    ('fiscal_period.read'), ('manual_journal.read'), ('journal_entry.read'),
    ('account_mapping.read'), ('financial_report.read'), ('tax_code.read'),
    ('cash_account.read'), ('bank_reconciliation.read'), ('customer.read'),
    ('payment_term.read'), ('item.read'), ('sales_invoice.read'),
    ('opening_receivable.read'), ('customer_payment.read'), ('customer_refund.read'),
    ('credit_note.read'), ('withholding_certificate.read'), ('cash_disbursement.read'),
    ('cash_receipt.read'), ('cash_transfer.read'), ('customer_deposit.read'),
    ('invoice_handover.read'), ('ap_bill.read'), ('vendor_deposit.read'),
    ('vendor_payment.read'), ('opening_payable.read'), ('vendor.read')
), approving (permission_code) AS (
    VALUES
    ('sales_invoice.approve'), ('customer_deposit.approve'), ('customer_payment.approve'),
    ('credit_note.approve'), ('customer_refund.approve'), ('opening_receivable.approve'),
    ('ap_bill.approve'), ('vendor_deposit.approve'), ('vendor_payment.approve'),
    ('opening_payable.approve'), ('cash_disbursement.approve'), ('cash_receipt.approve'),
    ('cash_transfer.approve'), ('manual_journal.approve')
), untouched AS (
    SELECT r.id
    FROM core_roles r
    WHERE r.name = 'Pimpinan'
      AND NOT r.is_system
      AND r.updated_by_user_id IS NULL
      AND (SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
           FROM core_role_permissions rp WHERE rp.role_id = r.id)
        = (SELECT array_agg(s.permission_code ORDER BY s.permission_code) FROM seeded s)
), completed AS (
    INSERT INTO core_role_permissions (role_id, permission_code)
    SELECT u.id, a.permission_code
    FROM untouched u
    CROSS JOIN approving a
    RETURNING role_id
)
-- A new version, so that a Role form opened before the upgrade is refused.
UPDATE core_roles
SET version = version + 1, updated_at = now()
WHERE id IN (SELECT role_id FROM completed);

-- +goose Down
-- Only a Pimpinan still as Up left it loses the Permission to approve a Faktur Penjualan, which 00080
-- added and therefore stays in the catalog.
WITH seeded (permission_code) AS (
    VALUES
    ('company_settings.read'), ('account.read'), ('cost_center.read'),
    ('fiscal_period.read'), ('manual_journal.read'), ('journal_entry.read'),
    ('account_mapping.read'), ('financial_report.read'), ('tax_code.read'),
    ('cash_account.read'), ('bank_reconciliation.read'), ('customer.read'),
    ('payment_term.read'), ('item.read'), ('sales_invoice.read'),
    ('opening_receivable.read'), ('customer_payment.read'), ('customer_refund.read'),
    ('credit_note.read'), ('withholding_certificate.read'), ('cash_disbursement.read'),
    ('cash_receipt.read'), ('cash_transfer.read'), ('customer_deposit.read'),
    ('invoice_handover.read'), ('ap_bill.read'), ('vendor_deposit.read'),
    ('vendor_payment.read'), ('opening_payable.read'), ('vendor.read')
), approving (permission_code) AS (
    VALUES
    ('sales_invoice.approve'), ('customer_deposit.approve'), ('customer_payment.approve'),
    ('credit_note.approve'), ('customer_refund.approve'), ('opening_receivable.approve'),
    ('ap_bill.approve'), ('vendor_deposit.approve'), ('vendor_payment.approve'),
    ('opening_payable.approve'), ('cash_disbursement.approve'), ('cash_receipt.approve'),
    ('cash_transfer.approve'), ('manual_journal.approve')
), complete (permission_code) AS (
    SELECT permission_code FROM seeded
    UNION ALL
    SELECT permission_code FROM approving
), untouched AS (
    SELECT r.id
    FROM core_roles r
    WHERE r.name = 'Pimpinan'
      AND NOT r.is_system
      AND r.updated_by_user_id IS NULL
      AND (SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
           FROM core_role_permissions rp WHERE rp.role_id = r.id)
        = (SELECT array_agg(c.permission_code ORDER BY c.permission_code) FROM complete c)
), reduced AS (
    DELETE FROM core_role_permissions rp
    USING untouched u
    WHERE rp.role_id = u.id AND rp.permission_code = 'sales_invoice.approve'
    RETURNING rp.role_id
)
UPDATE core_roles
SET version = version + 1, updated_at = now()
WHERE id IN (SELECT role_id FROM reduced);

DELETE FROM core_role_permissions
WHERE permission_code IN ('customer_deposit.approve', 'customer_payment.approve', 'credit_note.approve', 'customer_refund.approve', 'opening_receivable.approve', 'ap_bill.approve', 'vendor_deposit.approve', 'vendor_payment.approve', 'opening_payable.approve', 'cash_disbursement.approve', 'cash_receipt.approve', 'cash_transfer.approve', 'manual_journal.approve');
DELETE FROM core_permissions
WHERE code IN ('customer_deposit.approve', 'customer_payment.approve', 'credit_note.approve', 'customer_refund.approve', 'opening_receivable.approve', 'ap_bill.approve', 'vendor_deposit.approve', 'vendor_payment.approve', 'opening_payable.approve', 'cash_disbursement.approve', 'cash_receipt.approve', 'cash_transfer.approve', 'manual_journal.approve');

-- The older application cannot take an Approval of these kinds, so none may stay required.
UPDATE fin_approval_settings
SET document_types = array(SELECT t FROM unnest(document_types) AS t WHERE t = 'SALES_INVOICE'),
    version = version + 1
WHERE NOT document_types <@ ARRAY['SALES_INVOICE'];

ALTER TABLE fin_manual_journals
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE fin_cash_transfers
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE fin_cash_movements
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE prc_opening_payables
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE prc_vendor_payments
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE prc_ap_bills
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE sls_opening_receivables
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE sls_customer_refunds
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE sls_credit_notes
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
ALTER TABLE sls_customer_payments
    DROP COLUMN approved_at,
    DROP COLUMN approved_by_user_id;
