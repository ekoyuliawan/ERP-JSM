-- name: NextCustomerPaymentDraftNumber :one
SELECT nextval('sls_customer_payment_draft_seq')::bigint;

-- name: InsertCustomerPayment :one
INSERT INTO sls_customer_payments (draft_code, customer_id, cash_account_id, document_date, cash_received, reference,
                                   notes, currency_code, exchange_rate, created_at, created_by_user_id,
                                   updated_at, updated_by_user_id)
VALUES (@draft_code, @customer_id, @cash_account_id, @document_date, sqlc.arg(cash_received)::numeric,
        sqlc.narg(reference), sqlc.narg(notes), @currency_code, sqlc.arg(exchange_rate)::numeric,
        @now, @by, @now, @by)
RETURNING id;

-- name: InsertCustomerPaymentAllocation :exec
INSERT INTO sls_customer_payment_allocations (customer_payment_id, line_no, sales_invoice_id, opening_receivable_line_id,
                                              cash, discount, pph23_withheld, credit_used)
VALUES (@customer_payment_id, @line_no, sqlc.narg(sales_invoice_id), sqlc.narg(opening_receivable_line_id),
        sqlc.arg(cash)::numeric, sqlc.arg(discount)::numeric, sqlc.arg(pph23_withheld)::numeric,
        sqlc.arg(credit_used)::numeric);

-- name: GetCustomerPayment :one
SELECT p.id, p.draft_code, p.number, p.status, p.customer_id, c.code AS customer_code, c.name AS customer_name,
       p.cash_account_id, p.document_date, p.cash_received, p.reference, p.notes, p.currency_code, p.exchange_rate,
       p.version, p.created_at, p.created_by_user_id, p.updated_at, p.updated_by_user_id,
       p.submitted_at, p.submitted_by_user_id, p.posted_at, p.posted_by_user_id, p.journal_entry_id,
       p.voided_at, p.voided_by_user_id, p.void_date, p.void_reason, p.reversal_journal_entry_id
FROM sls_customer_payments p
JOIN sls_customers c ON c.id = p.customer_id
WHERE p.id = @id;

-- name: ListCustomerPaymentAllocations :many
-- Each allocation with the invoice it settles, whichever kind, as the invoice names itself: a Sales
-- Invoice by its official number, an old invoice by the number the old system gave it.
SELECT a.line_no, a.sales_invoice_id, a.opening_receivable_line_id, a.cash, a.discount, a.pph23_withheld, a.credit_used,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS settled,
       COALESCE(i.number, l.invoice_number, '')::text AS invoice_number,
       COALESCE(i.invoice_date, l.invoice_date)::date AS invoice_date,
       COALESCE(i.due_date, l.due_date)::date AS due_date
FROM sls_customer_payment_allocations a
LEFT JOIN sls_sales_invoices i ON i.id = a.sales_invoice_id
LEFT JOIN sls_opening_receivable_lines l ON l.id = a.opening_receivable_line_id
WHERE a.customer_payment_id = @customer_payment_id
ORDER BY a.line_no;

-- name: LockCustomerPayment :one
SELECT status, version, journal_entry_id
FROM sls_customer_payments
WHERE id = @id
FOR UPDATE;

-- name: UpdateCustomerPayment :execrows
UPDATE sls_customer_payments SET
    customer_id        = @customer_id,
    cash_account_id    = @cash_account_id,
    document_date      = @document_date,
    cash_received      = sqlc.arg(cash_received)::numeric,
    reference          = sqlc.narg(reference),
    notes              = sqlc.narg(notes),
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: DeleteCustomerPaymentAllocations :exec
-- Allocations may only be deleted while their document is a DRAFT (ADR 0003).
DELETE FROM sls_customer_payment_allocations a
USING sls_customer_payments p
WHERE a.customer_payment_id = p.id AND p.id = @customer_payment_id AND p.status = 'DRAFT';

