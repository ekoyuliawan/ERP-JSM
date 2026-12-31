-- The Tagihan Vendor and the Uang Muka Vendor share prc_ap_bills, told apart by kind (ADR 0021):
-- every query on the head of one filters it, so an id of one kind is never served as the other.
-- LockOpenBills (settlement.sql) alone takes both: a Pembayaran Vendor settles the two together.

-- name: NextAPBillDraftNumber :one
SELECT nextval('prc_ap_bill_draft_seq')::bigint;

-- name: NextVendorDepositDraftNumber :one
SELECT nextval('prc_vendor_deposit_draft_seq')::bigint;

-- name: InsertAPBill :one
INSERT INTO prc_ap_bills (kind, draft_code, vendor_id, vendor_bill_number, bill_date, posting_date, due_date, notes,
                          currency_code, exchange_rate, subtotal, total_dpp, total_ppn, total, total_pph23, total_deductions,
                          total_deposit, total_deposit_ppn, total_deposit_pph23,
                          tax_invoice_number, tax_invoice_date, tax_invoice_first_date, tax_invoice_recorded_at,
                          tax_invoice_recorded_by_user_id,
                          created_at, created_by_user_id, updated_at, updated_by_user_id)
VALUES (@kind, @draft_code, @vendor_id, @vendor_bill_number, @bill_date, @posting_date, @due_date, sqlc.narg(notes),
        @currency_code, sqlc.arg(exchange_rate)::numeric,
        sqlc.arg(subtotal)::numeric, sqlc.arg(total_dpp)::numeric, sqlc.arg(total_ppn)::numeric,
        sqlc.arg(total)::numeric, sqlc.arg(total_pph23)::numeric, sqlc.arg(total_deductions)::numeric,
        sqlc.arg(total_deposit)::numeric, sqlc.arg(total_deposit_ppn)::numeric, sqlc.arg(total_deposit_pph23)::numeric,
        sqlc.narg(tax_invoice_number)::text, sqlc.narg(tax_invoice_date)::date, sqlc.narg(tax_invoice_first_date)::date,
        CASE WHEN sqlc.narg(tax_invoice_number)::text IS NULL THEN NULL ELSE @now::timestamptz END,
        CASE WHEN sqlc.narg(tax_invoice_number)::text IS NULL THEN NULL ELSE @by::uuid END,
        @now, @by, @now, @by)
RETURNING id;

-- name: InsertAPBillLine :exec
INSERT INTO prc_ap_bill_lines (ap_bill_id, line_no, description, account_id, quantity, unit_price, amount, tax_code_id,
                               dpp_amount, ppn_amount, pph23_amount, cost_center_id,
                               ppn_overridden, pph23_overridden, ppn_creditable)
VALUES (@ap_bill_id, @line_no, sqlc.narg(description), @account_id, sqlc.narg(quantity)::numeric, sqlc.narg(unit_price)::numeric,
        sqlc.narg(amount)::numeric, sqlc.narg(tax_code_id), sqlc.narg(dpp_amount)::numeric, sqlc.narg(ppn_amount)::numeric,
        sqlc.narg(pph23_amount)::numeric, sqlc.narg(cost_center_id), @ppn_overridden, @pph23_overridden, @ppn_creditable);

-- name: InsertAPBillDeduction :exec
INSERT INTO prc_ap_bill_deductions (ap_bill_id, line_no, description, account_id, amount, cost_center_id)
VALUES (@ap_bill_id, @line_no, sqlc.narg(description), sqlc.narg(account_id), sqlc.narg(amount)::numeric, sqlc.narg(cost_center_id));

