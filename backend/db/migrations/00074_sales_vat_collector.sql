-- +goose Up
-- A VAT Collector (GLOSSARY) pays the PPN of its invoices to the state itself, so that PPN is never a
-- receivable (spec #547, ADR 0025). A Faktur Penjualan says whether its Customer collects it, and keeps
-- whom it was collecting for as submitted, beside the other frozen Customer data.
ALTER TABLE sls_customers
    ADD COLUMN vat_collector TEXT NOT NULL DEFAULT 'NONE' CHECK (vat_collector IN ('NONE', 'GOVERNMENT', 'OTHER'));

ALTER TABLE sls_sales_invoices
    ADD COLUMN ppn_collected_by_customer BOOLEAN NOT NULL DEFAULT false,
    -- NULL while a DRAFT, and on what was submitted before there were VAT Collectors.
    ADD COLUMN customer_vat_collector TEXT CHECK (customer_vat_collector IN ('NONE', 'GOVERNMENT', 'OTHER'));

-- Tagihan bersih also leaves out the PPN the Customer collects: what of the invoice's PPN no Uang Muka
-- already carried. No row has the flag yet, so none changes.
ALTER TABLE sls_sales_invoices
    ALTER COLUMN net_total SET EXPRESSION AS
        (total - total_deposit - total_deposit_ppn
         - CASE WHEN ppn_collected_by_customer THEN total_ppn - total_deposit_ppn ELSE 0 END);

-- +goose Down
-- Fails while an invoice's PPN is collected by its Customer, rather than changing what it owes.
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_no_collected_ppn CHECK (NOT ppn_collected_by_customer);
ALTER TABLE sls_sales_invoices
    ALTER COLUMN net_total SET EXPRESSION AS (total - total_deposit - total_deposit_ppn);
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_no_collected_ppn,
    DROP COLUMN ppn_collected_by_customer,
    DROP COLUMN customer_vat_collector;
ALTER TABLE sls_customers DROP COLUMN vat_collector;
