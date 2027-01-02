-- name: NextCreditNoteDraftNumber :one
SELECT nextval('sls_credit_note_draft_seq')::bigint;

-- name: InsertCreditNote :one
INSERT INTO sls_credit_notes (draft_code, sales_invoice_id, customer_id, ppn_collected_by_customer, document_date, reason, buyer_note_number,
                              buyer_note_date, notes, currency_code, exchange_rate, subtotal, total_dpp, total_ppn,
                              total, created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@draft_code, @sales_invoice_id, @customer_id, @ppn_collected_by_customer, @document_date, @reason, sqlc.narg(buyer_note_number),
        sqlc.narg(buyer_note_date), sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(subtotal)::numeric, sqlc.arg(total_dpp)::numeric, sqlc.arg(total_ppn)::numeric,
        sqlc.arg(total)::numeric, @now, @by, @now, @by)
RETURNING id;

-- name: InsertCreditNoteLine :exec
INSERT INTO sls_credit_note_lines (credit_note_id, line_no, sales_invoice_line_id, amount, dpp_amount, ppn_amount)
VALUES (@credit_note_id, @line_no, @sales_invoice_line_id, sqlc.narg(amount)::numeric,
        sqlc.narg(dpp_amount)::numeric, sqlc.narg(ppn_amount)::numeric);

-- name: GetCreditNote :one
SELECT n.id, n.draft_code, n.number, n.status, n.sales_invoice_id, i.number AS invoice_number, i.invoice_date,
       i.customer_name AS billed_name, n.customer_id, c.code AS customer_code, c.name AS customer_name,
       n.document_date, n.reason, n.buyer_note_number, n.buyer_note_date, n.notes, n.currency_code, n.exchange_rate,
       n.subtotal, n.total_dpp, n.total_ppn, n.total, n.ppn_collected_by_customer, n.net_total, n.invoice_reduction, n.credit_amount, n.pph23_correction, n.version, i.total_ppn AS invoice_total_ppn, i.tax_invoice_number, coalesce(i.customer_vat_collector, 'NONE')::text AS invoice_vat_collector,
       n.created_at, n.created_by_user_id, n.updated_at, n.updated_by_user_id,
       n.submitted_at, n.submitted_by_user_id, n.posted_at, n.posted_by_user_id, n.journal_entry_id,
       n.voided_at, n.voided_by_user_id, n.void_date, n.void_reason, n.reversal_journal_entry_id,
       n.returned_at, n.returned_by_user_id, n.return_reason,
       n.approved_at, n.approved_by_user_id
FROM sls_credit_notes n
JOIN sls_sales_invoices i ON i.id = n.sales_invoice_id
JOIN sls_customers c ON c.id = n.customer_id
WHERE n.id = @id;

-- name: ListCreditNoteLines :many
-- Each line with the invoice line it cancels: what the invoice line says of its Item, value, Tax Code,
-- Revenue Account and Cost Center is what the Credit Note line posts to.
SELECT l.line_no, l.sales_invoice_line_id, l.amount, l.dpp_amount, l.ppn_amount,
       il.line_no AS invoice_line_no, il.item_id, COALESCE(il.description, '')::text AS description,
       COALESCE(il.amount, 0)::numeric AS invoice_line_amount, il.tax_code_id,
       il.revenue_account_id, il.cost_center_id
FROM sls_credit_note_lines l
JOIN sls_sales_invoice_lines il ON il.id = l.sales_invoice_line_id
WHERE l.credit_note_id = @credit_note_id
ORDER BY l.line_no;

-- name: LockCreditNote :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at
FROM sls_credit_notes
WHERE id = @id
FOR UPDATE;

-- name: UpdateCreditNote :execrows
UPDATE sls_credit_notes SET
    sales_invoice_id   = @sales_invoice_id,
    customer_id        = @customer_id,
    ppn_collected_by_customer = @ppn_collected_by_customer,
    document_date      = @document_date,
    reason             = @reason,
    buyer_note_number  = sqlc.narg(buyer_note_number),
    buyer_note_date    = sqlc.narg(buyer_note_date),
    notes              = sqlc.narg(notes),
    subtotal           = sqlc.arg(subtotal)::numeric,
    total_dpp          = sqlc.arg(total_dpp)::numeric,
    total_ppn          = sqlc.arg(total_ppn)::numeric,
    total              = sqlc.arg(total)::numeric,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: AllocateCreditNote :exec