-- name: GetAPBill :one
-- The Vendor as it is now; a bill no longer DRAFT reads the frozen columns instead.
SELECT b.id, b.draft_code, b.number, b.status, b.vendor_id, v.code AS vendor_code, v.name AS current_vendor_name,
       v.vendor_type AS current_vendor_type, v.npwp AS current_vendor_npwp, v.nitku AS current_vendor_nitku,
       v.is_pkp AS current_vendor_is_pkp, v.is_active AS vendor_is_active, v.payment_term_id AS current_term_id,
       b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date, b.notes, b.currency_code, b.exchange_rate,
       b.vendor_name, b.vendor_type, b.vendor_npwp, b.vendor_nitku, b.vendor_is_pkp,
       b.term_id, b.term_net_days, b.term_discount_percent, b.term_discount_days,
       b.subtotal, b.total_dpp, b.total_ppn, b.total, b.total_pph23, b.total_deductions,
       b.total_deposit, b.total_deposit_ppn, b.total_deposit_pph23, b.version,
       b.tax_invoice_number, b.tax_invoice_date, b.tax_invoice_first_date, b.tax_invoice_recorded_at,
       b.tax_invoice_recorded_by_user_id,
       b.created_at, b.created_by_user_id, b.updated_at, b.updated_by_user_id,
       b.submitted_at, b.submitted_by_user_id, b.posted_at, b.posted_by_user_id, b.journal_entry_id,
       b.voided_at, b.voided_by_user_id, b.void_date, b.void_reason, b.reversal_journal_entry_id,
       b.returned_at, b.returned_by_user_id, b.return_reason,
       b.approved_at, b.approved_by_user_id
FROM prc_ap_bills b
JOIN prc_vendors v ON v.id = b.vendor_id
WHERE b.id = @id AND b.kind = @kind;

-- name: ListAPBillLines :many
SELECT ap_bill_id, line_no, description, account_id, quantity, unit_price, amount, tax_code_id, dpp_amount, ppn_amount,
       pph23_amount, cost_center_id, ppn_overridden, pph23_overridden, ppn_creditable
FROM prc_ap_bill_lines
WHERE ap_bill_id = @ap_bill_id
ORDER BY line_no;

-- name: ListAPBillDeductions :many
SELECT ap_bill_id, line_no, description, account_id, amount, cost_center_id
FROM prc_ap_bill_deductions
WHERE ap_bill_id = @ap_bill_id
ORDER BY line_no;

-- name: ListAPBillsOfVendorNumber :many
-- The other Tagihan Vendor and Uang Muka Vendor of the Vendor that carry the same number, whatever its
-- case, that are not VOIDED: the number is unique across both kinds, so this filters neither.
SELECT id, kind, draft_code, number, status
FROM prc_ap_bills
WHERE vendor_id = @vendor_id AND lower(vendor_bill_number) = lower(@vendor_bill_number::text)
  AND status <> 'VOIDED' AND id <> @excluded_id
ORDER BY created_at, id;

-- name: LockAPBill :one
SELECT status, version, journal_entry_id, submitted_by_user_id, approved_at, tax_invoice_number, tax_invoice_first_date
FROM prc_ap_bills
WHERE id = @id AND kind = @kind
FOR UPDATE;

-- name: LockVendorToBill :one
-- FOR SHARE: the Vendor cannot change under a bill being saved, submitted or posted.
SELECT name, vendor_type, npwp, nitku, is_pkp, is_active, payment_term_id
FROM prc_vendors
WHERE id = @id
FOR SHARE;

