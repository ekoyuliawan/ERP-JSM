-- A Faktur Penjualan and a Uang Muka Pelanggan share these tables, told apart by kind (ADR 0023): every
-- query on a header names the kind, and lines are reached only through a header read that way.

-- name: NextSalesInvoiceDraftNumber :one
SELECT nextval('sls_sales_invoice_draft_seq')::bigint;

-- name: NextCustomerDepositDraftNumber :one
SELECT nextval('sls_customer_deposit_draft_seq')::bigint;

-- name: InsertSalesInvoice :one
INSERT INTO sls_sales_invoices (kind, draft_code, customer_id, invoice_date, due_date, customer_reference, notes,
                                currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total,
                                created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@kind, @draft_code, @customer_id, @invoice_date, @due_date, sqlc.narg(customer_reference), sqlc.narg(notes),
        @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(subtotal)::numeric, sqlc.arg(total_dpp)::numeric,
        sqlc.arg(total_ppn)::numeric, sqlc.arg(total)::numeric,
        @now, @by, @now, @by)
RETURNING id;

-- name: InsertSalesInvoiceLine :exec
INSERT INTO sls_sales_invoice_lines (sales_invoice_id, line_no, item_id, description, quantity, unit, unit_price,
                                     amount, tax_code_id, dpp_amount, ppn_amount, revenue_account_id, cost_center_id)
VALUES (@sales_invoice_id, @line_no, sqlc.narg(item_id), @description, sqlc.arg(quantity)::numeric, @unit,
        sqlc.arg(unit_price)::numeric, sqlc.arg(amount)::numeric, sqlc.narg(tax_code_id),
        sqlc.arg(dpp_amount)::numeric, sqlc.arg(ppn_amount)::numeric,
        sqlc.narg(revenue_account_id), sqlc.narg(cost_center_id));

-- name: GetSalesInvoice :one
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code, c.name AS customer_name, c.withholds_pph23 AS customer_withholds_pph23,
       i.invoice_date, i.due_date, i.customer_reference, i.notes, i.currency_code,
       i.exchange_rate, i.subtotal, i.total_dpp, i.total_ppn, i.total, i.total_deposit, i.total_deposit_ppn,
       i.total_deposit_pph23, i.net_total, i.version,
       i.created_at, i.created_by_user_id, i.updated_at, i.updated_by_user_id,
       i.customer_name AS billed_name, i.customer_npwp AS billed_npwp, i.customer_nitku AS billed_nitku,
       i.customer_address AS billed_address,
       i.term_net_days, i.term_discount_percent, i.term_discount_days,
       i.submitted_at, i.submitted_by_user_id,
       i.posted_at, i.posted_by_user_id, i.journal_entry_id,
       i.voided_at, i.voided_by_user_id, i.void_date, i.void_reason, i.reversal_journal_entry_id,
       i.tax_invoice_number, i.tax_invoice_date, i.tax_invoice_recorded_at, i.tax_invoice_recorded_by_user_id
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
WHERE i.id = @id AND i.kind = @kind;

-- name: ListSalesInvoiceLines :many
-- The columns of InsertSalesInvoiceLine in its order, so a priced line is written as it is read.
SELECT sales_invoice_id, line_no, item_id, description, quantity, unit, unit_price, amount, tax_code_id,
       dpp_amount, ppn_amount, revenue_account_id, cost_center_id
FROM sls_sales_invoice_lines
WHERE sales_invoice_id = @sales_invoice_id
ORDER BY line_no;

-- name: ListLinesOfSalesInvoices :many
-- What the PPh 23 estimate of several invoices needs of their lines: each line's amount, Tax Code and what
-- POSTED Credit Notes cancelled of it, which the Customer is not expected to withhold on.
SELECT il.sales_invoice_id, il.amount, il.tax_code_id,
       COALESCE((SELECT sum(l.amount)
                 FROM sls_credit_note_lines l
                 JOIN sls_credit_notes n ON n.id = l.credit_note_id
                 WHERE n.status = 'POSTED' AND l.sales_invoice_line_id = il.id), 0)::numeric AS cancelled
