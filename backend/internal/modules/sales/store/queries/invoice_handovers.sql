-- name: ListHandoverInvoiceCandidates :many
-- The invoices named, held as they are until tx ends so none is voided while it is being listed,
-- each with the handover that already has it, if any.
SELECT i.id, i.kind, i.customer_id, i.status, i.number, i.draft_code, i.invoice_date, h.number AS handover_number
FROM sls_sales_invoices i
LEFT JOIN sls_invoice_handover_invoices l ON l.sales_invoice_id = i.id AND NOT l.released
LEFT JOIN sls_invoice_handovers h ON h.id = l.handover_id
WHERE i.id = ANY (@ids::uuid[]) AND i.kind = ANY (@kinds::text[])
ORDER BY i.id
FOR SHARE OF i;

-- name: GetHandoverCustomer :one
SELECT name, billing_address FROM sls_customers WHERE id = @id FOR SHARE;

-- name: InsertInvoiceHandover :one
INSERT INTO sls_invoice_handovers (number, customer_id, customer_name, billing_address, handover_date,
                                   enclosures, other_enclosures, notes, created_at, created_by_user_id,
                                   updated_at, updated_by_user_id)
VALUES (@number, @customer_id, @customer_name, @billing_address, @handover_date, @enclosures::text[],
        sqlc.narg(other_enclosures), sqlc.narg(notes), @now, @by, @now, @by)
RETURNING id;

-- name: InsertInvoiceHandoverInvoice :exec
INSERT INTO sls_invoice_handover_invoices (handover_id, line_no, sales_invoice_id)
VALUES (@handover_id, @line_no, @sales_invoice_id);

-- name: GetInvoiceHandover :one
SELECT h.id, h.number, h.status, h.customer_id, c.code AS customer_code, h.customer_name, h.billing_address,
       h.handover_date, h.enclosures, h.other_enclosures, h.notes, h.recipient_name, h.received_date,
       h.receipt_recorded_at, h.receipt_recorded_by_user_id, h.cancel_reason, h.cancelled_at,
       h.cancelled_by_user_id, h.version, h.created_at, h.created_by_user_id
FROM sls_invoice_handovers h
JOIN sls_customers c ON c.id = h.customer_id
WHERE h.id = @id;

-- name: ListInvoiceHandoverInvoices :many
SELECT i.id, i.kind, i.number, i.draft_code, i.status, i.invoice_date, i.due_date, i.tax_invoice_number,
       i.net_total AS total, i.currency_code
FROM sls_invoice_handover_invoices l
JOIN sls_sales_invoices i ON i.id = l.sales_invoice_id
WHERE l.handover_id = @handover_id
ORDER BY l.line_no;

-- name: LockInvoiceHandover :one
SELECT status, version, handover_date FROM sls_invoice_handovers WHERE id = @id FOR UPDATE;

-- name: RecordInvoiceHandoverReceipt :exec
UPDATE sls_invoice_handovers SET
    updated_at                  = @now,
    updated_by_user_id          = @by,
    status                      = 'RECEIVED',
    recipient_name              = @recipient_name,
    received_date               = @received_date,
    receipt_recorded_at         = @now,
    receipt_recorded_by_user_id = @by,
    version                     = version + 1
WHERE id = @id;

-- name: CancelInvoiceHandover :exec
UPDATE sls_invoice_handovers SET
    updated_at           = @now,
    updated_by_user_id   = @by,
    status               = 'CANCELLED',
    cancel_reason        = @reason,
    cancelled_at         = @now,
    cancelled_by_user_id = @by,
    version              = version + 1
WHERE id = @id;

-- name: ReleaseInvoiceHandoverInvoices :exec
UPDATE sls_invoice_handover_invoices SET released = true WHERE handover_id = @handover_id;

-- name: ListInvoiceHandovers :many
-- The filters are those of SummarizeInvoiceHandovers: change both.
SELECT h.id, h.number, h.status, h.customer_id, h.customer_code, h.customer_name, h.handover_date,
       h.received_date, h.recipient_name, h.total, h.currency_code
