-- +goose Up
-- What the lists of Pembelian show, search and sort by (#529), so the rows, queue counts and totals of
-- a list read one definition of each, as sls_invoice_list does for Penjualan.

-- Tagihan Vendor and Uang Muka Vendor.
CREATE VIEW prc_bill_list AS
SELECT b.id, b.kind, b.draft_code, b.number, b.status, b.vendor_id, v.code AS vendor_code,
       v.name AS vendor_name, b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date, b.currency_code,
       b.total, b.tax_invoice_number, b.created_at,
       COALESCE(b.number, b.draft_code)::text AS code,
       -- The Settlement as procurement.settlementOf works it out; read of a POSTED bill only.
       (b.net_payable - r.reduced)::numeric AS outstanding,
       r.settled::boolean AS settled,
       -- The CASE is finance.SettlementStatusOf.
       (CASE WHEN b.net_payable <= r.reduced THEN 'PAID' WHEN r.settled THEN 'PARTIAL' ELSE 'UNPAID' END)::text
           AS settlement_status,
       (b.tax_invoice_number IS NULL AND b.status = 'POSTED' AND b.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       -- One text to search; a searched word holds no line break, so it matches within one of these.
       concat_ws(E'\n', b.number, b.draft_code, v.code, v.name, b.vendor_bill_number, b.tax_invoice_number)::text
           AS search_text
FROM prc_ap_bills b
JOIN prc_vendors v ON v.id = b.vendor_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, count(*) > 0 AS settled
    FROM prc_bill_reductions
    WHERE bill_id = b.id AND void_date IS NULL
) r;

-- Pembayaran Vendor. A payment is also found by the bill and Faktur Pajak numbers of what it settles.
-- The sums and texts are subqueries of their columns, so a read that leaves them out does not work them out.
CREATE VIEW prc_vendor_payment_list AS
SELECT p.id, p.draft_code, p.number, p.status, p.vendor_id, v.code AS vendor_code, v.name AS vendor_name,
       p.cash_account_id, p.document_date, p.currency_code, p.created_at,
       COALESCE(p.number, p.draft_code)::text AS code,
       COALESCE((SELECT sum(a.cash) FROM prc_vendor_payment_allocations a WHERE a.vendor_payment_id = p.id), 0)::numeric
           AS total_cash,
       concat_ws(E'\n', p.number, p.draft_code, v.code, v.name, p.reference,
           (SELECT string_agg(concat_ws(E'\n', COALESCE(b.vendor_bill_number, l.vendor_bill_number), b.tax_invoice_number), E'\n')
            FROM prc_vendor_payment_allocations a
            LEFT JOIN prc_ap_bills b ON b.id = a.ap_bill_id
            LEFT JOIN prc_opening_payable_lines l ON l.id = a.opening_payable_line_id
            WHERE a.vendor_payment_id = p.id))::text AS search_text
FROM prc_vendor_payments p
JOIN prc_vendors v ON v.id = p.vendor_id;

-- Saldo Awal Utang, found by the Vendors and bill numbers of its rows.
CREATE VIEW prc_opening_payable_list AS
SELECT o.id, o.draft_code, o.number, o.status, o.document_date, o.currency_code, o.total, o.created_at,
       COALESCE(o.number, o.draft_code)::text AS code,
       (SELECT count(*) FROM prc_opening_payable_lines l WHERE l.opening_payable_id = o.id)::bigint AS line_count,
       concat_ws(E'\n', o.number, o.draft_code,
           (SELECT string_agg(concat_ws(E'\n', v.code, v.name, l.vendor_bill_number), E'\n')
            FROM prc_opening_payable_lines l
            JOIN prc_vendors v ON v.id = l.vendor_id
            WHERE l.opening_payable_id = o.id))::text AS search_text
FROM prc_opening_payables o;

-- +goose Down
DROP VIEW prc_opening_payable_list;
DROP VIEW prc_vendor_payment_list;
DROP VIEW prc_bill_list;