-- name: UpdateAPBill :execrows
UPDATE prc_ap_bills SET
    vendor_id          = @vendor_id,
    vendor_bill_number = @vendor_bill_number,
    bill_date          = @bill_date,
    posting_date       = @posting_date,
    due_date           = @due_date,
    notes              = sqlc.narg(notes),
    subtotal           = sqlc.arg(subtotal)::numeric,
    total_dpp          = sqlc.arg(total_dpp)::numeric,
    total_ppn          = sqlc.arg(total_ppn)::numeric,
    total              = sqlc.arg(total)::numeric,
    total_pph23        = sqlc.arg(total_pph23)::numeric,
    total_deductions   = sqlc.arg(total_deductions)::numeric,
    total_deposit       = sqlc.arg(total_deposit)::numeric,
    total_deposit_ppn   = sqlc.arg(total_deposit_ppn)::numeric,
    total_deposit_pph23 = sqlc.arg(total_deposit_pph23)::numeric,
    -- Saving the same Faktur Pajak again keeps who recorded it and when.
    tax_invoice_number = sqlc.narg(tax_invoice_number)::text,
    tax_invoice_date   = sqlc.narg(tax_invoice_date)::date,
    tax_invoice_first_date = sqlc.narg(tax_invoice_first_date)::date,
    tax_invoice_recorded_at = CASE
        WHEN sqlc.narg(tax_invoice_number)::text IS NULL THEN NULL
        WHEN tax_invoice_number = sqlc.narg(tax_invoice_number)::text AND tax_invoice_date = sqlc.narg(tax_invoice_date)::date
            AND tax_invoice_first_date = sqlc.narg(tax_invoice_first_date)::date
            THEN tax_invoice_recorded_at
        ELSE @now::timestamptz END,
    tax_invoice_recorded_by_user_id = CASE
        WHEN sqlc.narg(tax_invoice_number)::text IS NULL THEN NULL
        WHEN tax_invoice_number = sqlc.narg(tax_invoice_number)::text AND tax_invoice_date = sqlc.narg(tax_invoice_date)::date
            AND tax_invoice_first_date = sqlc.narg(tax_invoice_first_date)::date
            THEN tax_invoice_recorded_by_user_id
        ELSE @by::uuid END,
    updated_at         = @now,
    updated_by_user_id = @by,
    version            = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: DeleteAPBillLines :exec
-- Lines may only be deleted while their bill is a DRAFT (ADR 0003).
DELETE FROM prc_ap_bill_lines l
USING prc_ap_bills b
WHERE l.ap_bill_id = b.id AND b.id = @ap_bill_id AND b.status = 'DRAFT';

-- name: DeleteAPBillDeductions :exec
-- Deductions, like lines, may only be deleted while their bill is a DRAFT (ADR 0003).
DELETE FROM prc_ap_bill_deductions d
USING prc_ap_bills b
WHERE d.ap_bill_id = b.id AND b.id = @ap_bill_id AND b.status = 'DRAFT';

-- name: DeleteAPBill :execrows
-- Only a DRAFT is deleted; its lines go with it (ON DELETE CASCADE).
DELETE FROM prc_ap_bills
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: ListAPBills :many
-- The filters are those of SummarizeAPBills, and its queues those counted there: change both.
SELECT b.id, b.draft_code, b.number, b.status, b.vendor_id, b.vendor_code, b.vendor_name,
       b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date, b.currency_code, b.total,
       b.tax_invoice_number, b.awaiting_tax_invoice, b.outstanding, b.settled,
       b.provisional,
       -- A Draf sent back and not submitted since (the list marks it).
       EXISTS (SELECT 1 FROM prc_ap_bills back
               WHERE back.id = b.id AND back.status = 'DRAFT' AND back.returned_at IS NOT NULL)::boolean AS returned,
       EXISTS (SELECT 1 FROM prc_ap_bills signed
               WHERE signed.id = b.id AND signed.approved_at IS NOT NULL)::boolean AS approved
