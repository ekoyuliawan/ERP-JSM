-- A Faktur Penjualan and a Uang Muka Pelanggan share these tables, told apart by kind (ADR 0023): every
-- query on a header names the kind, and lines are reached only through a header read that way.

-- name: NextSalesInvoiceDraftNumber :one
SELECT nextval('sls_sales_invoice_draft_seq')::bigint;

-- name: NextCustomerDepositDraftNumber :one
SELECT nextval('sls_customer_deposit_draft_seq')::bigint;

-- name: InsertSalesInvoice :one
INSERT INTO sls_sales_invoices (kind, draft_code, customer_id, invoice_date, due_date, customer_reference, notes,
                                subject, service_period_from, service_period_to, currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total,
                                ppn_collected_by_customer, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@kind, @draft_code, @customer_id, @invoice_date, @due_date, sqlc.narg(customer_reference), sqlc.narg(notes),
        sqlc.narg(subject), sqlc.narg(service_period_from)::date, sqlc.narg(service_period_to)::date,
        @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(subtotal)::numeric, sqlc.arg(total_dpp)::numeric,
        sqlc.arg(total_ppn)::numeric, sqlc.arg(total)::numeric,
        @ppn_collected_by_customer, @now, @by, @now, @by)
RETURNING id;

-- name: InsertSalesInvoiceLine :exec
INSERT INTO sls_sales_invoice_lines (sales_invoice_id, line_no, item_id, description, quantity, unit, unit_price,
                                     amount, tax_code_id, dpp_amount, ppn_amount, revenue_account_id, cost_center_id)
VALUES (@sales_invoice_id, @line_no, sqlc.narg(item_id), sqlc.narg(description), sqlc.narg(quantity)::numeric, @unit,
        sqlc.narg(unit_price)::numeric, sqlc.narg(amount)::numeric, sqlc.narg(tax_code_id),
        sqlc.narg(dpp_amount)::numeric, sqlc.narg(ppn_amount)::numeric,
        sqlc.narg(revenue_account_id), sqlc.narg(cost_center_id));

-- name: GetSalesInvoice :one
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, c.code AS customer_code, c.name AS customer_name, c.withholds_pph23 AS customer_withholds_pph23,
       i.invoice_date, i.due_date, i.customer_reference, i.notes,
       i.subject, i.service_period_from, i.service_period_to, i.currency_code,
       i.exchange_rate, i.subtotal, i.total_dpp, i.total_ppn, i.total, i.total_deposit, i.total_deposit_ppn,
       i.total_deposit_pph23, i.net_total, i.ppn_collected_by_customer, i.version,
       i.customer_vat_collector AS billed_vat_collector, c.vat_collector AS current_vat_collector,
       i.created_at, i.created_by_user_id, i.updated_at, i.updated_by_user_id,
       i.customer_name AS billed_name, i.customer_npwp AS billed_npwp, i.customer_nitku AS billed_nitku,
       i.customer_address AS billed_address,
       i.term_net_days, i.term_discount_percent, i.term_discount_days,
       i.submitted_at, i.submitted_by_user_id, i.approved_at, i.approved_by_user_id,
       i.posted_at, i.posted_by_user_id, i.journal_entry_id,
       i.voided_at, i.voided_by_user_id, i.void_date, i.void_reason, i.reversal_journal_entry_id,
       i.returned_at, i.returned_by_user_id, i.return_reason,
       i.tax_invoice_number, i.tax_invoice_date, i.tax_invoice_first_date, i.tax_invoice_recorded_at,
       i.tax_invoice_recorded_by_user_id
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
SELECT il.sales_invoice_id, COALESCE(il.amount, 0)::numeric AS amount, il.tax_code_id,
       COALESCE((SELECT sum(l.amount)
                 FROM sls_credit_note_lines l
                 JOIN sls_credit_notes n ON n.id = l.credit_note_id
                 WHERE n.status = 'POSTED' AND l.sales_invoice_line_id = il.id), 0)::numeric AS cancelled
FROM sls_sales_invoice_lines il
WHERE il.sales_invoice_id = ANY(@sales_invoice_ids::uuid[]) AND il.tax_code_id IS NOT NULL AND il.amount IS NOT NULL;

