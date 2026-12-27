-- +goose Up
-- The Uang Muka Vendor a Tagihan Vendor deducts (GLOSSARY: Vendor Deposit, spec #436): the value
-- taken before PPN, with its share of the deposit's PPN and PPh 23. What is left of a deposit is its
-- Nominal less the rows of the POSTED bills, worked out and never stored.
CREATE TABLE prc_ap_bill_deposits (
    ap_bill_id        UUID NOT NULL REFERENCES prc_ap_bills (id) ON DELETE CASCADE,
    line_no           INTEGER NOT NULL CHECK (line_no >= 1),
    -- Always a POSTED (or since VOIDED) deposit, so the row it names is never deleted.
    vendor_deposit_id UUID NOT NULL REFERENCES prc_ap_bills (id),
    amount            NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    ppn_amount        NUMERIC(20, 4) NOT NULL CHECK (ppn_amount >= 0),
    pph23_amount      NUMERIC(20, 4) NOT NULL CHECK (pph23_amount >= 0),
    PRIMARY KEY (ap_bill_id, line_no),
    UNIQUE (ap_bill_id, vendor_deposit_id)
);
CREATE INDEX prc_ap_bill_deposits_vendor_deposit_id_idx ON prc_ap_bill_deposits (vendor_deposit_id);

ALTER TABLE prc_ap_bills
    ADD COLUMN total_deposit       NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit >= 0),
    ADD COLUMN total_deposit_ppn   NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit_ppn >= 0),
    ADD COLUMN total_deposit_pph23 NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit_pph23 >= 0),
    ADD CONSTRAINT prc_ap_bills_deposit_deducts_none CHECK (kind <> 'VENDOR_DEPOSIT' OR total_deposit = 0),
    -- The Account a Uang Muka Vendor debited when it was posted, which a deduction of it credits even
    -- after PURCHASE_DEPOSIT is remapped. NULL on the other kind, and on one posted before this column,
    -- whose deduction takes the Account mapped now.
    ADD COLUMN deposit_account_id  UUID REFERENCES fin_accounts (id);
-- Utang ke Vendor as payments, open bills and Bukti Potong read it.
ALTER TABLE prc_ap_bills
    ADD COLUMN net_payable NUMERIC(20, 4) NOT NULL GENERATED ALWAYS AS
        (total - total_pph23 - total_deductions - total_deposit - total_deposit_ppn + total_deposit_pph23) STORED;

-- +goose Down
-- Fails while a bill deducts a deposit, rather than changing what it owes.
ALTER TABLE prc_ap_bills
    DROP COLUMN net_payable,
    ADD CONSTRAINT prc_ap_bills_no_deposits CHECK (total_deposit = 0);
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_no_deposits,
    DROP CONSTRAINT prc_ap_bills_deposit_deducts_none,
    DROP COLUMN deposit_account_id,
    DROP COLUMN total_deposit,
    DROP COLUMN total_deposit_ppn,
    DROP COLUMN total_deposit_pph23;
DROP TABLE prc_ap_bill_deposits;