-- name: DeleteCustomerPayment :execrows
-- Only a DRAFT is deleted; its allocations go with it (ON DELETE CASCADE).
DELETE FROM sls_customer_payments
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ListCustomerPayments :many
SELECT p.id, p.draft_code, p.number, p.status, p.customer_id, c.code AS customer_code, c.name AS customer_name,
       p.cash_account_id, p.document_date, p.currency_code, p.cash_received,
       (SELECT COALESCE(sum(a.cash + a.discount + a.pph23_withheld + a.credit_used), 0)
        FROM sls_customer_payment_allocations a WHERE a.customer_payment_id = p.id)::numeric AS total_settled
FROM sls_customer_payments p
JOIN sls_customers c ON c.id = p.customer_id
WHERE (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR p.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR p.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR p.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR p.document_date <= sqlc.narg(date_to)::date)
ORDER BY p.document_date DESC, p.created_at DESC, p.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: CountCustomerPayments :one
SELECT count(*)
FROM sls_customer_payments p
WHERE (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status)::text)
  AND (sqlc.narg(customer_id)::uuid IS NULL OR p.customer_id = sqlc.narg(customer_id)::uuid)
  AND (sqlc.narg(cash_account_id)::uuid IS NULL OR p.cash_account_id = sqlc.narg(cash_account_id)::uuid)
  AND (sqlc.narg(date_from)::date IS NULL OR p.document_date >= sqlc.narg(date_from)::date)
  AND (sqlc.narg(date_to)::date IS NULL OR p.document_date <= sqlc.narg(date_to)::date);

-- name: SubmitCustomerPayment :execrows
UPDATE sls_customer_payments SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'DRAFT';

-- name: ReturnCustomerPaymentToDraft :execrows
UPDATE sls_customer_payments SET
    status               = 'DRAFT',
    submitted_at         = NULL,
    submitted_by_user_id = NULL,
    updated_at           = @now,
    updated_by_user_id   = @by,
    version              = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostCustomerPayment :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE sls_customer_payments SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND version = @version AND status = 'SUBMITTED';

-- name: VoidCustomerPayment :execrows
-- The document keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE sls_customer_payments SET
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

-- name: CountSubmittedCustomerPayments :one
-- A SUBMITTED document waits to be posted on its date, which a CLOSED period would refuse.
SELECT count(*)
FROM sls_customer_payments
WHERE status = 'SUBMITTED' AND document_date BETWEEN @from_date AND @to_date;

-- name: LockSalesInvoicesToSettle :many
-- The Sales Invoices a payment names, in id order, held until its tx ends so that none is voided or
-- settled by another payment meanwhile. FOR NO KEY UPDATE conflicts with the FOR UPDATE a void takes
-- and with itself, but not with the FOR KEY SHARE that saving another draft naming the invoice takes.
SELECT id, number, status, customer_id, invoice_date, due_date, total, total_ppn, tax_invoice_number
FROM sls_sales_invoices
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR NO KEY UPDATE;

-- name: LockOldInvoicesToSettle :many
-- The old invoices a payment names, in id order: each row of a POSTED Opening Receivable is held
-- FOR NO KEY UPDATE and its document FOR SHARE, which a void of the document waits for. document_date is
-- when the old invoice entered the books: the date of its Journal Entry, not its own old invoice_date.
SELECT l.id, r.number AS document_number, r.document_date, r.status, l.customer_id, l.invoice_number, l.invoice_date, l.due_date,
       l.outstanding_amount
FROM sls_opening_receivable_lines l
JOIN sls_opening_receivables r ON r.id = l.opening_receivable_id
WHERE l.id = ANY(@ids::uuid[])
ORDER BY l.id
FOR NO KEY UPDATE OF l
FOR SHARE OF r;