-- name: LockSalesInvoice :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at, tax_invoice_number, tax_invoice_first_date,
       ppn_collected_by_customer, coalesce(customer_vat_collector, 'NONE')::text AS vat_collector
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
    subject            = sqlc.narg(subject),
    service_period_from = sqlc.narg(service_period_from)::date,
    service_period_to  = sqlc.narg(service_period_to)::date,
    subtotal           = sqlc.arg(subtotal)::numeric,
    total_dpp          = sqlc.arg(total_dpp)::numeric,
    total_ppn          = sqlc.arg(total_ppn)::numeric,
    total              = sqlc.arg(total)::numeric,
    ppn_collected_by_customer = @ppn_collected_by_customer,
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
-- The filters are those of SummarizeSalesInvoices, and its queues those counted there: change both.
SELECT i.id, i.draft_code, i.number, i.status, i.customer_id, i.customer_code, i.customer_name,
       i.invoice_date, i.due_date, i.currency_code, i.total, i.tax_invoice_number, i.awaiting_tax_invoice,
       i.outstanding, i.settled, i.provisional,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM sls_sales_invoices back
               WHERE back.id = i.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM sls_sales_invoices signed
               WHERE signed.id = i.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM sls_invoice_list i
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND i.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_sales_invoices w WHERE w.id = i.id
) approval
WHERE i.kind = @kind
  AND (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps invoices with one recorded; false keeps only those that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND i.awaiting_tax_invoice))
  -- Pelunasan keeps POSTED invoices only.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (i.status = 'POSTED' AND i.settlement_status = sqlc.narg(settlement_status)::text))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR i.search_text ILIKE sqlc.narg(search_pattern)::text
       OR i.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_sales_invoices own WHERE own.id = i.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'OPEN' THEN i.status = 'POSTED' AND i.outstanding > 0
          WHEN 'OVERDUE' THEN i.status = 'POSTED' AND i.outstanding > 0 AND i.due_date < sqlc.arg(today)::date
          WHEN 'SUBMITTED' THEN i.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          WHEN 'NO_TAX_INVOICE' THEN i.awaiting_tax_invoice
          ELSE true
      END
-- Each way of sorting is a pair of keys of which the others are all null; equal ones keep the default
-- order, newest first. What has no Sisa stands last either way.
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN i.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN i.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'customer' THEN lower(i.customer_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-customer' THEN lower(i.customer_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN i.invoice_date END,
    CASE WHEN sqlc.arg(sort)::text = 'due_date' THEN i.due_date END,
    CASE WHEN sqlc.arg(sort)::text = '-due_date' THEN i.due_date END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN i.total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN i.total END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'outstanding' AND i.status = 'POSTED' THEN i.outstanding END ASC NULLS LAST,
    CASE WHEN sqlc.arg(sort)::text = '-outstanding' AND i.status = 'POSTED' THEN i.outstanding END DESC NULLS LAST,
    i.invoice_date DESC, i.created_at DESC, i.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeSalesInvoices :one
-- The documents in each queue of the list, and the posted ones of the queue shown added up, on every
-- page. The filters are those of ListSalesInvoices: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE i.status = 'POSTED' AND i.outstanding > 0) AS open_count,
       count(*) FILTER (WHERE i.status = 'POSTED' AND i.outstanding > 0 AND i.due_date < sqlc.arg(today)::date)
           AS overdue_count,
       count(*) FILTER (WHERE i.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE i.awaiting_tax_invoice) AS no_tax_invoice_count,
       count(*) FILTER (WHERE i.status = 'POSTED' AND q.shown) AS posted_count,
       COALESCE(sum(i.total) FILTER (WHERE i.status = 'POSTED' AND q.shown), 0)::numeric AS posted_total,
       COALESCE(sum(i.outstanding) FILTER (WHERE i.status = 'POSTED' AND q.shown), 0)::numeric AS posted_outstanding
FROM sls_invoice_list i
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND i.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_sales_invoices w WHERE w.id = i.id
) approval
CROSS JOIN LATERAL (
    SELECT (CASE sqlc.arg(queue)::text
                WHEN 'OPEN' THEN i.status = 'POSTED' AND i.outstanding > 0
                WHEN 'OVERDUE' THEN i.status = 'POSTED' AND i.outstanding > 0 AND i.due_date < sqlc.arg(today)::date
                WHEN 'SUBMITTED' THEN i.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
                WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
                WHEN 'NO_TAX_INVOICE' THEN i.awaiting_tax_invoice
                ELSE true
            END)::boolean AS shown
) q
WHERE i.kind = @kind
  AND (sqlc.narg(customer_id)::uuid IS NULL OR i.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR i.status = sqlc.narg(status)::text)
  AND (sqlc.narg(invoice_date_from)::date IS NULL OR i.invoice_date >= sqlc.narg(invoice_date_from)::date)
  AND (sqlc.narg(invoice_date_to)::date IS NULL OR i.invoice_date <= sqlc.narg(invoice_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR i.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR i.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps invoices with one recorded; false keeps only those that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND i.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND i.awaiting_tax_invoice))
  -- Pelunasan keeps POSTED invoices only.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (i.status = 'POSTED' AND i.settlement_status = sqlc.narg(settlement_status)::text))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR i.search_text ILIKE sqlc.narg(search_pattern)::text
       OR i.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_sales_invoices own WHERE own.id = i.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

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
    customer_vat_collector = sqlc.arg(customer_vat_collector)::text,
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

