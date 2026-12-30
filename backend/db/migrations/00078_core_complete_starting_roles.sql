-- +goose Up
-- The starting Roles of 00046 get the Permissions of the documents that came after them: Pembelian,
-- Uang Muka Pelanggan and Tanda Terima Faktur (issue #590). Who makes and submits a document does
-- not post it, except Akuntan for Jurnal Umum, Saldo Awal Piutang and Saldo Awal Utang. Only a
-- starting Role nobody changed is completed: it still has its name, no User saved it, and it holds
-- exactly what 00046 gave it. Each Permission is written out, as there.
WITH given (name, permission_code) AS (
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
), added (name, permission_code) AS (
    VALUES
        ('Staf Penjualan', 'customer_deposit.create'),
        ('Staf Penjualan', 'customer_deposit.read'),
        ('Staf Penjualan', 'customer_deposit.submit'),
        ('Staf Penjualan', 'invoice_handover.create'),
        ('Staf Penjualan', 'invoice_handover.read'),
        ('Staf Penjualan', 'invoice_handover.update'),

        ('Staf Kas & Bank', 'vendor_payment.create'),
        ('Staf Kas & Bank', 'vendor_payment.read'),
        ('Staf Kas & Bank', 'vendor_payment.submit'),
        ('Staf Kas & Bank', 'customer_deposit.read'),
        ('Staf Kas & Bank', 'ap_bill.read'),
        ('Staf Kas & Bank', 'vendor_deposit.read'),
        ('Staf Kas & Bank', 'vendor.read'),

        ('Akuntan', 'customer_deposit.read'),
        ('Akuntan', 'customer_deposit.post'),
        ('Akuntan', 'customer_deposit.void'),
        ('Akuntan', 'ap_bill.read'),
        ('Akuntan', 'ap_bill.post'),
        ('Akuntan', 'ap_bill.void'),
        ('Akuntan', 'vendor_deposit.read'),
        ('Akuntan', 'vendor_deposit.post'),
        ('Akuntan', 'vendor_deposit.void'),
        ('Akuntan', 'vendor_payment.read'),
        ('Akuntan', 'vendor_payment.post'),
        ('Akuntan', 'vendor_payment.void'),
        ('Akuntan', 'opening_payable.create'),
        ('Akuntan', 'opening_payable.read'),
        ('Akuntan', 'opening_payable.submit'),
        ('Akuntan', 'opening_payable.post'),
        ('Akuntan', 'opening_payable.void'),
        ('Akuntan', 'invoice_handover.read'),
        ('Akuntan', 'invoice_handover.void'),
        ('Akuntan', 'vendor.read'),
        ('Akuntan', 'vendor_tax_invoice.update'),
        ('Akuntan', 'vendor_withholding_certificate.update'),

        ('Pimpinan', 'customer_deposit.read'),
        ('Pimpinan', 'invoice_handover.read'),
        ('Pimpinan', 'ap_bill.read'),
        ('Pimpinan', 'vendor_deposit.read'),
        ('Pimpinan', 'vendor_payment.read'),
        ('Pimpinan', 'opening_payable.read'),
        ('Pimpinan', 'vendor.read')
), untouched AS (
    SELECT r.id, r.name
    FROM core_roles r
    WHERE NOT r.is_system
      AND r.updated_by_user_id IS NULL
      AND (SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
           FROM core_role_permissions rp WHERE rp.role_id = r.id)
        = (SELECT array_agg(g.permission_code ORDER BY g.permission_code)
           FROM given g WHERE g.name = r.name)
), completed AS (
    INSERT INTO core_role_permissions (role_id, permission_code)
    SELECT u.id, a.permission_code
    FROM untouched u
    JOIN added a ON a.name = u.name
    RETURNING role_id
)
-- A new version, so that a Role form opened before the upgrade is refused.
UPDATE core_roles
SET version = version + 1, updated_at = now()
WHERE id IN (SELECT role_id FROM completed);

-- The fifth starting Role. A name already taken is left as it is, Permissions included.
WITH created AS (
    INSERT INTO core_roles (name)
    VALUES ('Staf Pembelian')
    ON CONFLICT (lower(name)) DO NOTHING
    RETURNING id
)
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT c.id, p.permission_code
FROM created c
CROSS JOIN (VALUES
    ('vendor.create'),
    ('vendor.read'),
    ('vendor.update'),
    ('ap_bill.create'),
    ('ap_bill.read'),
    ('ap_bill.submit'),
    ('vendor_deposit.create'),
    ('vendor_deposit.read'),
    ('vendor_deposit.submit'),
    ('vendor_payment.read'),
    ('payment_term.read')
) AS p (permission_code);

-- +goose Down
-- Only a Role that is still as Up left it goes back. Staf Pembelian goes when also no User holds it.
WITH seeded (name, permission_code) AS (
    VALUES
        ('Staf Pembelian', 'vendor.create'),
        ('Staf Pembelian', 'vendor.read'),
        ('Staf Pembelian', 'vendor.update'),
        ('Staf Pembelian', 'ap_bill.create'),
        ('Staf Pembelian', 'ap_bill.read'),
        ('Staf Pembelian', 'ap_bill.submit'),
        ('Staf Pembelian', 'vendor_deposit.create'),
        ('Staf Pembelian', 'vendor_deposit.read'),
        ('Staf Pembelian', 'vendor_deposit.submit'),
        ('Staf Pembelian', 'vendor_payment.read'),
        ('Staf Pembelian', 'payment_term.read')
), unused AS (
    SELECT r.id
    FROM core_roles r
    WHERE r.name = 'Staf Pembelian'
      AND r.updated_by_user_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM core_user_roles ur WHERE ur.role_id = r.id)
      AND (SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
           FROM core_role_permissions rp WHERE rp.role_id = r.id)
        = (SELECT array_agg(s.permission_code ORDER BY s.permission_code) FROM seeded s)
), emptied AS (
    DELETE FROM core_role_permissions WHERE role_id IN (SELECT id FROM unused)
)
DELETE FROM core_roles WHERE id IN (SELECT id FROM unused);

