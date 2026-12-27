-- +goose Up
-- PURCHASE_DEPOSIT (Uang Muka Pembelian) is the Account a Uang Muka Vendor debits with what it pays
-- ahead of the goods or service (GLOSSARY: Account Mapping, spec #436). Not a control account (ADR 0021).
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE', 'PURCHASE_DISCOUNT', 'PURCHASE_DEPOSIT'));

-- +goose Down
DELETE FROM fin_account_mappings WHERE code = 'PURCHASE_DEPOSIT';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE', 'PURCHASE_DISCOUNT'));