FROM sls_sales_invoice_lines il
WHERE il.sales_invoice_id = ANY(@sales_invoice_ids::uuid[]) AND il.tax_code_id IS NOT NULL;

-- name: LockSalesInvoice :one
SELECT status, version, journal_entry_id, tax_invoice_number
FROM sls_sales_invoices
WHERE id = @id AND kind = @kind
FOR UPDATE;

-- name: UpdateSalesInvoice :execrows
UPDATE sls_sales_invoices SET
    customer_id        = @customer_id,
    invoice_date       = @invoice_date,
    due_date           = @due_date,
    customer_reference = sqlc.narg(customer_reference),
    notes              = sqlc.narg(notes),
    subtotal           = sqlc.arg(subtotal)::numeric,
    total_dpp          = sqlc.arg(total_dpp)::numeric,
    total_ppn          = sqlc.arg(total_ppn)::numeric,
    total              = sqlc.arg(total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: DeleteSalesInvoiceLines :exec
-- Lines may only be deleted while their invoice is a DRAFT (ADR 0003).
DELETE FROM sls_sales_invoice_lines l
USING sls_sales_invoices i
WHERE l.sales_invoice_id = i.id AND i.id = @sales_invoice_id AND i.status = 'DRAFT';

-- name: DeleteSalesInvoice :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM sls_sales_invoices
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: ListSalesInvoices :many
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code, c.name AS customer_name,
       i.invoice_date, i.due_date, i.currency_code, i.total, i.tax_invoice_number,
       -- The same rule as tax_invoice_recorded = false below.
       (i.tax_invoice_number IS NULL AND i.status = 'POSTED' AND i.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       -- The Settlement as sales.settlementOf works it out; read of a POSTED invoice only.
       (i.net_total - COALESCE((SELECT sum(r.amount) FROM sls_invoice_reductions r
                            WHERE r.invoice_id = i.id AND r.void_date IS NULL), 0))::numeric AS outstanding,
       EXISTS (SELECT 1 FROM sls_invoice_reductions r
               WHERE r.invoice_id = i.id AND r.void_date IS NULL AND r.amount > 0) AS settled
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
WHERE i.kind = @kind
  AND (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps invoices with one recorded; false keeps only POSTED invoices bearing PPN
  -- that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NULL
           AND i.status = 'POSTED' AND i.total_ppn > 0))
  -- Pelunasan keeps POSTED invoices only; the CASE is finance.SettlementStatusOf.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (i.status = 'POSTED' AND sqlc.narg(settlement_status)::text = (
           SELECT CASE WHEN i.net_total <= COALESCE(sum(r.amount), 0) THEN 'PAID'
                       WHEN bool_or(r.amount > 0) THEN 'PARTIAL'
                       ELSE 'UNPAID' END
           FROM sls_invoice_reductions r
           WHERE r.invoice_id = i.id AND r.void_date IS NULL)))
ORDER BY i.invoice_date DESC, i.created_at DESC, i.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountSalesInvoices :one
SELECT count(*)
FROM sls_sales_invoices i
WHERE i.kind = @kind
  AND (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps invoices with one recorded; false keeps only POSTED invoices bearing PPN
  -- that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NULL
           AND i.status = 'POSTED' AND i.total_ppn > 0))
  -- Pelunasan keeps POSTED invoices only; the CASE is finance.SettlementStatusOf.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (i.status = 'POSTED' AND sqlc.narg(settlement_status)::text = (
           SELECT CASE WHEN i.net_total <= COALESCE(sum(r.amount), 0) THEN 'PAID'
                       WHEN bool_or(r.amount > 0) THEN 'PARTIAL'
                       ELSE 'UNPAID' END
           FROM sls_invoice_reductions r
           WHERE r.invoice_id = i.id AND r.void_date IS NULL)));

