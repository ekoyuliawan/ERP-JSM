-- +goose Up
-- What a list of Faktur Penjualan or Uang Muka Pelanggan shows, searches and sorts by (#528), so its
-- rows, its queue counts and its totals read one definition of each.
CREATE VIEW sls_invoice_list AS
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
           AS search_text
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, COALESCE(bool_or(amount > 0), false)::boolean AS settled
    FROM sls_invoice_reductions
    WHERE invoice_id = i.id AND void_date IS NULL
) r;

-- +goose Down
DROP VIEW sls_invoice_list;