FROM prc_bill_list b
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND b.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_ap_bills w WHERE w.id = b.id
) approval
WHERE b.kind = @kind
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR b.vendor_id = sqlc.narg(vendor_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR b.status = sqlc.narg(status)::text)
  AND (sqlc.narg(posting_date_from)::date IS NULL OR b.posting_date >= sqlc.narg(posting_date_from)::date)
  AND (sqlc.narg(posting_date_to)::date IS NULL OR b.posting_date <= sqlc.narg(posting_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR b.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR b.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps bills with one recorded; false keeps only those that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND b.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND b.awaiting_tax_invoice))
  -- Pelunasan keeps POSTED bills only.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (b.status = 'POSTED' AND b.settlement_status = sqlc.narg(settlement_status)::text))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR b.search_text ILIKE sqlc.narg(search_pattern)::text
       OR b.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_ap_bills own WHERE own.id = b.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))))
  AND CASE sqlc.arg(queue)::text
          WHEN 'OPEN' THEN b.status = 'POSTED' AND b.outstanding > 0
          WHEN 'OVERDUE' THEN b.status = 'POSTED' AND b.outstanding > 0 AND b.due_date < sqlc.arg(today)::date
          WHEN 'SUBMITTED' THEN b.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          WHEN 'NO_TAX_INVOICE' THEN b.awaiting_tax_invoice
          ELSE true
      END
-- Each way of sorting is a pair of keys of which the others are all null; equal ones keep the default
-- order, newest first. What has no Sisa stands last either way.
ORDER BY
    CASE WHEN sqlc.arg(sort)::text = 'code' THEN b.code END,
    CASE WHEN sqlc.arg(sort)::text = '-code' THEN b.code END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'vendor' THEN lower(b.vendor_name) END,
    CASE WHEN sqlc.arg(sort)::text = '-vendor' THEN lower(b.vendor_name) END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'date' THEN b.posting_date END,
    CASE WHEN sqlc.arg(sort)::text = 'due_date' THEN b.due_date END,
    CASE WHEN sqlc.arg(sort)::text = '-due_date' THEN b.due_date END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'total' THEN b.total END,
    CASE WHEN sqlc.arg(sort)::text = '-total' THEN b.total END DESC,
    CASE WHEN sqlc.arg(sort)::text = 'outstanding' AND b.status = 'POSTED' THEN b.outstanding END ASC NULLS LAST,
    CASE WHEN sqlc.arg(sort)::text = '-outstanding' AND b.status = 'POSTED' THEN b.outstanding END DESC NULLS LAST,
    b.posting_date DESC, b.created_at DESC, b.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::bigint;

-- name: SummarizeAPBills :one
-- The documents in each queue of the list, and the posted ones of the queue shown added up, on every
-- page. The filters are those of ListAPBills: change both.
SELECT count(*) AS all_count,
       count(*) FILTER (WHERE b.status = 'POSTED' AND b.outstanding > 0) AS open_count,
       count(*) FILTER (WHERE b.status = 'POSTED' AND b.outstanding > 0 AND b.due_date < sqlc.arg(today)::date)
           AS overdue_count,
       count(*) FILTER (WHERE b.status = 'SUBMITTED' AND NOT approval.waits
           AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)) AS submitted_count,
       count(*) FILTER (WHERE approval.waits AND NOT approval.own) AS awaiting_approval_count,
       count(*) FILTER (WHERE b.awaiting_tax_invoice) AS no_tax_invoice_count,
       count(*) FILTER (WHERE b.status = 'POSTED' AND q.shown) AS posted_count,
       COALESCE(sum(b.total) FILTER (WHERE b.status = 'POSTED' AND q.shown), 0)::numeric AS posted_total,
       COALESCE(sum(b.outstanding) FILTER (WHERE b.status = 'POSTED' AND q.shown), 0)::numeric AS posted_outstanding
