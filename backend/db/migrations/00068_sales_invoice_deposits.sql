-- +goose Up
-- The Uang Muka Pelanggan a Faktur Penjualan deducts (GLOSSARY: Customer Deposit Deduction, spec #488):
-- the value taken before PPN, with its share of the deposit's DPP Nilai Lain, PPN and Estimated PPh 23.
-- What is left of a deposit is its Nominal less the rows of the POSTED invoices, worked out and never
-- stored.
CREATE TABLE sls_sales_invoice_deposits (
    sales_invoice_id    UUID NOT NULL REFERENCES sls_sales_invoices (id) ON DELETE CASCADE,
    line_no             INTEGER NOT NULL CHECK (line_no >= 1),
    -- Always a POSTED (or since VOIDED) deposit, so the row it names is never deleted.
    customer_deposit_id UUID NOT NULL REFERENCES sls_sales_invoices (id),
    amount              NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    dpp_amount          NUMERIC(20, 4) NOT NULL CHECK (dpp_amount >= 0),
    ppn_amount          NUMERIC(20, 4) NOT NULL CHECK (ppn_amount >= 0),
    pph23_amount        NUMERIC(20, 4) NOT NULL CHECK (pph23_amount >= 0),
    PRIMARY KEY (sales_invoice_id, line_no),
    UNIQUE (sales_invoice_id, customer_deposit_id)
);
CREATE INDEX sls_sales_invoice_deposits_customer_deposit_id_idx ON sls_sales_invoice_deposits (customer_deposit_id);

ALTER TABLE sls_sales_invoices
    ADD COLUMN total_deposit       NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit >= 0),
    ADD COLUMN total_deposit_ppn   NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit_ppn >= 0),
    ADD COLUMN total_deposit_pph23 NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deposit_pph23 >= 0),
    ADD CONSTRAINT sls_sales_invoices_deposit_deducts_none CHECK (kind <> 'CUSTOMER_DEPOSIT' OR total_deposit = 0);
-- What the Customer owes on the document (Tagihan bersih), as payments, Umur Piutang and open invoices
-- read it.
ALTER TABLE sls_sales_invoices
    ADD COLUMN net_total NUMERIC(20, 4) NOT NULL GENERATED ALWAYS AS
        (total - total_deposit - total_deposit_ppn) STORED;

-- +goose Down
-- Fails while an invoice deducts a deposit, rather than changing what it owes.
ALTER TABLE sls_sales_invoices
    DROP COLUMN net_total,
    ADD CONSTRAINT sls_sales_invoices_no_deposits CHECK (total_deposit = 0);
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_no_deposits,
    DROP CONSTRAINT sls_sales_invoices_deposit_deducts_none,
    DROP COLUMN total_deposit,
    DROP COLUMN total_deposit_ppn,
    DROP COLUMN total_deposit_pph23;
DROP TABLE sls_sales_invoice_deposits;