-- name: ReductionsOfSalesInvoices :many
-- What each payment other than excluded_payment_id and each Credit Note takes off each Sales Invoice,
-- POSTED or VOIDED, in one statement. A POSTED one reduces what the invoice still owes, and a VOIDED one
-- stands in the ledger until its void date.
SELECT a.sales_invoice_id::uuid AS invoice_id, false AS credit_note, p.number::text AS number, p.document_date, p.void_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS amount
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND p.id <> @excluded_payment_id AND a.sales_invoice_id = ANY(@ids::uuid[])
UNION ALL
SELECT n.sales_invoice_id, true, n.number::text, n.document_date, n.void_date, COALESCE(n.invoice_reduction, 0)::numeric
FROM sls_credit_notes n
WHERE n.status IN ('POSTED', 'VOIDED') AND n.sales_invoice_id = ANY(@ids::uuid[]);

-- name: ReductionsOfOldInvoices :many
-- As ReductionsOfSalesInvoices for old invoices, which no Credit Note reduces.
SELECT a.opening_receivable_line_id::uuid AS invoice_id, p.number::text AS number, p.document_date, p.void_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS amount
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND p.id <> @excluded_payment_id AND a.opening_receivable_line_id = ANY(@ids::uuid[]);

-- name: ListOpenInvoices :many
-- The POSTED Sales Invoices and old invoices of a Customer in the books on or before a date (a Sales
-- Invoice from its invoice date, an old invoice from the date of its Opening Receivable, which is the date
-- of its Journal Entry) that still owe something, oldest due date first. Outstanding is the invoice's value less what POSTED
-- payments settled and, for a Sales Invoice, what its POSTED Credit Notes took off; withheld is the PPh 23 those payments withheld of it less what POSTED Credit Notes corrected. estimated_pph23 is what the
-- old invoice stored, and 0 for a Sales Invoice, whose estimate is worked out from its lines.
-- term_discount_percent and term_discount_days are the early payment discount the Sales Invoice froze
-- when it was submitted; an old invoice has none.
SELECT * FROM (
    SELECT 'SALES_INVOICE'::text AS kind, i.id, i.number::text AS number, i.invoice_date, i.due_date, i.total AS total,
           (i.total - COALESCE((SELECT sum(a.cash + a.discount + a.pph23_withheld + a.credit_used)
                                FROM sls_customer_payment_allocations a
                                JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                                WHERE p.status = 'POSTED' AND a.sales_invoice_id = i.id), 0)
                    - COALESCE((SELECT sum(n.invoice_reduction) FROM sls_credit_notes n
                                WHERE n.status = 'POSTED' AND n.sales_invoice_id = i.id), 0))::numeric AS outstanding,
           0::numeric AS estimated_pph23,
           (COALESCE((SELECT sum(a.pph23_withheld)
                      FROM sls_customer_payment_allocations a
                      JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                      WHERE p.status = 'POSTED' AND a.sales_invoice_id = i.id), 0)
            - COALESCE((SELECT sum(n.pph23_correction) FROM sls_credit_notes n
                        WHERE n.status = 'POSTED' AND n.sales_invoice_id = i.id), 0))::numeric AS withheld,
           i.term_discount_percent, i.term_discount_days
    FROM sls_sales_invoices i
    WHERE i.status = 'POSTED' AND i.customer_id = @customer_id AND i.invoice_date <= @as_of
    UNION ALL
    SELECT 'OPENING_RECEIVABLE'::text, l.id, l.invoice_number, l.invoice_date, l.due_date, l.outstanding_amount,
           (l.outstanding_amount - COALESCE((SELECT sum(a.cash + a.discount + a.pph23_withheld + a.credit_used)
                                             FROM sls_customer_payment_allocations a
                                             JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                                             WHERE p.status = 'POSTED' AND a.opening_receivable_line_id = l.id), 0))::numeric,
           l.estimated_pph23,
           COALESCE((SELECT sum(a.pph23_withheld)
                     FROM sls_customer_payment_allocations a
                     JOIN sls_customer_payments p ON p.id = a.customer_payment_id
                     WHERE p.status = 'POSTED' AND a.opening_receivable_line_id = l.id), 0)::numeric,
           NULL::numeric, NULL::integer
    FROM sls_opening_receivable_lines l
    JOIN sls_opening_receivables r ON r.id = l.opening_receivable_id
    WHERE r.status = 'POSTED' AND l.customer_id = @customer_id AND r.document_date <= @as_of
) open_invoices
WHERE outstanding > 0
ORDER BY due_date, number, id;

