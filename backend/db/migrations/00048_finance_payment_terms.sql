-- +goose Up
-- The Payment Term master moves from sales to finance, so a Vendor can name one without
-- procurement depending on sales (ADR 0021, spec #436). The terms stay as they are. The tables
-- that name a term belong to other modules, which hold its id without a foreign key into finance
-- (ADR 0014); finance asks them whether a term is in use (ADR 0012).
ALTER TABLE sls_customers DROP CONSTRAINT sls_customers_payment_term_id_fkey;
ALTER TABLE sls_sales_invoices DROP CONSTRAINT sls_sales_invoices_term_id_fkey;

ALTER TABLE sls_payment_terms RENAME TO fin_payment_terms;
ALTER INDEX sls_payment_terms_name_key RENAME TO fin_payment_terms_name_key;
-- +goose StatementBegin
DO $$
DECLARE c record;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'fin_payment_terms'::regclass AND conname LIKE 'sls\_%'
    LOOP
        EXECUTE format('ALTER TABLE fin_payment_terms RENAME CONSTRAINT %I TO %I', c.conname, 'fin_' || substr(c.conname, 5));
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
ALTER TABLE fin_payment_terms RENAME TO sls_payment_terms;
ALTER INDEX fin_payment_terms_name_key RENAME TO sls_payment_terms_name_key;
-- +goose StatementBegin
DO $$
DECLARE c record;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'sls_payment_terms'::regclass AND conname LIKE 'fin\_%'
    LOOP
        EXECUTE format('ALTER TABLE sls_payment_terms RENAME CONSTRAINT %I TO %I', c.conname, 'sls_' || substr(c.conname, 5));
    END LOOP;
END $$;
-- +goose StatementEnd

ALTER TABLE sls_customers
    ADD CONSTRAINT sls_customers_payment_term_id_fkey FOREIGN KEY (payment_term_id) REFERENCES sls_payment_terms (id);
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_term_id_fkey FOREIGN KEY (term_id) REFERENCES sls_payment_terms (id);
