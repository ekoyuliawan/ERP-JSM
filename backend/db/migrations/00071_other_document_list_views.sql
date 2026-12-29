-- +goose Up
-- What the other lists of documents show, search and sort by (#530), so the rows, queue counts and
-- totals of a list read one definition of each, as sls_invoice_list does for Faktur Penjualan.
-- The sums and texts are subqueries of their columns, so a read that leaves them out does not work
-- them out. A searched word holds no line break, so it matches within one of the joined texts.

-- Penerimaan Pelanggan, also found by the invoice and Faktur Pajak numbers of what it settles.
CREATE VIEW sls_customer_payment_list AS
SELECT p.id, p.draft_code, p.number, p.status, p.customer_id, c.code AS customer_code, c.name AS customer_name,
       p.cash_account_id, p.document_date, p.currency_code, p.cash_received, p.created_at,
       COALESCE(p.number, p.draft_code)::text AS code,
       COALESCE((SELECT sum(a.cash + a.discount + a.pph23_withheld + a.credit_used)
                 FROM sls_customer_payment_allocations a WHERE a.customer_payment_id = p.id), 0)::numeric
           AS total_settled,
       concat_ws(E'\n', p.number, p.draft_code, c.code, c.name, p.reference,
           (SELECT string_agg(concat_ws(E'\n', i.number, l.invoice_number, i.tax_invoice_number), E'\n')
            FROM sls_customer_payment_allocations a
            LEFT JOIN sls_sales_invoices i ON i.id = a.sales_invoice_id
            LEFT JOIN sls_opening_receivable_lines l ON l.id = a.opening_receivable_line_id
            WHERE a.customer_payment_id = p.id))::text AS search_text
FROM sls_customer_payments p
JOIN sls_customers c ON c.id = p.customer_id;

-- Pengembalian Dana Pelanggan.
CREATE VIEW sls_customer_refund_list AS
SELECT r.id, r.draft_code, r.number, r.status, r.customer_id, c.code AS customer_code, c.name AS customer_name,
       r.cash_account_id, r.document_date, r.currency_code, r.amount, r.created_at,
       COALESCE(r.number, r.draft_code)::text AS code,
       concat_ws(E'\n', r.number, r.draft_code, c.code, c.name, r.reference)::text AS search_text
FROM sls_customer_refunds r
JOIN sls_customers c ON c.id = r.customer_id;

-- Nota Kredit, found by its invoice too, and by its reason and the Customer's Nota Retur.
CREATE VIEW sls_credit_note_list AS
SELECT n.id, n.draft_code, n.number, n.status, n.sales_invoice_id, i.number AS invoice_number,
       n.customer_id, c.code AS customer_code, c.name AS customer_name,
       n.document_date, n.currency_code, n.total, n.created_at,
       COALESCE(n.number, n.draft_code)::text AS code,
       concat_ws(E'\n', n.number, n.draft_code, c.code, c.name, i.number, i.tax_invoice_number,
                 n.buyer_note_number, n.reason)::text AS search_text
FROM sls_credit_notes n
JOIN sls_sales_invoices i ON i.id = n.sales_invoice_id
JOIN sls_customers c ON c.id = n.customer_id;

-- Saldo Awal Piutang, found by the Customers and old invoice numbers of its rows. Its Sisa and the
-- oldest due date still owed are read of a POSTED one only.
CREATE VIEW sls_opening_receivable_list AS
SELECT o.id, o.draft_code, o.number, o.status, o.document_date, o.currency_code, o.total, o.created_at,
       COALESCE(o.number, o.draft_code)::text AS code,
       (SELECT count(*) FROM sls_opening_receivable_lines l WHERE l.opening_receivable_id = o.id)::bigint AS line_count,
       s.outstanding,
       s.oldest_due,
       concat_ws(E'\n', o.number, o.draft_code,
           (SELECT string_agg(concat_ws(E'\n', c.code, c.name, l.invoice_number), E'\n')
            FROM sls_opening_receivable_lines l
            JOIN sls_customers c ON c.id = l.customer_id
            WHERE l.opening_receivable_id = o.id))::text AS search_text
FROM sls_opening_receivables o
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(owed.sisa), 0)::numeric AS outstanding,
           min(owed.due_date) FILTER (WHERE owed.sisa > 0) AS oldest_due
    FROM (
        SELECT l.due_date,
               l.outstanding_amount - COALESCE((SELECT sum(r.amount) FROM sls_invoice_reductions r
                                                WHERE r.invoice_id = l.id AND r.void_date IS NULL), 0) AS sisa
        FROM sls_opening_receivable_lines l
        WHERE l.opening_receivable_id = o.id
    ) owed
) s;

