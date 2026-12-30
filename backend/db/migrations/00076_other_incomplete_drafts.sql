-- +goose Up
-- The other documents with lines may be saved before they are complete, as Faktur Penjualan may
-- (ADR 0019, #535): what a line has not been given is NULL, and such a line is in no total. A header
-- text that Ajukan requires is stored empty, which only a DRAFT may be. Submit and Posting refuse all
-- of it.

-- Tagihan Vendor and Uang Muka Vendor.
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_vendor_bill_number_check,
    ADD CONSTRAINT prc_ap_bills_vendor_bill_number_check
        CHECK (vendor_bill_number = btrim(vendor_bill_number) AND (vendor_bill_number <> '' OR status = 'DRAFT'));

-- The PPN and PPh 23 of an incomplete line are only those the User made; the computed ones wait.
ALTER TABLE prc_ap_bill_lines
    ALTER COLUMN description DROP NOT NULL,
    ALTER COLUMN quantity DROP NOT NULL,
    ALTER COLUMN unit_price DROP NOT NULL,
    ALTER COLUMN amount DROP NOT NULL,
    ALTER COLUMN dpp_amount DROP NOT NULL,
    ALTER COLUMN ppn_amount DROP NOT NULL,
    ALTER COLUMN pph23_amount DROP NOT NULL,
    -- A line with an amount is complete and holds its taxes; one without holds none it did not get from the User.
    ADD CONSTRAINT prc_ap_bill_lines_amounts_check CHECK (
        (amount IS NULL) = (dpp_amount IS NULL)
        AND (amount IS NULL OR (quantity IS NOT NULL AND unit_price IS NOT NULL AND description IS NOT NULL
                                AND ppn_amount IS NOT NULL AND pph23_amount IS NOT NULL))
    );

ALTER TABLE prc_ap_bill_deductions
    ALTER COLUMN description DROP NOT NULL,
    ALTER COLUMN account_id DROP NOT NULL,
    ALTER COLUMN amount DROP NOT NULL;

-- Kas Masuk and Kas Keluar.
ALTER TABLE fin_cash_movement_lines
    ALTER COLUMN account_id DROP NOT NULL,
    ALTER COLUMN amount DROP NOT NULL;

-- Jurnal Umum.
ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_description_check,
    ADD CONSTRAINT fin_manual_journals_description_check
        CHECK (description = btrim(description) AND (description <> '' OR status = 'DRAFT'));

ALTER TABLE fin_manual_journal_lines
    ALTER COLUMN account_id DROP NOT NULL,
    ALTER COLUMN amount_tx DROP NOT NULL,
    ALTER COLUMN amount_base DROP NOT NULL;

-- Nota Kredit: a line is the invoice line it cancels, and the value may still be missing.
ALTER TABLE sls_credit_notes
    DROP CONSTRAINT sls_credit_notes_reason_check,
    ADD CONSTRAINT sls_credit_notes_reason_check
        CHECK (reason = btrim(reason) AND (reason <> '' OR status = 'DRAFT'));

ALTER TABLE sls_credit_note_lines
    ALTER COLUMN amount DROP NOT NULL,
    ALTER COLUMN dpp_amount DROP NOT NULL,
    ALTER COLUMN ppn_amount DROP NOT NULL,
    ADD CONSTRAINT sls_credit_note_lines_amounts_check CHECK (
        (amount IS NULL) = (dpp_amount IS NULL) AND (amount IS NULL) = (ppn_amount IS NULL)
    );

-- A list marks a Draf that could not be submitted as it stands. Only a DRAFT is ever incomplete.
CREATE OR REPLACE VIEW prc_bill_list AS
SELECT b.id, b.kind, b.draft_code, b.number, b.status, b.vendor_id, v.code AS vendor_code,
       v.name AS vendor_name, b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date, b.currency_code,
       b.total, b.tax_invoice_number, b.created_at,
       COALESCE(b.number, b.draft_code)::text AS code,
       -- The Settlement as procurement.settlementOf works it out; read of a POSTED bill only.
       (b.net_payable - r.reduced)::numeric AS outstanding,
       r.settled::boolean AS settled,
       -- The CASE is finance.SettlementStatusOf.
       (CASE WHEN b.net_payable <= r.reduced THEN 'PAID' WHEN r.settled THEN 'PARTIAL' ELSE 'UNPAID' END)::text
           AS settlement_status,
       (b.tax_invoice_number IS NULL AND b.status = 'POSTED' AND b.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       -- One text to search; a searched word holds no line break, so it matches within one of these.
       concat_ws(E'\n', b.number, b.draft_code, v.code, v.name, b.vendor_bill_number, b.tax_invoice_number)::text
           AS search_text,
       -- As procurement.isProvisional works it out.
       (b.status = 'DRAFT' AND (
            b.vendor_bill_number = ''
            OR NOT EXISTS (SELECT 1 FROM prc_ap_bill_lines l WHERE l.ap_bill_id = b.id)
            OR EXISTS (SELECT 1 FROM prc_ap_bill_lines l WHERE l.ap_bill_id = b.id AND l.amount IS NULL)
            OR EXISTS (SELECT 1 FROM prc_ap_bill_deductions d WHERE d.ap_bill_id = b.id
                       AND (d.amount IS NULL OR d.account_id IS NULL OR d.description IS NULL))
        ))::boolean AS provisional
FROM prc_ap_bills b
JOIN prc_vendors v ON v.id = b.vendor_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, count(*) > 0 AS settled
    FROM prc_bill_reductions
    WHERE bill_id = b.id AND void_date IS NULL
) r;

CREATE OR REPLACE VIEW fin_cash_movement_list AS
SELECT d.id, d.kind, d.draft_code, d.number, d.status, d.cash_account_id, d.document_date, d.counterparty,
       d.reference, d.currency_code, d.net_total, d.created_at,
       COALESCE(d.number, d.draft_code)::text AS code,
       concat_ws(E'\n', d.number, d.draft_code, d.counterparty, d.reference,
           (SELECT string_agg(l.description, E'\n') FROM fin_cash_movement_lines l
            WHERE l.cash_movement_id = d.id))::text AS search_text,
       -- As finance.isProvisionalCashMovement works it out.
       (d.status = 'DRAFT' AND (
            NOT EXISTS (SELECT 1 FROM fin_cash_movement_lines l WHERE l.cash_movement_id = d.id)
            OR EXISTS (SELECT 1 FROM fin_cash_movement_lines l WHERE l.cash_movement_id = d.id
                       AND (l.account_id IS NULL OR l.amount IS NULL))
        ))::boolean AS provisional
FROM fin_cash_movements d;

-- The totals are those of the complete lines: of a Draf they are provisional.
CREATE OR REPLACE VIEW fin_manual_journal_list AS
SELECT j.id, j.draft_code, j.number, j.status, j.journal_date, j.description, j.external_reference,
       j.currency_code, j.created_at,
       COALESCE(j.number, j.draft_code)::text AS code,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'DEBIT' AND l.account_id IS NOT NULL), 0), 4)::numeric
           AS total_debit,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'CREDIT' AND l.account_id IS NOT NULL), 0), 4)::numeric
           AS total_credit,
       concat_ws(E'\n', j.number, j.draft_code, j.description, j.external_reference,
           (SELECT string_agg(l.memo, E'\n') FROM fin_manual_journal_lines l
            WHERE l.manual_journal_id = j.id))::text AS search_text,
       -- As finance.isProvisionalJournal works it out.
       (j.status = 'DRAFT' AND (
            j.description = ''
            OR NOT EXISTS (SELECT 1 FROM fin_manual_journal_lines l WHERE l.manual_journal_id = j.id)
            OR EXISTS (SELECT 1 FROM fin_manual_journal_lines l WHERE l.manual_journal_id = j.id
                       AND (l.account_id IS NULL OR l.amount_tx IS NULL))
        ))::boolean AS provisional
