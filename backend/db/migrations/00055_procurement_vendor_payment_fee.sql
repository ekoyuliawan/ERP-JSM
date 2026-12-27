-- +goose Up
-- The Biaya transfer of a Pembayaran Vendor that the company bears (GLOSSARY: Vendor Payment): an
-- expense Account, its amount and Cost Center, all or none. The Account and Cost Center are reached
-- through finance and core: no foreign keys across modules.
ALTER TABLE prc_vendor_payments
    ADD COLUMN fee_account_id     UUID,
    ADD COLUMN fee_amount         NUMERIC(20, 4) CHECK (fee_amount > 0),
    ADD COLUMN fee_cost_center_id UUID,
    ADD CONSTRAINT prc_vendor_payments_fee_check
        CHECK ((fee_account_id IS NULL) = (fee_amount IS NULL)
               AND (fee_cost_center_id IS NULL OR fee_account_id IS NOT NULL));

-- +goose Down
ALTER TABLE prc_vendor_payments
    DROP CONSTRAINT prc_vendor_payments_fee_check,
    DROP COLUMN fee_account_id,
    DROP COLUMN fee_amount,
    DROP COLUMN fee_cost_center_id;
