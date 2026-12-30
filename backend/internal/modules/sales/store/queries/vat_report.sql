-- name: ListVATSalesDocuments :many
-- The POSTED and VOIDED Faktur Penjualan, Uang Muka Pelanggan and Nota Kredit with PPN dated between
-- date_from and date_to, by their own date, by the first Faktur Pajak's, or, of a Uang Muka Pelanggan, by the
-- first money received on it: finance says which Masa Pajak each counts in
-- (spec #488). The DPP is that of the lines that bear PPN, as a Faktur Pajak states it. A Nota Kredit
-- is dated as the buyer's cancellation note and carries the Faktur Pajak of its invoice.
SELECT i.kind, i.id, i.number::text AS number, i.invoice_date AS document_date,
       i.ppn_collected_by_customer,
       i.customer_name, i.customer_npwp, i.tax_invoice_number, i.tax_invoice_date, i.tax_invoice_first_date,
       i.void_date,
       -- The date of the first Penerimaan Pelanggan that received a Uang Muka Pelanggan, none otherwise. A
       -- voided deposit had its receipts voided first, so those still say which Masa it was counted in,
       -- except one voided within its own month, which that Masa never counted.
       ARRAY(SELECT p.document_date
             FROM sls_customer_payment_allocations a
             JOIN sls_customer_payments p ON p.id = a.customer_payment_id
             WHERE i.kind = 'CUSTOMER_DEPOSIT' AND a.sales_invoice_id = i.id
               AND (p.status = 'POSTED' OR (i.status = 'VOIDED' AND p.status = 'VOIDED'
                    AND date_trunc('month', p.void_date::timestamp) > date_trunc('month', p.document_date::timestamp)))
             ORDER BY p.document_date
             LIMIT 1)::date[] AS received_dates,
       -- The void date of a Penerimaan Pelanggan that had put a POSTED Uang Muka Pelanggan in the month
       -- asked for and was voided after it ended: none from an earlier month, received before this one, still
       -- stood when that month ended. finance says whether the month still counts the deposit.
       ARRAY(SELECT p.void_date
             FROM sls_customer_payment_allocations a
             JOIN sls_customer_payments p ON p.id = a.customer_payment_id
             WHERE i.kind = 'CUSTOMER_DEPOSIT' AND i.status = 'POSTED' AND a.sales_invoice_id = i.id
               AND p.status = 'VOIDED' AND p.document_date BETWEEN sqlc.arg(date_from) AND sqlc.arg(date_to)
               AND date_trunc('month', p.void_date::timestamp) > date_trunc('month', p.document_date::timestamp)
               AND NOT EXISTS (
                   SELECT 1 FROM sls_customer_payment_allocations ea
                   JOIN sls_customer_payments e ON e.id = ea.customer_payment_id
                   WHERE ea.sales_invoice_id = i.id AND e.document_date < sqlc.arg(date_from)
                     AND e.posted_at < p.posted_at AND (e.status = 'POSTED' OR e.void_date > sqlc.arg(date_to)))
             ORDER BY p.void_date DESC
             LIMIT 1)::date[] AS receipt_void_dates,
       -- Less what the deducted Uang Muka Pelanggan already reported.
       (COALESCE((SELECT sum(l.dpp_amount) FROM sls_sales_invoice_lines l
                  WHERE l.sales_invoice_id = i.id AND l.ppn_amount <> 0), 0)
        - COALESCE((SELECT sum(u.dpp_amount) FROM sls_sales_invoice_deposits u
                    WHERE u.sales_invoice_id = i.id), 0))::numeric AS dpp,
       (i.total_ppn - i.total_deposit_ppn)::numeric AS ppn
FROM sls_sales_invoices i
WHERE i.status IN ('POSTED', 'VOIDED') AND i.total_ppn <> 0
  AND (i.invoice_date BETWEEN @date_from AND @date_to OR i.tax_invoice_first_date BETWEEN @date_from AND @date_to
       OR (i.kind = 'CUSTOMER_DEPOSIT' AND EXISTS (
           SELECT 1 FROM sls_customer_payment_allocations a
           JOIN sls_customer_payments p ON p.id = a.customer_payment_id
           WHERE a.sales_invoice_id = i.id AND p.status IN ('POSTED', 'VOIDED')
             AND p.document_date BETWEEN @date_from AND @date_to)))
UNION ALL
SELECT 'CREDIT_NOTE'::text, n.id, n.number::text, COALESCE(n.buyer_note_date, n.document_date),
       n.ppn_collected_by_customer,
       i.customer_name, i.customer_npwp, i.tax_invoice_number, i.tax_invoice_date, i.tax_invoice_first_date,
       n.void_date,
       '{}'::date[], '{}'::date[],
       COALESCE((SELECT sum(l.dpp_amount) FROM sls_credit_note_lines l
                 WHERE l.credit_note_id = n.id AND l.ppn_amount <> 0), 0)::numeric,
       n.total_ppn
FROM sls_credit_notes n
JOIN sls_sales_invoices i ON i.id = n.sales_invoice_id
WHERE n.status IN ('POSTED', 'VOIDED') AND n.total_ppn <> 0
  AND COALESCE(n.buyer_note_date, n.document_date) BETWEEN @date_from AND @date_to;
