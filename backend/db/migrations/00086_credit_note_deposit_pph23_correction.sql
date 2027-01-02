-- +goose Up
-- The part of a Credit Note's Koreksi PPh 23 taken off the Bukti Potong of the Uang Muka Pelanggan its invoice
-- deducted. pph23_correction stays the whole of it, which the journal posts; what the invoice's own payments
-- withheld and stays corrected is the difference.
ALTER TABLE sls_credit_notes
    ADD COLUMN pph23_deposit_correction NUMERIC(20, 4) NOT NULL DEFAULT 0,
    ADD CONSTRAINT sls_credit_notes_deposit_correction_check CHECK (
        pph23_deposit_correction >= 0 AND pph23_deposit_correction <= COALESCE(pph23_correction, 0)
    );

-- +goose Down
ALTER TABLE sls_credit_notes
    DROP CONSTRAINT sls_credit_notes_deposit_correction_check,
    DROP COLUMN pph23_deposit_correction;