WITH given (name, permission_code) AS (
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
), added (name, permission_code) AS (
    VALUES
        ('Staf Penjualan', 'customer_deposit.create'),
        ('Staf Penjualan', 'customer_deposit.read'),
        ('Staf Penjualan', 'customer_deposit.submit'),
        ('Staf Penjualan', 'invoice_handover.create'),
        ('Staf Penjualan', 'invoice_handover.read'),
        ('Staf Penjualan', 'invoice_handover.update'),

        ('Staf Kas & Bank', 'vendor_payment.create'),
        ('Staf Kas & Bank', 'vendor_payment.read'),
        ('Staf Kas & Bank', 'vendor_payment.submit'),
        ('Staf Kas & Bank', 'customer_deposit.read'),
        ('Staf Kas & Bank', 'ap_bill.read'),
        ('Staf Kas & Bank', 'vendor_deposit.read'),
        ('Staf Kas & Bank', 'vendor.read'),

        ('Akuntan', 'customer_deposit.read'),
        ('Akuntan', 'customer_deposit.post'),
        ('Akuntan', 'customer_deposit.void'),
        ('Akuntan', 'ap_bill.read'),
        ('Akuntan', 'ap_bill.post'),
        ('Akuntan', 'ap_bill.void'),
        ('Akuntan', 'vendor_deposit.read'),
        ('Akuntan', 'vendor_deposit.post'),
        ('Akuntan', 'vendor_deposit.void'),
        ('Akuntan', 'vendor_payment.read'),
        ('Akuntan', 'vendor_payment.post'),
        ('Akuntan', 'vendor_payment.void'),
        ('Akuntan', 'opening_payable.create'),
        ('Akuntan', 'opening_payable.read'),
        ('Akuntan', 'opening_payable.submit'),
        ('Akuntan', 'opening_payable.post'),
        ('Akuntan', 'opening_payable.void'),
        ('Akuntan', 'invoice_handover.read'),
        ('Akuntan', 'invoice_handover.void'),
        ('Akuntan', 'vendor.read'),
        ('Akuntan', 'vendor_tax_invoice.update'),
        ('Akuntan', 'vendor_withholding_certificate.update'),

        ('Pimpinan', 'customer_deposit.read'),
        ('Pimpinan', 'invoice_handover.read'),
        ('Pimpinan', 'ap_bill.read'),
        ('Pimpinan', 'vendor_deposit.read'),
        ('Pimpinan', 'vendor_payment.read'),
        ('Pimpinan', 'opening_payable.read'),
        ('Pimpinan', 'vendor.read')
), complete (name, permission_code) AS (
    SELECT name, permission_code FROM given
    UNION ALL
    SELECT name, permission_code FROM added
), untouched AS (
    SELECT r.id, r.name
    FROM core_roles r
    WHERE NOT r.is_system
      AND r.updated_by_user_id IS NULL
      AND (SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
           FROM core_role_permissions rp WHERE rp.role_id = r.id)
        = (SELECT array_agg(c.permission_code ORDER BY c.permission_code)
           FROM complete c WHERE c.name = r.name)
), reduced AS (
    DELETE FROM core_role_permissions rp
    USING untouched u, added a
    WHERE rp.role_id = u.id AND a.name = u.name AND rp.permission_code = a.permission_code
    RETURNING rp.role_id
)
UPDATE core_roles
SET version = version + 1, updated_at = now()
WHERE id IN (SELECT role_id FROM reduced);