FROM fin_manual_journals j;

CREATE OR REPLACE VIEW sls_credit_note_list AS
SELECT n.id, n.draft_code, n.number, n.status, n.sales_invoice_id, i.number AS invoice_number,
       n.customer_id, c.code AS customer_code, c.name AS customer_name,
       n.document_date, n.currency_code, n.total, n.created_at,
       COALESCE(n.number, n.draft_code)::text AS code,
       concat_ws(E'\n', n.number, n.draft_code, c.code, c.name, i.number, i.tax_invoice_number,
                 n.buyer_note_number, n.reason)::text AS search_text,
       -- As sales.isProvisionalCreditNote works it out.
       (n.status = 'DRAFT' AND (
            n.reason = ''
            OR NOT EXISTS (SELECT 1 FROM sls_credit_note_lines l WHERE l.credit_note_id = n.id)
            OR EXISTS (SELECT 1 FROM sls_credit_note_lines l WHERE l.credit_note_id = n.id AND l.amount IS NULL)
        ))::boolean AS provisional
FROM sls_credit_notes n
JOIN sls_sales_invoices i ON i.id = n.sales_invoice_id
JOIN sls_customers c ON c.id = n.customer_id;

-- +goose Down
-- Fails while a Draf holds what the code before this could not keep, rather than inventing it.
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM prc_ap_bills WHERE vendor_bill_number = '')
        OR EXISTS (SELECT 1 FROM prc_ap_bills b WHERE b.kind = 'VENDOR_DEPOSIT'
                   AND NOT EXISTS (SELECT 1 FROM prc_ap_bill_lines l WHERE l.ap_bill_id = b.id))
        OR EXISTS (SELECT 1 FROM fin_manual_journals WHERE description = '')
        OR EXISTS (SELECT 1 FROM sls_credit_notes WHERE reason = '') THEN
        RAISE EXCEPTION 'a Draf is not complete yet: complete or delete it first';
    END IF;