-- name: ListSalesInvoiceSettlements :many
-- The POSTED payments that settled a Sales Invoice, in the order they were posted.
SELECT p.id AS customer_payment_id, p.number::text AS number, p.document_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS settled
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status = 'POSTED' AND a.sales_invoice_id = @sales_invoice_id
ORDER BY p.posted_at, p.id;

-- name: ListSalesInvoiceCreditNotes :many
-- The POSTED Credit Notes that took something off a Sales Invoice, in the order they were posted.
SELECT n.id AS credit_note_id, n.number::text AS number, n.document_date, n.total, COALESCE(n.invoice_reduction, 0)::numeric AS reduction
FROM sls_credit_notes n
WHERE n.status = 'POSTED' AND n.sales_invoice_id = @sales_invoice_id
ORDER BY n.posted_at, n.id;

-- name: ListOpeningReceivableSettlements :many
-- The POSTED payments that settled each old invoice of an Opening Receivable, in the order they
-- were posted.
SELECT l.line_no, p.id AS customer_payment_id, p.number::text AS number, p.document_date,
       (a.cash + a.discount + a.pph23_withheld + a.credit_used)::numeric AS settled
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
JOIN sls_opening_receivable_lines l ON l.id = a.opening_receivable_line_id
WHERE p.status = 'POSTED' AND l.opening_receivable_id = @opening_receivable_id
ORDER BY l.line_no, p.posted_at, p.id;

-- name: ListPostedPaymentNumbersOfOpeningReceivable :many
-- The numbers of the POSTED payments that settled any old invoice of an Opening Receivable.
SELECT DISTINCT p.number::text AS number
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
JOIN sls_opening_receivable_lines l ON l.id = a.opening_receivable_line_id
WHERE p.status = 'POSTED' AND l.opening_receivable_id = @opening_receivable_id
ORDER BY 1;

-- name: ListPaymentVoidsAfterOfOpeningReceivable :many
-- The VOIDED payments that settled any old invoice of an Opening Receivable and were voided after
-- void_date, with that date: a void of the document dated before them would take its debit away while
-- their credit still stands.
SELECT p.number::text AS number, p.void_date::date AS void_date
FROM sls_customer_payments p
WHERE p.status = 'VOIDED' AND p.void_date > @void_date AND EXISTS (
    SELECT 1
    FROM sls_customer_payment_allocations a
    JOIN sls_opening_receivable_lines l ON l.id = a.opening_receivable_line_id
    WHERE a.customer_payment_id = p.id AND l.opening_receivable_id = @opening_receivable_id)
ORDER BY p.void_date, p.number;

-- name: ListPaymentVoidsAfterOfSalesInvoice :many
-- The VOIDED payments that settled a Sales Invoice and were voided after void_date, with that date.
SELECT p.number::text AS number, p.void_date::date AS void_date
FROM sls_customer_payments p
WHERE p.status = 'VOIDED' AND p.void_date > @void_date AND EXISTS (
    SELECT 1
    FROM sls_customer_payment_allocations a
    WHERE a.customer_payment_id = p.id AND a.sales_invoice_id = @sales_invoice_id)
ORDER BY p.void_date, p.number;