FROM sls_invoice_handover_list h
WHERE (sqlc.narg(status)::text IS NULL OR h.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR h.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR h.handover_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR h.handover_date <= sqlc.narg(date_to)::date)
  AND (sqlc.narg(sales_invoice_id)::uuid IS NULL OR EXISTS (
      SELECT 1 FROM sls_invoice_handover_invoices l
      WHERE l.handover_id = h.id AND l.sales_invoice_id = sqlc.narg(sales_invoice_id)::uuid))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR h.search_text ILIKE sqlc.narg(search_pattern)::text
       OR h.total = sqlc.narg(search_amount)::numeric)
  AND (sqlc.arg(queue)::text <> 'AWAITING' OR h.status = 'AWAITING')
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN h.number END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN h.number END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'customer' THEN lower(h.customer_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-customer' THEN lower(h.customer_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN h.handover_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN h.total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN h.total END DESC,
    h.handover_date DESC, h.created_at DESC, h.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeInvoiceHandovers :one
-- The handovers in each queue, and what those of the queue shown that are not Dibatalkan add up to, on
-- every page. The filters are those of ListInvoiceHandovers: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE h.status = 'AWAITING') AS awaiting_count,
       count(*) FILTER (WHERE h.status <> 'CANCELLED'
                          AND (sqlc.arg(queue)::text <> 'AWAITING' OR h.status = 'AWAITING')) AS counted,
       COALESCE(sum(h.total) FILTER (WHERE h.status <> 'CANCELLED'
                          AND (sqlc.arg(queue)::text <> 'AWAITING' OR h.status = 'AWAITING')), 0)::numeric
           AS counted_total
FROM sls_invoice_handover_list h
WHERE (sqlc.narg(status)::text IS NULL OR h.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR h.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR h.handover_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR h.handover_date <= sqlc.narg(date_to)::date)
  AND (sqlc.narg(sales_invoice_id)::uuid IS NULL OR EXISTS (
      SELECT 1 FROM sls_invoice_handover_invoices l
      WHERE l.handover_id = h.id AND l.sales_invoice_id = sqlc.narg(sales_invoice_id)::uuid))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR h.search_text ILIKE sqlc.narg(search_pattern)::text
       OR h.total = sqlc.narg(search_amount)::numeric);

-- name: ListHandoverCustomerRefs :many
-- Every Customer, active or not, with a posted invoice or Uang Muka no handover has: one made
-- inactive can still be handed what it was billed.
SELECT c.id, c.code, c.name
FROM sls_customers c
WHERE EXISTS (
    SELECT 1 FROM sls_sales_invoices i
    WHERE i.customer_id = c.id AND i.status = 'POSTED' AND i.kind = ANY (@kinds::text[])
      AND NOT EXISTS (SELECT 1 FROM sls_invoice_handover_invoices l WHERE l.sales_invoice_id = i.id AND NOT l.released))
ORDER BY lower(c.code);

-- name: ListHandoverOpenInvoices :many
SELECT i.id, i.kind, i.number, i.draft_code, i.status, i.invoice_date, i.due_date, i.tax_invoice_number,
       i.net_total AS total, i.currency_code
FROM sls_sales_invoices i
WHERE i.customer_id = @customer_id AND i.status = 'POSTED' AND i.kind = ANY (@kinds::text[])
  AND NOT EXISTS (SELECT 1 FROM sls_invoice_handover_invoices l WHERE l.sales_invoice_id = i.id AND NOT l.released)
ORDER BY i.invoice_date, i.number;

-- name: ListHandoverFilterCustomerRefs :many
SELECT c.id, c.code, c.name
FROM sls_customers c
WHERE EXISTS (SELECT 1 FROM sls_invoice_handovers h WHERE h.customer_id = c.id)
ORDER BY lower(c.code);
