-- A Faktur Penjualan deducting Uang Muka Pelanggan (spec #488): the rows, and what is read to check and
-- price them. A VOIDED invoice's rows stay, since the ledger holds them until its void date.

-- name: LockCustomerDeposits :many
-- The Uang Muka Pelanggan named, in id order, held until tx ends so that no invoice deducts them, no
-- payment of them is voided and none is voided meanwhile. FOR NO KEY UPDATE conflicts with itself and
-- with the FOR UPDATE of a void, not with the FOR KEY SHARE another draft naming one takes.
SELECT i.id, i.number, i.draft_code, i.status, i.customer_id, i.invoice_date, i.subtotal, i.total_dpp, i.total_ppn, i.net_total,
       i.ppn_collected_by_customer, i.deposit_account_id, l.tax_code_id
FROM sls_sales_invoices i
LEFT JOIN sls_sales_invoice_lines l ON l.sales_invoice_id = i.id AND l.line_no = 1
WHERE i.id = ANY(@ids::uuid[]) AND i.kind = 'CUSTOMER_DEPOSIT'
ORDER BY i.id
FOR NO KEY UPDATE OF i;

-- name: ListDepositDeductions :many
-- What every POSTED and VOIDED Faktur Penjualan other than excluded_invoice_id deducted of the deposits,
-- in the order they were posted. A voided one took nothing for good, but the ledger held it until its
-- void date.
SELECT u.customer_deposit_id, u.sales_invoice_id, i.number::text AS number, i.invoice_date, i.void_date,
       u.amount, u.dpp_amount, u.ppn_amount, u.pph23_amount
FROM sls_sales_invoice_deposits u
JOIN sls_sales_invoices i ON i.id = u.sales_invoice_id
WHERE i.status IN ('POSTED', 'VOIDED') AND u.customer_deposit_id = ANY(@ids::uuid[])
  AND i.id <> @excluded_invoice_id
ORDER BY i.posted_at, i.id;

-- name: ListPostedCustomerDeposits :many
SELECT i.id, i.number::text AS number, i.invoice_date, i.subtotal, i.total_dpp, i.total_ppn, i.net_total,
       i.ppn_collected_by_customer, COALESCE(l.description, '')::text AS description, l.tax_code_id
FROM sls_sales_invoices i
JOIN sls_sales_invoice_lines l ON l.sales_invoice_id = i.id AND l.line_no = 1
WHERE i.kind = 'CUSTOMER_DEPOSIT' AND i.status = 'POSTED' AND i.customer_id = @customer_id
ORDER BY i.invoice_date, i.number;

-- name: InsertSalesInvoiceDeposit :exec
INSERT INTO sls_sales_invoice_deposits (sales_invoice_id, line_no, customer_deposit_id, amount, dpp_amount,
                                        ppn_amount, pph23_amount)
VALUES (@sales_invoice_id, @line_no, @customer_deposit_id, sqlc.arg(amount)::numeric, sqlc.arg(dpp_amount)::numeric,
        sqlc.arg(ppn_amount)::numeric, sqlc.arg(pph23_amount)::numeric);

-- name: DeleteSalesInvoiceDeposits :exec
-- Deductions may only be deleted while their invoice is a DRAFT (ADR 0003).
DELETE FROM sls_sales_invoice_deposits u
USING sls_sales_invoices i
WHERE u.sales_invoice_id = i.id AND i.id = @sales_invoice_id AND i.status = 'DRAFT';

-- name: ListSalesInvoiceDeposits :many
SELECT u.line_no, u.customer_deposit_id, COALESCE(d.number, d.draft_code)::text AS number, u.amount,
       u.dpp_amount, u.ppn_amount, u.pph23_amount, d.ppn_collected_by_customer
FROM sls_sales_invoice_deposits u
JOIN sls_sales_invoices d ON d.id = u.customer_deposit_id
WHERE u.sales_invoice_id = @sales_invoice_id
ORDER BY u.line_no;

-- name: ListDeductedDepositTaxCodes :many
-- The Tax Code of each deducted Uang Muka Pelanggan that billed PPN, for the review of its invoice.
SELECT u.customer_deposit_id, COALESCE(d.number, d.draft_code)::text AS number, l.tax_code_id::uuid AS tax_code_id
FROM sls_sales_invoice_deposits u
JOIN sls_sales_invoices d ON d.id = u.customer_deposit_id
JOIN sls_sales_invoice_lines l ON l.sales_invoice_id = d.id AND l.line_no = 1
WHERE u.sales_invoice_id = @sales_invoice_id AND d.total_ppn > 0
ORDER BY u.line_no;

-- name: SetSalesInvoiceDepositShare :exec
UPDATE sls_sales_invoice_deposits SET
    dpp_amount   = sqlc.arg(dpp_amount)::numeric,
    ppn_amount   = sqlc.arg(ppn_amount)::numeric,
    pph23_amount = sqlc.arg(pph23_amount)::numeric
WHERE sales_invoice_id = @sales_invoice_id AND line_no = @line_no;

-- name: SetSalesInvoiceDepositTotals :exec
UPDATE sls_sales_invoices SET
    total_deposit       = sqlc.arg(total_deposit)::numeric,
    total_deposit_ppn   = sqlc.arg(total_deposit_ppn)::numeric,
    total_deposit_pph23 = sqlc.arg(total_deposit_pph23)::numeric
WHERE id = @id AND kind = 'SALES_INVOICE';