-- name: ListPostedPaymentNumbersOfSalesInvoice :many
-- The numbers of the POSTED payments that settled a Sales Invoice.
SELECT DISTINCT p.number::text AS number
FROM sls_customer_payment_allocations a
JOIN sls_customer_payments p ON p.id = a.customer_payment_id
WHERE p.status = 'POSTED' AND a.sales_invoice_id = @sales_invoice_id
ORDER BY 1;

-- name: ExistingSalesInvoiceIDs :many
-- Which of the ids are Sales Invoices, whatever their status.
SELECT id FROM sls_sales_invoices WHERE id = ANY(@ids::uuid[]);

-- name: ExistingOldInvoiceIDs :many
-- Which of the ids are old invoices of an Opening Receivable, whatever its status.
SELECT id FROM sls_opening_receivable_lines WHERE id = ANY(@ids::uuid[]);

-- name: LockPostedPayments :exec
-- The given payments that are POSTED, in id order (a lock order every payment shares), held until the
-- tx ends: no source of credit is voided while a payment draws on it. A payment that is not POSTED is
-- not matched, so it is never waited for (two payments that each wait for the other's row cannot happen).
SELECT id
FROM sls_customer_payments
WHERE id = ANY(@ids::uuid[]) AND status = 'POSTED'
ORDER BY id
FOR UPDATE;

-- name: LockPostedCreditNotes :exec
-- The given Credit Notes that are POSTED, in id order, held until the tx ends, as LockPostedPayments does
-- for payments: no Credit Note is voided while a payment or refund draws on its credit.
SELECT id
FROM sls_credit_notes
WHERE id = ANY(@ids::uuid[]) AND status = 'POSTED'
ORDER BY id
FOR UPDATE;

-- name: ListCreditSources :many
-- The POSTED payments of a Customer whose cash no allocation took all of (amount is that overpayment) and
-- the POSTED Credit Notes whose value exceeded what their invoice owed (amount is that excess), used what
-- other payments and refunds drew of each. Oldest first, the order credit is used in. With as_of, only
-- the documents dated no later: credit is not drawn before the document that made it.
SELECT kind, id, number, document_date, amount, used
FROM (
    SELECT 'CUSTOMER_PAYMENT'::text AS kind, p.id, p.number::text AS number, p.document_date, p.posted_at,
           (p.cash_received - COALESCE((SELECT sum(a.cash) FROM sls_customer_payment_allocations a
                                        WHERE a.customer_payment_id = p.id), 0))::numeric AS amount,
           COALESCE((SELECT sum(u.amount) FROM sls_customer_credit_uses u WHERE u.source_payment_id = p.id), 0)::numeric AS used
    FROM sls_customer_payments p
    WHERE p.customer_id = @customer_id AND p.status = 'POSTED'
      AND (sqlc.narg('as_of')::date IS NULL OR p.document_date <= sqlc.narg('as_of')::date)
      AND p.cash_received > COALESCE((SELECT sum(a.cash) FROM sls_customer_payment_allocations a
                                      WHERE a.customer_payment_id = p.id), 0)
    UNION ALL
    SELECT 'CREDIT_NOTE'::text, n.id, n.number::text, n.document_date, n.posted_at,
           n.credit_amount::numeric,
           COALESCE((SELECT sum(u.amount) FROM sls_customer_credit_uses u WHERE u.source_credit_note_id = n.id), 0)::numeric
    FROM sls_credit_notes n
    WHERE n.customer_id = @customer_id AND n.status = 'POSTED' AND n.credit_amount > 0
      AND (sqlc.narg('as_of')::date IS NULL OR n.document_date <= sqlc.narg('as_of')::date)
) sources
ORDER BY document_date, posted_at, id;

-- name: ListCustomerCreditTakes :many
-- What each payment, refund and Credit Note of a Customer, POSTED or VOIDED, takes of the Customer's
-- credit, net: negative when it adds some. The opposite sign of ListAgingCredits, one row per document
-- rather than a sum on a date, so the days a voided document still stands can be read off. One
-- statement, so POSTED and VOIDED are of one snapshot.
SELECT 'CUSTOMER_PAYMENT'::text AS kind, p.number::text AS number, p.document_date, p.void_date,
       (COALESCE((SELECT sum(a.cash + a.credit_used) FROM sls_customer_payment_allocations a
                  WHERE a.customer_payment_id = p.id), 0) - p.cash_received)::numeric AS amount
FROM sls_customer_payments p
WHERE p.customer_id = @customer_id AND p.status IN ('POSTED', 'VOIDED')
UNION ALL
SELECT 'CUSTOMER_REFUND'::text, r.number::text, r.document_date, r.void_date, r.amount
FROM sls_customer_refunds r
WHERE r.customer_id = @customer_id AND r.status IN ('POSTED', 'VOIDED')
UNION ALL
SELECT 'CREDIT_NOTE'::text, n.number::text, n.document_date, n.void_date, (-COALESCE(n.credit_amount, 0))::numeric
FROM sls_credit_notes n
WHERE n.customer_id = @customer_id AND n.status IN ('POSTED', 'VOIDED');

-- name: ListCreditUses :many
-- What was drawn of the credit of the given source payments and Credit Notes, by which POSTED payment or
-- POSTED refund.
SELECT COALESCE(u.source_payment_id, u.source_credit_note_id)::uuid AS source_id,
       COALESCE(u.user_payment_id, u.user_refund_id)::uuid AS user_id,
       (CASE WHEN u.user_payment_id IS NULL THEN 'CUSTOMER_REFUND' ELSE 'CUSTOMER_PAYMENT' END)::text AS user_kind,
       COALESCE(p.number, r.number, '')::text AS user_number, u.amount
FROM sls_customer_credit_uses u
LEFT JOIN sls_customer_payments p ON p.id = u.user_payment_id
LEFT JOIN sls_customer_refunds r ON r.id = u.user_refund_id
WHERE u.source_payment_id = ANY(@source_ids::uuid[]) OR u.source_credit_note_id = ANY(@source_ids::uuid[])
ORDER BY COALESCE(p.posted_at, r.posted_at), COALESCE(u.user_payment_id, u.user_refund_id);

-- name: InsertCreditUse :exec
-- The user is a payment or a refund: exactly one of the two ids is given. The source is a payment or a
-- Credit Note: exactly one of those ids is given.
INSERT INTO sls_customer_credit_uses (user_payment_id, user_refund_id, source_payment_id, source_credit_note_id, amount)
VALUES (sqlc.narg(user_payment_id), sqlc.narg(user_refund_id), sqlc.narg(source_payment_id), sqlc.narg(source_credit_note_id), sqlc.arg(amount)::numeric);

-- name: DeleteCreditUsesOfPayment :exec
-- A Void of the payment that drew the credit gives it back.
DELETE FROM sls_customer_credit_uses WHERE user_payment_id = @user_payment_id;

-- name: ListCreditUserNumbersOfPayment :many
-- The numbers of the POSTED payments and refunds that drew the credit of a source payment.
SELECT DISTINCT COALESCE(p.number, r.number, '')::text AS number
FROM sls_customer_credit_uses u
LEFT JOIN sls_customer_payments p ON p.id = u.user_payment_id
LEFT JOIN sls_customer_refunds r ON r.id = u.user_refund_id
WHERE u.source_payment_id = @source_payment_id
ORDER BY 1;

-- name: ListCreditUserNumbersOfCreditNote :many
-- The numbers of the POSTED payments and refunds that drew the credit of a Credit Note.
SELECT DISTINCT COALESCE(p.number, r.number, '')::text AS number
FROM sls_customer_credit_uses u
LEFT JOIN sls_customer_payments p ON p.id = u.user_payment_id
LEFT JOIN sls_customer_refunds r ON r.id = u.user_refund_id
WHERE u.source_credit_note_id = @source_credit_note_id
ORDER BY 1;
