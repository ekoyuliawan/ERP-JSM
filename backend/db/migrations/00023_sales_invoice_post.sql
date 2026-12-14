-- +goose Up
-- Posting a Sales Invoice: SUBMITTED → POSTED gives it a gapless official number by its invoice
-- date and posts its Journal Entry in the same transaction (spec #54).

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('SALES_INVOICE', 'INV/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

-- A POSTED (or later VOIDED) invoice carries its Journal Entry and who posted it; earlier
-- statuses carry neither.
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_journal_entry_check CHECK ((journal_entry_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    ADD CONSTRAINT sls_sales_invoices_posted_at_check CHECK ((posted_at IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    ADD CONSTRAINT sls_sales_invoices_posted_by_check CHECK ((posted_by_user_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED')));

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_journal_entry_check,
    DROP CONSTRAINT sls_sales_invoices_posted_at_check,
    DROP CONSTRAINT sls_sales_invoices_posted_by_check;

DELETE FROM core_document_sequences WHERE document_type = 'SALES_INVOICE';
