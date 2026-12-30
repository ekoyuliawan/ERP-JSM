-- +goose Up
-- Hal and Periode jasa of a Faktur Penjualan (#594): words on the bill, which no journal, tax or due date
-- reads. A period is kept as the first day of its months, both or neither. A Uang Muka Pelanggan shares
-- the table (ADR 0023) and has none of them.
ALTER TABLE sls_sales_invoices
    ADD COLUMN subject TEXT CHECK (char_length(subject) <= 100),
    ADD COLUMN service_period_from DATE CHECK (EXTRACT(DAY FROM service_period_from) = 1),
    ADD COLUMN service_period_to DATE CHECK (EXTRACT(DAY FROM service_period_to) = 1),
    ADD CONSTRAINT sls_sales_invoices_service_period_check CHECK (
        (service_period_from IS NULL) = (service_period_to IS NULL) AND service_period_to >= service_period_from
    ),
    ADD CONSTRAINT sls_sales_invoices_service_of_invoice_check CHECK (
        kind = 'SALES_INVOICE'
        OR (subject IS NULL AND service_period_from IS NULL AND service_period_to IS NULL)
    );

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP COLUMN subject,
    DROP COLUMN service_period_from,
    DROP COLUMN service_period_to;
