-- +goose Up
-- What each document takes off a customer invoice, one row per document and invoice, so that whoever
-- asks what an invoice still owes reads one list: a document that reduces one is added here as another
-- UNION ALL. invoice_id is a sls_sales_invoices id or a sls_opening_receivable_lines id, in a branch
-- each so the index of either column is used. A voided document stands from document_date to void_date,
-- which only a VOIDED one has. A Credit Note that took nothing off is listed all the same, since it holds
-- the invoice's Void. The casts tell sqlc the column is never null.
CREATE VIEW sls_invoice_reductions AS
SELECT a.sales_invoice_id::uuid AS invoice_id, 'CUSTOMER_PAYMENT'::text AS kind, p.id AS document_id, p.number::text AS number,
       p.document_date, p.posted_at::timestamptz AS posted_at, p.void_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS amount
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND a.sales_invoice_id IS NOT NULL
UNION ALL
SELECT a.opening_receivable_line_id::uuid, 'CUSTOMER_PAYMENT'::text, p.id, p.number::text,
       p.document_date, p.posted_at::timestamptz, p.void_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND a.opening_receivable_line_id IS NOT NULL
UNION ALL
SELECT n.sales_invoice_id, 'CREDIT_NOTE'::text, n.id, n.number::text,
       n.document_date, n.posted_at::timestamptz, n.void_date, COALESCE(n.invoice_reduction, 0)::numeric
FROM sls_credit_notes n
WHERE n.status IN ('POSTED', 'VOIDED');

-- The view reads the VOIDED Credit Notes of an invoice with the POSTED ones, which an index of the POSTED
-- alone cannot find.
DROP INDEX sls_credit_notes_posted_invoice_idx;
CREATE INDEX sls_credit_notes_invoice_idx ON sls_credit_notes (sales_invoice_id) WHERE status IN ('POSTED', 'VOIDED');

-- +goose Down
DROP INDEX sls_credit_notes_invoice_idx;
CREATE INDEX sls_credit_notes_posted_invoice_idx ON sls_credit_notes (sales_invoice_id) WHERE status = 'POSTED';
DROP VIEW sls_invoice_reductions;
