-- name: ListAgingInvoices :many
-- What each invoice and old invoice still owed on as_of, as the ledger stood that day: a document counts
-- from the date its Journal Entry was written (an Opening Receivable from its own date, not its old
-- invoices') until the date its reversal was, so a VOIDED document counts on days before its void date.
-- A payment settles from its document date, and a VOIDED one settled until its void date; a Credit Note
-- reduces its invoice the same way. Ordered by
-- Customer code, then oldest due date first.
WITH effective_payments AS (
    SELECT p.id
    FROM sls_customer_payments p
    WHERE p.document_date <= @as_of::date AND (p.status = 'POSTED' OR (p.status = 'VOIDED' AND p.void_date > @as_of::date))
), settled AS (
    SELECT a.sales_invoice_id, a.opening_receivable_line_id, a.cash + a.discount + a.pph23_withheld + a.credit_used AS amount
    FROM sls_customer_payment_allocations a
    WHERE a.customer_payment_id IN (SELECT id FROM effective_payments)
    UNION ALL
    -- A Credit Note takes the part of its value that its invoice still owed when it was posted off the invoice
    -- from its date, as a payment settles from its own, and until its void date.
    SELECT n.sales_invoice_id, NULL::uuid, n.invoice_reduction
    FROM sls_credit_notes n
    WHERE n.document_date <= @as_of::date AND (n.status = 'POSTED' OR (n.status = 'VOIDED' AND n.void_date > @as_of::date))
)
SELECT * FROM (
    SELECT c.id AS customer_id, c.code AS customer_code, c.name AS customer_name,
           'SALES_INVOICE'::text AS kind, i.id, i.number::text AS number, i.invoice_date, i.due_date,
           (i.total - COALESCE((SELECT sum(s.amount) FROM settled s WHERE s.sales_invoice_id = i.id), 0))::numeric AS outstanding
    FROM sls_sales_invoices i
    JOIN sls_customers c ON c.id = i.customer_id
    WHERE i.invoice_date <= @as_of::date AND (i.status = 'POSTED' OR (i.status = 'VOIDED' AND i.void_date > @as_of::date))
    UNION ALL
    SELECT c.id, c.code, c.name,
           'OPENING_RECEIVABLE'::text, l.id, l.invoice_number, l.invoice_date, l.due_date,
           (l.outstanding_amount - COALESCE((SELECT sum(s.amount) FROM settled s WHERE s.opening_receivable_line_id = l.id), 0))::numeric
    FROM sls_opening_receivable_lines l
    JOIN sls_opening_receivables r ON r.id = l.opening_receivable_id
    JOIN sls_customers c ON c.id = l.customer_id
    WHERE r.document_date <= @as_of::date AND (r.status = 'POSTED' OR (r.status = 'VOIDED' AND r.void_date > @as_of::date))
) owed
WHERE outstanding > 0
ORDER BY customer_code, due_date, number, id;

-- name: ListAgingCredits :many
-- The Kredit Pelanggan each Customer held on as_of: the cash its payments received that no allocation
-- took, less the credit those payments' allocations drew and less what its refunds paid back, counting
-- the documents the ledger held on that day as ListAgingInvoices does, and the credit Credit Notes made
-- beyond what their invoices owed. It is the Customer's credit as a whole, not
-- source by source, because the aging shows one deduction per Customer.
SELECT customer_id, customer_code, customer_name, sum(amount)::numeric AS credit
FROM (
    SELECT c.id AS customer_id, c.code AS customer_code, c.name AS customer_name,
           (p.cash_received - COALESCE((SELECT sum(a.cash + a.credit_used)
                                        FROM sls_customer_payment_allocations a
                                        WHERE a.customer_payment_id = p.id), 0))::numeric AS amount
    FROM sls_customer_payments p
    JOIN sls_customers c ON c.id = p.customer_id
    WHERE p.document_date <= @as_of::date AND (p.status = 'POSTED' OR (p.status = 'VOIDED' AND p.void_date > @as_of::date))
    UNION ALL
    SELECT c.id, c.code, c.name, n.credit_amount
    FROM sls_credit_notes n
    JOIN sls_customers c ON c.id = n.customer_id
    WHERE n.document_date <= @as_of::date AND (n.status = 'POSTED' OR (n.status = 'VOIDED' AND n.void_date > @as_of::date))
    UNION ALL
    SELECT c.id, c.code, c.name, -r.amount
    FROM sls_customer_refunds r
    JOIN sls_customers c ON c.id = r.customer_id
    WHERE r.document_date <= @as_of::date AND (r.status = 'POSTED' OR (r.status = 'VOIDED' AND r.void_date > @as_of::date))
) credits
GROUP BY customer_id, customer_code, customer_name
HAVING sum(amount) <> 0
ORDER BY customer_code;
