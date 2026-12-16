-- +goose Up
-- The finance lifecycle freezes the Customer on a Sales Invoice in its submit check, before the
-- status write that makes it SUBMITTED, inside the same transaction (ADR 0015). A DRAFT may
-- therefore carry the frozen Customer for that moment; a rejected submit rolls it back. Every
-- later status still carries it.
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_billed_name_check,
    DROP CONSTRAINT sls_sales_invoices_billed_address_check,
    ADD CONSTRAINT sls_sales_invoices_billed_name_check CHECK (status = 'DRAFT' OR customer_name IS NOT NULL),
    ADD CONSTRAINT sls_sales_invoices_billed_address_check CHECK (status = 'DRAFT' OR customer_address IS NOT NULL);

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_billed_name_check,
    DROP CONSTRAINT sls_sales_invoices_billed_address_check,
    ADD CONSTRAINT sls_sales_invoices_billed_name_check CHECK ((customer_name IS NULL) = (status = 'DRAFT')),
    ADD CONSTRAINT sls_sales_invoices_billed_address_check CHECK ((customer_address IS NULL) = (status = 'DRAFT'));