-- The posting effect: what the Credit Note took off its invoice, what exceeded it (the Kredit Pelanggan) and the
-- PPh 23 it corrected, which together are its net_total.
UPDATE sls_credit_notes SET invoice_reduction = sqlc.arg(invoice_reduction)::numeric, credit_amount = sqlc.arg(credit_amount)::numeric,
    pph23_correction = sqlc.arg(pph23_correction)::numeric,
    pph23_deposit_correction = sqlc.arg(pph23_deposit_correction)::numeric
WHERE id = @id;

-- name: SetCreditNoteLineTax :exec
-- Posting works each line's DPP Nilai Lain and PPN out again from what is left of its invoice line by then.
UPDATE sls_credit_note_lines SET dpp_amount = sqlc.arg(dpp_amount)::numeric, ppn_amount = sqlc.arg(ppn_amount)::numeric
WHERE credit_note_id = @credit_note_id AND line_no = @line_no;

-- name: SetCreditNoteTaxTotals :exec
UPDATE sls_credit_notes SET total_dpp = sqlc.arg(total_dpp)::numeric, total_ppn = sqlc.arg(total_ppn)::numeric,
    total = sqlc.arg(total)::numeric
WHERE id = @id;

-- name: DeleteCreditNoteLines :exec
-- Lines may only be deleted while their Credit Note is a DRAFT (ADR 0003).
DELETE FROM sls_credit_note_lines l
USING sls_credit_notes n
WHERE l.credit_note_id = n.id AND n.id = @credit_note_id AND n.status = 'DRAFT';

-- name: DeleteCreditNote :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM sls_credit_notes
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCreditNotes :many
-- The filters are those of SummarizeCreditNotes: change both.
SELECT n.id, n.draft_code, n.number, n.status, n.sales_invoice_id, n.invoice_number,
       n.customer_id, n.customer_code, n.customer_name, n.document_date, n.currency_code, n.total, n.provisional,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM sls_credit_notes back
               WHERE back.id = n.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM sls_credit_notes signed
               WHERE signed.id = n.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM sls_credit_note_list n
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND n.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_credit_notes w WHERE w.id = n.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR n.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR n.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR n.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR n.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR n.search_text ILIKE sqlc.narg(search_pattern)::text
       OR n.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_credit_notes own WHERE own.id = n.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'SUBMITTED' THEN n.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          ELSE true
      END
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN n.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN n.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'customer' THEN lower(n.customer_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-customer' THEN lower(n.customer_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN n.document_date END,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN n.total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN n.total END DESC,
    n.document_date DESC, n.created_at DESC, n.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeCreditNotes :one
-- The documents in each queue, and the Total of the posted ones of the queue shown, on every page. The
-- filters are those of ListCreditNotes: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE n.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE n.status = 'POSTED' AND sqlc.arg(queue)::text = '') AS posted_count,
       COALESCE(sum(n.total) FILTER (WHERE n.status = 'POSTED' AND sqlc.arg(queue)::text = ''), 0)::numeric
           AS posted_total
FROM sls_credit_note_list n
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND n.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM sls_credit_notes w WHERE w.id = n.id
) approval
WHERE (sqlc.narg(status)::text IS NULL OR n.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR n.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR n.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR n.document_date <= sqlc.narg(date_to)::date)
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR n.search_text ILIKE sqlc.narg(search_pattern)::text
       OR n.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM sls_credit_notes own WHERE own.id = n.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: SubmitCreditNote :execrows
UPDATE sls_credit_notes SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnCreditNoteToDraft :execrows
UPDATE sls_credit_notes SET
    status               = 'DRAFT',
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
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: ApproveCreditNote :execrows
UPDATE sls_credit_notes SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostCreditNote :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE sls_credit_notes SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCreditNote :execrows
-- The Credit Note keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE sls_credit_notes SET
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

