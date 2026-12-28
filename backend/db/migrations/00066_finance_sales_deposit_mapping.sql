-- +goose Up
-- SALES_DEPOSIT (Uang Muka Penjualan) is the Account a Uang Muka Pelanggan credits with what is billed
-- ahead of the service (GLOSSARY: Account Mapping, spec #488). Not a control account: AR_TRADE alone
-- says what Customers owe (ADR 0013).
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE', 'PURCHASE_DISCOUNT', 'PURCHASE_DEPOSIT', 'SALES_DEPOSIT'));

-- A Customer may withhold PPh 23 when paying a Uang Muka Pelanggan too.
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_invoice_kind_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_invoice_kind_check
    CHECK (invoice_kind IN ('SALES_INVOICE', 'OPENING_RECEIVABLE', 'CUSTOMER_DEPOSIT'));

-- +goose Down
-- Fails while a Bukti Potong of a Uang Muka Pelanggan exists, rather than throwing it away.
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_invoice_kind_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_invoice_kind_check
    CHECK (invoice_kind IN ('SALES_INVOICE', 'OPENING_RECEIVABLE'));

DELETE FROM fin_account_mappings WHERE code = 'SALES_DEPOSIT';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE', 'PURCHASE_DISCOUNT', 'PURCHASE_DEPOSIT'));
