-- +goose Up
-- A Draf may be saved before it is complete (ADR 0019): what a line has not been given is NULL, and
-- such a line has no amount, so it is not in the header's totals. Submit and Posting refuse it.
ALTER TABLE sls_sales_invoice_lines
    ALTER COLUMN description DROP NOT NULL,
    ALTER COLUMN quantity DROP NOT NULL,
    ALTER COLUMN unit_price DROP NOT NULL,
    ALTER COLUMN amount DROP NOT NULL,
    ALTER COLUMN dpp_amount DROP NOT NULL,
    ALTER COLUMN ppn_amount DROP NOT NULL,
    -- The three amounts stand together, and only on a line that holds what they are worked out from.
    ADD CONSTRAINT sls_sales_invoice_lines_amounts_check CHECK (
        (amount IS NULL) = (dpp_amount IS NULL) AND (amount IS NULL) = (ppn_amount IS NULL)
        AND (amount IS NULL OR (quantity IS NOT NULL AND unit_price IS NOT NULL AND description IS NOT NULL))
    );

-- A Draf whose lines are not yet complete may carry less PPN than the Uang Muka it deducts; the Customer
-- never collects a negative one.
ALTER TABLE sls_sales_invoices
    ALTER COLUMN net_total SET EXPRESSION AS
        (total - total_deposit - total_deposit_ppn
         - CASE WHEN ppn_collected_by_customer THEN GREATEST(total_ppn - total_deposit_ppn, 0) ELSE 0 END);

-- A list marks a Draf that could not be submitted as it stands. Only a DRAFT is ever incomplete.
CREATE OR REPLACE VIEW sls_invoice_list AS
SELECT i.id, i.kind, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code,
       c.name AS customer_name, i.invoice_date, i.due_date, i.currency_code, i.total, i.total_ppn,
       i.net_total, i.tax_invoice_number, i.created_at,
       COALESCE(i.number, i.draft_code)::text AS code,
       -- The Settlement as sales.settlementOf works it out; read of a POSTED invoice only.
       (i.net_total - r.reduced)::numeric AS outstanding,
       r.settled::boolean AS settled,
       -- The CASE is finance.SettlementStatusOf.
       (CASE WHEN i.net_total <= r.reduced THEN 'PAID' WHEN r.settled THEN 'PARTIAL' ELSE 'UNPAID' END)::text
           AS settlement_status,
       (i.tax_invoice_number IS NULL AND i.status = 'POSTED' AND i.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       -- One text to search; a searched word holds no line break, so it matches within one of these.
       concat_ws(E'\n', i.number, i.draft_code, c.code, c.name, i.customer_reference, i.tax_invoice_number)::text
           AS search_text,
       -- As sales.isProvisional works it out.
       (i.status = 'DRAFT' AND (
            NOT EXISTS (SELECT 1 FROM sls_sales_invoice_lines l WHERE l.sales_invoice_id = i.id)
            OR EXISTS (SELECT 1 FROM sls_sales_invoice_lines l WHERE l.sales_invoice_id = i.id AND l.amount IS NULL)
        ))::boolean AS provisional
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, COALESCE(bool_or(amount > 0), false)::boolean AS settled
    FROM sls_invoice_reductions
    WHERE invoice_id = i.id AND void_date IS NULL
) r;

-- +goose Down
-- Fails while a Draf holds an incomplete line, rather than inventing what it lacks, and while a Draf
-- Uang Muka has no value at all, which the code before this could not open.
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM sls_sales_invoices i
        WHERE i.kind = 'CUSTOMER_DEPOSIT'
          AND NOT EXISTS (SELECT 1 FROM sls_sales_invoice_lines l WHERE l.sales_invoice_id = i.id)
    ) THEN
        RAISE EXCEPTION 'a Draf Uang Muka Pelanggan has no value yet: complete or delete it first';
    END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE sls_sales_invoices
    ALTER COLUMN net_total SET EXPRESSION AS
        (total - total_deposit - total_deposit_ppn
         - CASE WHEN ppn_collected_by_customer THEN total_ppn - total_deposit_ppn ELSE 0 END);
DROP VIEW sls_invoice_list;
ALTER TABLE sls_sales_invoice_lines
    DROP CONSTRAINT sls_sales_invoice_lines_amounts_check,
    ALTER COLUMN description SET NOT NULL,
    ALTER COLUMN quantity SET NOT NULL,
    ALTER COLUMN unit_price SET NOT NULL,
    ALTER COLUMN amount SET NOT NULL,
    ALTER COLUMN dpp_amount SET NOT NULL,
    ALTER COLUMN ppn_amount SET NOT NULL;
CREATE VIEW sls_invoice_list AS
SELECT i.id, i.kind, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code,
       c.name AS customer_name, i.invoice_date, i.due_date, i.currency_code, i.total, i.total_ppn,
       i.net_total, i.tax_invoice_number, i.created_at,
       COALESCE(i.number, i.draft_code)::text AS code,
       (i.net_total - r.reduced)::numeric AS outstanding,
       r.settled::boolean AS settled,
       (CASE WHEN i.net_total <= r.reduced THEN 'PAID' WHEN r.settled THEN 'PARTIAL' ELSE 'UNPAID' END)::text
           AS settlement_status,
       (i.tax_invoice_number IS NULL AND i.status = 'POSTED' AND i.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       concat_ws(E'\n', i.number, i.draft_code, c.code, c.name, i.customer_reference, i.tax_invoice_number)::text
           AS search_text
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, COALESCE(bool_or(amount > 0), false)::boolean AS settled
    FROM sls_invoice_reductions
    WHERE invoice_id = i.id AND void_date IS NULL
) r;