END $$;
-- +goose StatementEnd
DROP VIEW sls_credit_note_list;
DROP VIEW fin_manual_journal_list;
DROP VIEW fin_cash_movement_list;
DROP VIEW prc_bill_list;

ALTER TABLE sls_credit_note_lines
    DROP CONSTRAINT sls_credit_note_lines_amounts_check,
    ALTER COLUMN amount SET NOT NULL,
    ALTER COLUMN dpp_amount SET NOT NULL,
    ALTER COLUMN ppn_amount SET NOT NULL;
ALTER TABLE sls_credit_notes
    DROP CONSTRAINT sls_credit_notes_reason_check,
    ADD CONSTRAINT sls_credit_notes_reason_check CHECK (reason = btrim(reason) AND reason <> '');
ALTER TABLE fin_manual_journal_lines
    ALTER COLUMN account_id SET NOT NULL,
    ALTER COLUMN amount_tx SET NOT NULL,
    ALTER COLUMN amount_base SET NOT NULL;
ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_description_check,
    ADD CONSTRAINT fin_manual_journals_description_check CHECK (description = btrim(description) AND description <> '');
ALTER TABLE fin_cash_movement_lines
    ALTER COLUMN account_id SET NOT NULL,
    ALTER COLUMN amount SET NOT NULL;
ALTER TABLE prc_ap_bill_deductions
    ALTER COLUMN description SET NOT NULL,
    ALTER COLUMN account_id SET NOT NULL,
    ALTER COLUMN amount SET NOT NULL;
