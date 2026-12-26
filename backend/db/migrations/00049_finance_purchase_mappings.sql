-- +goose Up
-- AP_TRADE (Utang Usaha, a control account: ADR 0021), PPN_IN (PPN Masukan) and PPH23_PAYABLE
-- (Utang PPh 23) are the Accounts the purchasing documents post to (GLOSSARY: Account Mapping,
-- spec #436).
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT', 'AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE'));

-- +goose Down
DELETE FROM fin_account_mappings WHERE code IN ('AP_TRADE', 'PPN_IN', 'PPH23_PAYABLE');
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID', 'SALES_DISCOUNT'));