-- name: CountCreditNotesDated :one
-- What closing a Fiscal Period asks about: those in one status dated in it.
SELECT count(*)
FROM sls_credit_notes
WHERE status = @status AND document_date BETWEEN @from_date AND @to_date;

-- name: ListInvoiceLinesToCancel :many
-- The lines of a Sales Invoice with what POSTED Credit Notes other than excluded_credit_note_id already
-- cancelled of each: its value less that is what is left to cancel. dpp_left and ppn_left are its DPP Nilai Lain
-- and PPN less what those reversed. Ordered by line number.
SELECT il.id, il.sales_invoice_id, il.line_no, il.item_id, COALESCE(il.description, '')::text AS description,
       COALESCE(il.amount, 0)::numeric AS amount, il.tax_code_id,
       il.revenue_account_id, il.cost_center_id,
       COALESCE((SELECT sum(l.amount)
                 FROM sls_credit_note_lines l
                 JOIN sls_credit_notes n ON n.id = l.credit_note_id
                 WHERE n.status = 'POSTED' AND n.id <> @excluded_credit_note_id AND l.sales_invoice_line_id = il.id), 0)::numeric AS cancelled,
       (COALESCE(il.dpp_amount, 0) - COALESCE((SELECT sum(l.dpp_amount)
                 FROM sls_credit_note_lines l
                 JOIN sls_credit_notes n ON n.id = l.credit_note_id
                 WHERE n.status = 'POSTED' AND n.id <> @excluded_credit_note_id AND l.sales_invoice_line_id = il.id), 0))::numeric AS dpp_left,
       (COALESCE(il.ppn_amount, 0) - COALESCE((SELECT sum(l.ppn_amount)
                 FROM sls_credit_note_lines l
                 JOIN sls_credit_notes n ON n.id = l.credit_note_id
                 WHERE n.status = 'POSTED' AND n.id <> @excluded_credit_note_id AND l.sales_invoice_line_id = il.id), 0))::numeric AS ppn_left
FROM sls_sales_invoice_lines il
WHERE il.sales_invoice_id = @sales_invoice_id
ORDER BY il.line_no;

-- name: LockSalesInvoiceLinesToCancel :exec
-- The lines of a Sales Invoice, in id order, held until the transaction ends so that no other Credit Note
-- posts against them meanwhile. FOR NO KEY UPDATE conflicts with itself but not with the FOR KEY SHARE that
-- saving another draft naming a line takes.
SELECT id
FROM sls_sales_invoice_lines
WHERE sales_invoice_id = @sales_invoice_id
ORDER BY id
FOR NO KEY UPDATE;

-- name: ListPostedCreditNoteNumbersOfSalesInvoice :many
-- The numbers of the POSTED Credit Notes that cancelled part of a Sales Invoice.
SELECT n.number::text AS number
FROM sls_credit_notes n
WHERE n.status = 'POSTED' AND n.sales_invoice_id = @sales_invoice_id
ORDER BY n.number;

-- name: ListCancellableInvoices :many
-- The POSTED Sales Invoices with value left to cancel, paid or not, newest first: the ones a Credit Note may
-- name.
SELECT * FROM (
    SELECT i.id, i.number::text AS number, i.invoice_date, i.customer_id, c.code AS customer_code, c.name AS customer_name, i.total, i.total_ppn, i.ppn_collected_by_customer, i.tax_invoice_number,
           (i.net_total - COALESCE((SELECT sum(r.amount) FROM sls_invoice_reductions r
                                WHERE r.invoice_id = i.id AND r.void_date IS NULL), 0))::numeric AS outstanding,
           (COALESCE((SELECT sum(a.pph23_withheld)
                      FROM sls_customer_payment_allocations a
                      JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                      WHERE p.status = 'POSTED' AND a.sales_invoice_id = i.id), 0)
            - COALESCE((SELECT sum(n.pph23_correction - n.pph23_deposit_correction) FROM sls_credit_notes n
                        WHERE n.status = 'POSTED' AND n.sales_invoice_id = i.id), 0))::numeric AS pph23_withheld_left
    FROM sls_sales_invoices i
    JOIN sls_customers c ON c.id = i.customer_id
    WHERE i.status = 'POSTED' AND i.kind = 'SALES_INVOICE'
      AND EXISTS (SELECT 1 FROM sls_sales_invoice_lines il
                    WHERE il.sales_invoice_id = i.id
                      AND il.amount > COALESCE((SELECT sum(l.amount)
                                                FROM sls_credit_note_lines l
                                                JOIN sls_credit_notes n ON n.id = l.credit_note_id
                                                WHERE n.status = 'POSTED' AND l.sales_invoice_line_id = il.id), 0))
) cancellable
ORDER BY invoice_date DESC, number DESC, id;