-- name: CopyRevenueAccountsToInvoiceLines :exec
-- Every line takes its Item's Revenue Account again, as on every save of a draft.
UPDATE sls_sales_invoice_lines l
SET revenue_account_id = s.revenue_account_id
FROM sls_item_sales_settings s
WHERE l.item_id = s.item_id AND l.sales_invoice_id = @sales_invoice_id;

-- name: FreezeBilledCustomer :exec
-- The Customer and its Payment Term are frozen on a DRAFT being submitted as they are now
-- (GLOSSARY: Sales Invoice), and the due date follows the frozen Net N; the submit's status write
-- follows in the same transaction.
UPDATE sls_sales_invoices SET
    customer_name          = sqlc.arg(customer_name)::text,
    customer_npwp          = sqlc.narg(customer_npwp),
    customer_nitku         = sqlc.narg(customer_nitku),
    customer_address       = sqlc.arg(customer_address)::text,
    term_id                = sqlc.arg(term_id)::uuid,
    term_net_days          = sqlc.arg(term_net_days)::integer,
    term_discount_percent  = sqlc.narg(term_discount_percent)::numeric,
    term_discount_days     = sqlc.narg(term_discount_days)::integer,
    due_date               = invoice_date + sqlc.arg(term_net_days)::integer
WHERE id = @id AND kind = @kind AND status = 'DRAFT';

-- name: SubmitSalesInvoice :execrows
UPDATE sls_sales_invoices SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: ReturnSalesInvoiceToDraft :execrows
-- The frozen Customer and Payment Term are dropped and taken again on the next submit.
UPDATE sls_sales_invoices SET
    status               = 'DRAFT',
    customer_name        = NULL,
    customer_npwp        = NULL,
    customer_nitku       = NULL,
    customer_address     = NULL,
    term_id              = NULL,
    term_net_days        = NULL,
    term_discount_percent = NULL,
    term_discount_days   = NULL,
    submitted_at         = NULL,
    submitted_by_user_id = NULL,
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'SUBMITTED';

-- name: PostSalesInvoice :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE sls_sales_invoices SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'SUBMITTED';

-- name: VoidSalesInvoice :execrows
-- The invoice keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE sls_sales_invoices SET
    status                    = 'VOIDED',
    void_date                 = sqlc.arg(void_date)::date,
    void_reason               = sqlc.arg(void_reason)::text,
    reversal_journal_entry_id = sqlc.arg(reversal_journal_entry_id)::uuid,
    voided_at                 = sqlc.arg(now)::timestamptz,
    voided_by_user_id         = sqlc.arg(by)::uuid,
    updated_at                = sqlc.arg(now)::timestamptz,
    updated_by_user_id        = sqlc.arg(by)::uuid,
    version                   = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'POSTED';

-- name: CountSubmittedSalesInvoices :one
-- A SUBMITTED invoice waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM sls_sales_invoices
WHERE kind = @kind AND status = 'SUBMITTED' AND invoice_date BETWEEN @from_date AND @to_date;

-- name: RecordTaxInvoice :execrows
-- The Faktur Pajak is a tax note: the invoice's version, trail and Document Status stay as they are.
UPDATE sls_sales_invoices SET
    tax_invoice_number              = sqlc.arg(number)::text,
    tax_invoice_date                = sqlc.arg(date)::date,
    tax_invoice_recorded_at         = sqlc.arg(now)::timestamptz,
    tax_invoice_recorded_by_user_id = sqlc.arg(by)::uuid
WHERE id = @id AND kind = @kind AND status = 'POSTED';

-- name: SetCustomerDepositAccount :exec
-- The Account a Uang Muka Pelanggan credited when posted, which a deduction of it debits even after
-- SALES_DEPOSIT is remapped.
UPDATE sls_sales_invoices SET deposit_account_id = sqlc.arg(deposit_account_id)::uuid
WHERE id = @id AND kind = 'CUSTOMER_DEPOSIT';
