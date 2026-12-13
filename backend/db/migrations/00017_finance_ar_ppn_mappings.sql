-- +goose Up
-- Account Mapping gains AR_TRADE (Piutang Usaha, a control account: ADR 0013) and PPN_OUT
-- (PPN Keluaran), posted by the Sales Invoice.
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT'));

-- +goose Down
DELETE FROM fin_account_mappings WHERE code IN ('AR_TRADE', 'PPN_OUT');
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS'));