ALTER TABLE prc_ap_bill_lines
    DROP CONSTRAINT prc_ap_bill_lines_amounts_check,
    ALTER COLUMN description SET NOT NULL,
    ALTER COLUMN quantity SET NOT NULL,
    ALTER COLUMN unit_price SET NOT NULL,
    ALTER COLUMN amount SET NOT NULL,
    ALTER COLUMN dpp_amount SET NOT NULL,
    ALTER COLUMN ppn_amount SET NOT NULL,
    ALTER COLUMN pph23_amount SET NOT NULL;
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_vendor_bill_number_check,
    ADD CONSTRAINT prc_ap_bills_vendor_bill_number_check
        CHECK (vendor_bill_number = btrim(vendor_bill_number) AND vendor_bill_number <> '');

CREATE VIEW prc_bill_list AS
SELECT b.id, b.kind, b.draft_code, b.number, b.status, b.vendor_id, v.code AS vendor_code,
       v.name AS vendor_name, b.vendor_bill_number, b.bill_date, b.posting_date, b.due_date, b.currency_code,
       b.total, b.tax_invoice_number, b.created_at,
       COALESCE(b.number, b.draft_code)::text AS code,
       (b.net_payable - r.reduced)::numeric AS outstanding,
       r.settled::boolean AS settled,
       (CASE WHEN b.net_payable <= r.reduced THEN 'PAID' WHEN r.settled THEN 'PARTIAL' ELSE 'UNPAID' END)::text
           AS settlement_status,
       (b.tax_invoice_number IS NULL AND b.status = 'POSTED' AND b.total_ppn > 0)::boolean AS awaiting_tax_invoice,
       concat_ws(E'\n', b.number, b.draft_code, v.code, v.name, b.vendor_bill_number, b.tax_invoice_number)::text
           AS search_text
FROM prc_ap_bills b
JOIN prc_vendors v ON v.id = b.vendor_id
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(amount), 0) AS reduced, count(*) > 0 AS settled
    FROM prc_bill_reductions
    WHERE bill_id = b.id AND void_date IS NULL
) r;

CREATE VIEW fin_cash_movement_list AS
SELECT d.id, d.kind, d.draft_code, d.number, d.status, d.cash_account_id, d.document_date, d.counterparty,
       d.reference, d.currency_code, d.net_total, d.created_at,
       COALESCE(d.number, d.draft_code)::text AS code,
       concat_ws(E'\n', d.number, d.draft_code, d.counterparty, d.reference,
           (SELECT string_agg(l.description, E'\n') FROM fin_cash_movement_lines l
            WHERE l.cash_movement_id = d.id))::text AS search_text
FROM fin_cash_movements d;

CREATE VIEW fin_manual_journal_list AS
SELECT j.id, j.draft_code, j.number, j.status, j.journal_date, j.description, j.external_reference,
       j.currency_code, j.created_at,
       COALESCE(j.number, j.draft_code)::text AS code,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'DEBIT'), 0), 4)::numeric AS total_debit,
       round(COALESCE((SELECT sum(l.amount_tx) FROM fin_manual_journal_lines l
                       WHERE l.manual_journal_id = j.id AND l.side = 'CREDIT'), 0), 4)::numeric AS total_credit,
       concat_ws(E'\n', j.number, j.draft_code, j.description, j.external_reference,
           (SELECT string_agg(l.memo, E'\n') FROM fin_manual_journal_lines l
            WHERE l.manual_journal_id = j.id))::text AS search_text
FROM fin_manual_journals j;

CREATE VIEW sls_credit_note_list AS
SELECT n.id, n.draft_code, n.number, n.status, n.sales_invoice_id, i.number AS invoice_number,
       n.customer_id, c.code AS customer_code, c.name AS customer_name,
       n.document_date, n.currency_code, n.total, n.created_at,
       COALESCE(n.number, n.draft_code)::text AS code,
       concat_ws(E'\n', n.number, n.draft_code, c.code, c.name, i.number, i.tax_invoice_number,
                 n.buyer_note_number, n.reason)::text AS search_text
FROM sls_credit_notes n
JOIN sls_sales_invoices i ON i.id = n.sales_invoice_id
JOIN sls_customers c ON c.id = n.customer_id;