-- name: ApproveSalesInvoice :execrows
UPDATE sls_sales_invoices SET
    approved_at          = sqlc.arg(now)::timestamptz,
    approved_by_user_id  = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'SUBMITTED';

-- name: ReturnSalesInvoiceToDraft :execrows
-- The frozen Customer and Payment Term are dropped and taken again on the next submit.
UPDATE sls_sales_invoices SET
    status               = 'DRAFT',
    customer_name        = NULL,
    customer_npwp        = NULL,
    customer_nitku       = NULL,
    customer_address     = NULL,
    customer_vat_collector = NULL,
    term_id              = NULL,
    term_net_days        = NULL,
    term_discount_percent = NULL,
    term_discount_days   = NULL,
    submitted_at         = NULL,
    submitted_by_user_id = NULL,
    approved_at          = NULL,
    approved_by_user_id  = NULL,
    returned_at          = sqlc.arg(now)::timestamptz,
    returned_by_user_id  = sqlc.arg(by)::uuid,
    return_reason        = sqlc.narg(return_reason),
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

-- name: CountSalesInvoicesDated :one
-- What closing a Fiscal Period asks about: those in one status dated in it.
SELECT count(*)
FROM sls_sales_invoices
WHERE kind = @kind AND status = @status AND invoice_date BETWEEN @from_date AND @to_date;

-- name: CountInvoicesAwaitingTaxInvoice :one
-- What closing a Fiscal Period warns of, by the list's own definition of a Faktur Pajak still due.
SELECT count(*)
FROM sls_invoice_list
WHERE kind = @kind AND awaiting_tax_invoice AND invoice_date BETWEEN @from_date AND @to_date;

-- name: RecordTaxInvoice :execrows
-- The Faktur Pajak is a tax note: the invoice's version, trail and Document Status stay as they are.
UPDATE sls_sales_invoices SET
    tax_invoice_number              = sqlc.arg(number)::text,
    tax_invoice_date                = sqlc.arg(date)::date,
    tax_invoice_first_date          = sqlc.arg(first_date)::date,
    tax_invoice_recorded_at         = sqlc.arg(now)::timestamptz,
    tax_invoice_recorded_by_user_id = sqlc.arg(by)::uuid
WHERE id = @id AND kind = @kind AND status = 'POSTED';

-- name: SetCustomerDepositAccount :exec
-- The Account a Uang Muka Pelanggan credited when posted, which a deduction of it debits even after
-- SALES_DEPOSIT is remapped.
UPDATE sls_sales_invoices SET deposit_account_id = sqlc.arg(deposit_account_id)::uuid
WHERE id = @id AND kind = 'CUSTOMER_DEPOSIT';

-- name: ListLastPriceLines :many
-- For each Item and unit ever billed to the Customer, the lines of the latest POSTED Faktur Penjualan that
-- bills it (latest invoice date, then latest Posting), in line order (GLOSSARY: Last Price).
WITH billed AS (
    SELECT l.item_id, l.unit, COALESCE(l.unit_price, 0)::numeric AS unit_price, l.line_no, i.id AS invoice_id, i.number, i.invoice_date,
           rank() OVER (PARTITION BY l.item_id, l.unit
                        ORDER BY i.invoice_date DESC, i.posted_at DESC, i.id DESC) AS recency
    FROM sls_sales_invoices i
    JOIN sls_sales_invoice_lines l ON l.sales_invoice_id = i.id
    WHERE i.kind = 'SALES_INVOICE' AND i.status = 'POSTED' AND i.customer_id = @customer_id
      AND l.item_id IS NOT NULL
)
SELECT item_id::uuid AS item_id, unit, unit_price, invoice_id, number::text AS number, invoice_date
FROM billed
WHERE recency = 1
ORDER BY item_id, unit, line_no;

-- name: ListLatestPostedReferences :many
-- The No. PO of the Customer's latest POSTED Faktur Penjualan, newest first.
SELECT customer_reference
FROM sls_sales_invoices
WHERE kind = 'SALES_INVOICE' AND status = 'POSTED' AND customer_id = @customer_id
ORDER BY invoice_date DESC, posted_at DESC, id DESC
LIMIT sqlc.arg(latest)::integer;

-- name: ListInvoicesWithReference :many
-- The other Faktur Penjualan of the Customer, billed or waiting to be, that name the same No. PO.
SELECT id, draft_code, number, invoice_date, total
FROM sls_sales_invoices
WHERE kind = 'SALES_INVOICE' AND status IN ('SUBMITTED', 'POSTED') AND customer_id = @customer_id
  AND id <> @id AND lower(customer_reference) = lower(sqlc.arg(customer_reference)::text)
ORDER BY invoice_date DESC, created_at DESC, id DESC;
