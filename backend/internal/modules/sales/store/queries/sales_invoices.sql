-- name: NextSalesInvoiceDraftNumber :one
SELECT nextval('sls_sales_invoice_draft_seq')::bigint;

-- name: InsertSalesInvoice :one
INSERT INTO sls_sales_invoices (draft_code, customer_id, invoice_date, due_date, customer_reference, notes,
                                currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total,
                                created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@draft_code, @customer_id, @invoice_date, @due_date, sqlc.narg(customer_reference), sqlc.narg(notes),
        @currency_code, (sqlc.arg(exchange_rate)::text)::numeric,
        (sqlc.arg(subtotal)::text)::numeric, (sqlc.arg(total_dpp)::text)::numeric,
        (sqlc.arg(total_ppn)::text)::numeric, (sqlc.arg(total)::text)::numeric,
        @now, @by, @now, @by)
RETURNING id;

-- name: InsertSalesInvoiceLine :exec
INSERT INTO sls_sales_invoice_lines (sales_invoice_id, line_no, item_id, description, quantity, unit, unit_price,
                                     amount, tax_code_id, dpp_amount, ppn_amount, revenue_account_id, cost_center_id)
VALUES (@sales_invoice_id, @line_no, @item_id, @description, (sqlc.arg(quantity)::text)::numeric, @unit,
        (sqlc.arg(unit_price)::text)::numeric, (sqlc.arg(amount)::text)::numeric, sqlc.narg(tax_code_id),
        (sqlc.arg(dpp_amount)::text)::numeric, (sqlc.arg(ppn_amount)::text)::numeric,
        @revenue_account_id, sqlc.narg(cost_center_id));

-- name: GetSalesInvoice :one
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code, c.name AS customer_name,
       i.invoice_date, i.due_date, i.customer_reference, i.notes, i.currency_code,
       i.exchange_rate::text AS exchange_rate, i.subtotal::text AS subtotal, i.total_dpp::text AS total_dpp,
       i.total_ppn::text AS total_ppn, i.total::text AS total, i.version,
       i.created_at, i.created_by_user_id, i.updated_at, i.updated_by_user_id,
       i.customer_name AS billed_name, i.customer_npwp AS billed_npwp, i.customer_nitku AS billed_nitku,
       i.customer_address AS billed_address, i.submitted_at, i.submitted_by_user_id,
       i.posted_at, i.posted_by_user_id, i.journal_entry_id,
       i.voided_at, i.voided_by_user_id, i.void_date, i.void_reason, i.reversal_journal_entry_id
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
WHERE i.id = @id;

-- name: ListSalesInvoiceLines :many
SELECT line_no, item_id, description, quantity::text AS quantity, unit, unit_price::text AS unit_price,
       amount::text AS amount, tax_code_id, dpp_amount::text AS dpp_amount, ppn_amount::text AS ppn_amount,
       revenue_account_id, cost_center_id
FROM sls_sales_invoice_lines
WHERE sales_invoice_id = @sales_invoice_id
ORDER BY line_no;

-- name: LockSalesInvoice :one
SELECT status, version, journal_entry_id
FROM sls_sales_invoices
WHERE id = @id
FOR UPDATE;

-- name: UpdateSalesInvoice :execrows
UPDATE sls_sales_invoices SET
    customer_id        = @customer_id,
    invoice_date       = @invoice_date,
    due_date           = @due_date,
    customer_reference = sqlc.narg(customer_reference),
    notes              = sqlc.narg(notes),
    subtotal           = (sqlc.arg(subtotal)::text)::numeric,
    total_dpp          = (sqlc.arg(total_dpp)::text)::numeric,
    total_ppn          = (sqlc.arg(total_ppn)::text)::numeric,
    total              = (sqlc.arg(total)::text)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteSalesInvoiceLines :exec
-- Lines may only be deleted while their invoice is a DRAFT (ADR 0003).
DELETE FROM sls_sales_invoice_lines l
USING sls_sales_invoices i
WHERE l.sales_invoice_id = i.id AND i.id = @sales_invoice_id AND i.status = 'DRAFT';

-- name: DeleteSalesInvoice :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM sls_sales_invoices
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListSalesInvoices :many
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code, c.name AS customer_name,
       i.invoice_date, i.due_date, i.currency_code, i.total::text AS total
FROM sls_sales_invoices i
JOIN sls_customers c ON c.id = i.customer_id
WHERE (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date)
ORDER BY i.invoice_date DESC, i.created_at DESC, i.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountSalesInvoices :one
SELECT count(*)
FROM sls_sales_invoices i
WHERE (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date);

-- name: CopyRevenueAccountsToInvoiceLines :exec
-- Every line takes its Item's Revenue Account again, as on every save of a draft.
UPDATE sls_sales_invoice_lines l
SET revenue_account_id = s.revenue_account_id
FROM sls_item_sales_settings s
WHERE l.item_id = s.item_id AND l.sales_invoice_id = @sales_invoice_id;

-- name: FreezeBilledCustomer :exec
-- The Customer is frozen on a DRAFT being submitted as it is now (GLOSSARY: Sales Invoice); the
-- submit's status write follows in the same transaction.
UPDATE sls_sales_invoices SET
    customer_name    = sqlc.arg(customer_name)::text,
    customer_npwp    = sqlc.narg(customer_npwp),
    customer_nitku   = sqlc.narg(customer_nitku),
    customer_address = sqlc.arg(customer_address)::text
WHERE id = @id AND status = 'DRAFT';

-- name: SubmitSalesInvoice :execrows
UPDATE sls_sales_invoices SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnSalesInvoiceToDraft :execrows
-- The frozen Customer is dropped and taken again on the next submit.
UPDATE sls_sales_invoices SET
    status               = 'DRAFT',
    customer_name        = NULL,
    customer_npwp        = NULL,
    customer_nitku       = NULL,
    customer_address     = NULL,
    submitted_at         = NULL,
    submitted_by_user_id = NULL,
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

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
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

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
WHERE id = @id AND version = @version AND status = 'POSTED';

-- name: CountSubmittedSalesInvoices :one
-- A SUBMITTED invoice waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM sls_sales_invoices
WHERE status = 'SUBMITTED' AND invoice_date BETWEEN @from_date AND @to_date;