-- name: PPh23WithheldLeftOfSalesInvoice :one
-- What Customers withheld of PPh 23 on a Sales Invoice in POSTED payments (withheld), and that less what POSTED Credit
-- Notes already corrected of it (withheld_left). What they corrected of its deducted Uang Muka Pelanggan is left out. A Void check leaves out the payment
-- or the Credit Note it voids, to read both as they stand without it. Read under the invoice's lock, as every payment
-- and Credit Note over it takes it.
SELECT w.withheld::numeric AS withheld,
       (w.withheld - COALESCE((SELECT sum(n.pph23_correction - n.pph23_deposit_correction) FROM sls_credit_notes n
                               WHERE n.status = 'POSTED' AND n.sales_invoice_id = sqlc.arg(sales_invoice_id)::uuid
                                 AND n.id <> sqlc.arg(excluded_credit_note_id)::uuid), 0))::numeric AS withheld_left
FROM (SELECT COALESCE((SELECT sum(a.pph23_withheld)
                       FROM sls_customer_payment_allocations a
                       JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                       WHERE p.status = 'POSTED' AND a.sales_invoice_id = sqlc.arg(sales_invoice_id)::uuid
                         AND p.id <> sqlc.arg(excluded_payment_id)::uuid), 0)::numeric AS withheld) w;

-- name: ListCorrectingCreditNotesOfSalesInvoice :many
-- The POSTED Credit Notes, other than excluded_credit_note_id, that corrected PPh 23 on a Sales Invoice, each with
-- whether the payment drawing_payment_id drew its Customer Credit.
SELECT n.id, n.number::text AS number,
       EXISTS (SELECT 1 FROM sls_customer_credit_uses u
               WHERE u.source_credit_note_id = n.id AND u.user_payment_id = @drawing_payment_id::uuid) AS credit_drawn
FROM sls_credit_notes n
WHERE n.status = 'POSTED' AND n.sales_invoice_id = @sales_invoice_id AND n.pph23_correction > 0
  AND n.id <> @excluded_credit_note_id
ORDER BY n.number;

-- name: ListDepositPPh23OfSalesInvoices :many
-- The Estimated PPh 23 each Sales Invoice took of each Uang Muka Pelanggan it deducts, the most a Credit Note over it
-- may correct of the PPh 23 withheld on that deposit, and what the POSTED invoices posted before it took of the same
-- deposit: their part of what was withheld comes first.
SELECT d.sales_invoice_id, d.customer_deposit_id, d.pph23_amount,
       COALESCE((
           SELECT sum(e.pph23_amount)
           FROM sls_sales_invoice_deposits e
           JOIN sls_sales_invoices o ON o.id = e.sales_invoice_id
           WHERE e.customer_deposit_id = d.customer_deposit_id AND o.status = 'POSTED'
             AND (o.posted_at, o.id) < (i.posted_at, i.id)
       ), 0)::numeric AS taken_before
FROM sls_sales_invoice_deposits d
JOIN sls_sales_invoices i ON i.id = d.sales_invoice_id
WHERE d.sales_invoice_id = ANY(@sales_invoice_ids::uuid[]) AND d.pph23_amount > 0
ORDER BY d.sales_invoice_id, d.line_no;

-- name: ListPostedCreditNoteIDsOfSalesInvoices :many
SELECT id, sales_invoice_id
FROM sls_credit_notes
WHERE status = 'POSTED' AND sales_invoice_id = ANY(@sales_invoice_ids::uuid[]);
