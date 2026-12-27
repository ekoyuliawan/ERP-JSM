-- +goose Up
-- PURCHASE_DISCOUNT (Potongan Pembelian) is the Account a Pembayaran Vendor credits with the Potongan
-- it takes off what it pays (GLOSSARY: Account Mapping, spec #436).
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE', 'PURCHASE_DISCOUNT'));

-- +goose Down
DELETE FROM fin_account_mappings WHERE code = 'PURCHASE_DISCOUNT';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE'));
