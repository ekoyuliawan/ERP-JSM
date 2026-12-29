-- +goose Up
-- A Faktur Pajak Pengganti (status code, digits 3 and 4, other than 00) carries the date it was made
-- but is reported in the Masa Pajak of the one it replaces (PER-11/PJ/2025 Pasal 48 ayat (5) and (6)),
-- so a document also keeps the date of its first Faktur Pajak. Those already recorded are taken to be
-- the first.

ALTER TABLE sls_sales_invoices ADD COLUMN tax_invoice_first_date DATE;
UPDATE sls_sales_invoices SET tax_invoice_first_date = tax_invoice_date;
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_tax_invoice_first_date CHECK (
        (tax_invoice_number IS NULL) = (tax_invoice_first_date IS NULL)
        AND tax_invoice_first_date <= tax_invoice_date
        AND (substr(tax_invoice_number, 3, 2) <> '00' OR tax_invoice_first_date = tax_invoice_date)
    );

ALTER TABLE prc_ap_bills ADD COLUMN tax_invoice_first_date DATE;
UPDATE prc_ap_bills SET tax_invoice_first_date = tax_invoice_date;
ALTER TABLE prc_ap_bills
    ADD CONSTRAINT prc_ap_bills_tax_invoice_first_date CHECK (
        (tax_invoice_number IS NULL) = (tax_invoice_first_date IS NULL)
        AND tax_invoice_first_date <= tax_invoice_date
        AND (substr(tax_invoice_number, 3, 2) <> '00' OR tax_invoice_first_date = tax_invoice_date)
    );

-- +goose Down
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_tax_invoice_first_date,
    DROP COLUMN tax_invoice_first_date;
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_tax_invoice_first_date,
    DROP COLUMN tax_invoice_first_date;
