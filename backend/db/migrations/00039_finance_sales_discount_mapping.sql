-- +goose Up
-- SALES_DISCOUNT (Diskon Penjualan) is the Account a Customer Payment debits with the early payment
-- discount it grants (GLOSSARY: Account Mapping, spec #144).
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT'));

-- +goose Down
DELETE FROM fin_account_mappings WHERE code = 'SALES_DISCOUNT';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID'));