-- Tanda Terima Faktur. Its Total leaves out an invoice that has been voided since.
CREATE VIEW sls_invoice_handover_list AS
SELECT h.id, h.number, h.status, h.customer_id, c.code AS customer_code, h.customer_name, h.handover_date,
       h.received_date, h.recipient_name, h.created_at,
       COALESCE(t.total, 0)::numeric AS total, t.currency_code::text AS currency_code,
       concat_ws(E'\n', h.number, c.code, h.customer_name, h.recipient_name,
           (SELECT string_agg(concat_ws(E'\n', i.number, i.tax_invoice_number), E'\n')
            FROM sls_invoice_handover_invoices l
            JOIN sls_sales_invoices i ON i.id = l.sales_invoice_id
            WHERE l.handover_id = h.id))::text AS search_text
FROM sls_invoice_handovers h
JOIN sls_customers c ON c.id = h.customer_id
CROSS JOIN LATERAL (
    SELECT sum(i.net_total) FILTER (WHERE i.status <> 'VOIDED') AS total, min(i.currency_code) AS currency_code
    FROM sls_invoice_handover_invoices l
    JOIN sls_sales_invoices i ON i.id = l.sales_invoice_id
    WHERE l.handover_id = h.id
) t;

-- Kas Masuk and Kas Keluar, one table told apart by kind.
CREATE VIEW fin_cash_movement_list AS
SELECT d.id, d.kind, d.draft_code, d.number, d.status, d.cash_account_id, d.document_date, d.counterparty,
       d.reference, d.currency_code, d.net_total, d.created_at,
       COALESCE(d.number, d.draft_code)::text AS code,
       concat_ws(E'\n', d.number, d.draft_code, d.counterparty, d.reference,
           (SELECT string_agg(l.description, E'\n') FROM fin_cash_movement_lines l
            WHERE l.cash_movement_id = d.id))::text AS search_text
FROM fin_cash_movements d;

-- Transfer Kas/Bank, found by the Cash Accounts it moves between.
CREATE VIEW fin_cash_transfer_list AS
SELECT t.id, t.draft_code, t.number, t.status, t.source_cash_account_id, t.destination_cash_account_id,
       t.document_date, t.reference, t.currency_code, t.amount, t.created_at,
       COALESCE(t.number, t.draft_code)::text AS code,
       concat_ws(E'\n', t.number, t.draft_code, t.reference, s.code, s.name, d.code, d.name)::text AS search_text
FROM fin_cash_transfers t
JOIN fin_cash_accounts s ON s.id = t.source_cash_account_id
JOIN fin_cash_accounts d ON d.id = t.destination_cash_account_id;

-- Jurnal Umum, found by its memos too. Its total_debit is what its "Total" sorts and searches by.
CREATE VIEW fin_manual_journal_list AS
SELECT j.id, j.draft_code, j.number, j.status, j.journal_date, j.description, j.external_reference,
       j.currency_code, j.created_at,
       COALESCE(j.number, j.draft_code)::text AS code,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'DEBIT'), 0), 4)::numeric AS total_debit,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'CREDIT'), 0), 4)::numeric AS total_credit,
       concat_ws(E'\n', j.number, j.draft_code, j.description, j.external_reference,
           (SELECT string_agg(l.memo, E'\n') FROM fin_manual_journal_lines l
            WHERE l.manual_journal_id = j.id))::text AS search_text
FROM fin_manual_journals j;

-- +goose Down
DROP VIEW fin_manual_journal_list;
DROP VIEW fin_cash_transfer_list;
DROP VIEW fin_cash_movement_list;
DROP VIEW sls_invoice_handover_list;
DROP VIEW sls_opening_receivable_list;
DROP VIEW sls_credit_note_list;
DROP VIEW sls_customer_refund_list;
DROP VIEW sls_customer_payment_list;