FROM prc_bill_list b
-- What waits for its Approval is apart from what may be posted (#678), and neither queue of a User
-- holds their own submission where the step is not theirs to take (#704, #591).
CROSS JOIN LATERAL (
    SELECT (sqlc.arg(approval_required)::boolean AND b.status = 'SUBMITTED' AND w.approved_at IS NULL)::boolean AS waits,
           COALESCE(w.submitted_by_user_id = sqlc.arg(viewer)::uuid, false)::boolean AS own
    FROM prc_ap_bills w WHERE w.id = b.id
) approval
CROSS JOIN LATERAL (
    SELECT (CASE sqlc.arg(queue)::text
          WHEN 'OPEN' THEN b.status = 'POSTED' AND b.outstanding > 0
          WHEN 'OVERDUE' THEN b.status = 'POSTED' AND b.outstanding > 0 AND b.due_date < sqlc.arg(today)::date
          WHEN 'SUBMITTED' THEN b.status = 'SUBMITTED' AND NOT approval.waits
              AND NOT (approval.own AND sqlc.arg(forbid_own_posting)::boolean)
          WHEN 'AWAITING_APPROVAL' THEN approval.waits AND NOT approval.own
          WHEN 'NO_TAX_INVOICE' THEN b.awaiting_tax_invoice
          ELSE true
      END)::boolean AS shown
) q
WHERE b.kind = @kind
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR b.vendor_id = sqlc.narg(vendor_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR b.status = sqlc.narg(status)::text)
  AND (sqlc.narg(posting_date_from)::date IS NULL OR b.posting_date >= sqlc.narg(posting_date_from)::date)
  AND (sqlc.narg(posting_date_to)::date IS NULL OR b.posting_date <= sqlc.narg(posting_date_to)::date)
  AND (sqlc.narg(due_date_from)::date IS NULL OR b.due_date >= sqlc.narg(due_date_from)::date)
  AND (sqlc.narg(due_date_to)::date IS NULL OR b.due_date <= sqlc.narg(due_date_to)::date)
  -- Faktur Pajak: true keeps bills with one recorded; false keeps only those that still wait for theirs.
  AND (sqlc.narg(tax_invoice_recorded)::boolean IS NULL
       OR (sqlc.narg(tax_invoice_recorded)::boolean AND b.tax_invoice_number IS NOT NULL)
       OR (NOT sqlc.narg(tax_invoice_recorded)::boolean AND b.awaiting_tax_invoice))
  -- Pelunasan keeps POSTED bills only.
  AND (sqlc.narg(settlement_status)::text IS NULL
       OR (b.status = 'POSTED' AND b.settlement_status = sqlc.narg(settlement_status)::text))
  -- A searched word is part of one of the texts, or is the Total exactly.
  AND (sqlc.narg(search_pattern)::text IS NULL
       OR b.search_text ILIKE sqlc.narg(search_pattern)::text
       OR b.total = sqlc.narg(search_amount)::numeric)
  -- The maker's own, and the Draf sent back and not submitted since (Beranda, #538).
  AND ((sqlc.narg(created_by)::uuid IS NULL AND NOT sqlc.arg(only_returned)::boolean)
       OR EXISTS (SELECT 1 FROM prc_ap_bills own WHERE own.id = b.id
                  AND (sqlc.narg(created_by)::uuid IS NULL OR own.created_by_user_id = sqlc.narg(created_by)::uuid)
                  AND (NOT sqlc.arg(only_returned)::boolean
                       OR (own.status = 'DRAFT' AND own.returned_at IS NOT NULL))));

-- name: SetAPBillLinePPh23 :exec
-- The submit works out PPh 23 again from the Vendor it freezes, on the lines the User left to it.
UPDATE prc_ap_bill_lines SET pph23_amount = sqlc.arg(pph23_amount)::numeric
WHERE ap_bill_id = @ap_bill_id AND line_no = @line_no;

-- name: FreezeBilledVendor :exec
-- The Vendor and its Payment Term are frozen on a DRAFT being submitted as they are now, with the
-- PPh 23 they withhold; the submit's status write follows in the same transaction.
UPDATE prc_ap_bills SET
    vendor_name           = sqlc.arg(vendor_name)::text,
    vendor_type           = sqlc.arg(vendor_type)::text,
    vendor_npwp           = sqlc.narg(vendor_npwp),
    vendor_nitku          = sqlc.narg(vendor_nitku),
    vendor_is_pkp         = sqlc.arg(vendor_is_pkp)::boolean,
    term_id               = sqlc.arg(term_id)::uuid,
    term_net_days         = sqlc.arg(term_net_days)::integer,
    term_discount_percent = sqlc.narg(term_discount_percent)::numeric,
    term_discount_days    = sqlc.narg(term_discount_days)::integer,
    total_pph23           = sqlc.arg(total_pph23)::numeric
WHERE id = @id AND kind = @kind AND status = 'DRAFT';

-- name: SubmitAPBill :execrows
UPDATE prc_ap_bills SET
    status               = 'SUBMITTED',
    submitted_at         = sqlc.arg(now)::timestamptz,
    submitted_by_user_id = sqlc.arg(by)::uuid,
    updated_at           = sqlc.arg(now)::timestamptz,
    updated_by_user_id   = sqlc.arg(by)::uuid,
    version              = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'DRAFT';

-- name: ReturnAPBillToDraft :execrows
-- The frozen Vendor and Payment Term are dropped and taken again on the next submit.
UPDATE prc_ap_bills SET
    status                = 'DRAFT',
    vendor_name           = NULL,
    vendor_type           = NULL,
    vendor_npwp           = NULL,
    vendor_nitku          = NULL,
    vendor_is_pkp         = NULL,
    term_id               = NULL,
    term_net_days         = NULL,
    term_discount_percent = NULL,
    term_discount_days    = NULL,
    submitted_at          = NULL,
    submitted_by_user_id  = NULL,
    approved_at          = NULL,
    approved_by_user_id  = NULL,
    returned_at          = sqlc.arg(now)::timestamptz,
    returned_by_user_id  = sqlc.arg(by)::uuid,
    return_reason        = sqlc.narg(return_reason),
    updated_at            = @now,
    updated_by_user_id    = @by,
    version               = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'SUBMITTED';

-- name: ApproveAPBill :execrows
UPDATE prc_ap_bills SET
    approved_at         = sqlc.arg(now)::timestamptz,
    approved_by_user_id = sqlc.arg(by)::uuid,
    updated_at          = sqlc.arg(now)::timestamptz,
    updated_by_user_id  = sqlc.arg(by)::uuid,
    version             = version + 1
WHERE kind = @kind AND id = @id AND version = @version AND status = 'SUBMITTED';

-- name: PostAPBill :execrows
-- The official number and Journal Entry are fixed for good once posted.
UPDATE prc_ap_bills SET
    status             = 'POSTED',
    number             = sqlc.arg(number)::text,
    journal_entry_id   = sqlc.arg(journal_entry_id)::uuid,
    posted_at          = sqlc.arg(now)::timestamptz,
    posted_by_user_id  = sqlc.arg(by)::uuid,
    updated_at         = sqlc.arg(now)::timestamptz,
    updated_by_user_id = sqlc.arg(by)::uuid,
    version            = version + 1
WHERE id = @id AND kind = @kind AND version = @version AND status = 'SUBMITTED';

-- name: VoidAPBill :execrows
-- The bill keeps its number and Journal Entry; the reversal undoes it in the ledger.
UPDATE prc_ap_bills SET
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

-- name: CountSubmittedAPBills :one
-- A SUBMITTED bill waits to be posted on its posting date, which a CLOSED period would refuse.
SELECT count(*)
FROM prc_ap_bills
WHERE kind = @kind AND status = 'SUBMITTED' AND posting_date BETWEEN @from_date AND @to_date;

-- name: RecordAPBillTaxInvoice :execrows
-- Outside the version and updated_at: a Faktur Pajak is a tax note on the bill, not a change of it.
UPDATE prc_ap_bills SET
    tax_invoice_number              = sqlc.arg(number)::text,
    tax_invoice_date                = sqlc.arg(date)::date,
    tax_invoice_first_date          = sqlc.arg(first_date)::date,
    tax_invoice_recorded_at         = sqlc.arg(now)::timestamptz,
    tax_invoice_recorded_by_user_id = sqlc.arg(by)::uuid
WHERE id = @id AND kind = @kind AND status = 'POSTED';
