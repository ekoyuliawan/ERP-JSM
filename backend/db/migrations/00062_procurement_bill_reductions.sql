-- +goose Up
-- What each document takes off a Vendor bill, one row per document and bill, so that whoever asks what
-- a bill still owes reads one list: a document that reduces a bill is added here as another UNION ALL.
-- bill_id is a prc_ap_bills id or a prc_opening_payable_lines id, in a branch each so the index of
-- either column is used. A voided document stands from document_date to void_date, which only a
-- VOIDED one has. The casts tell sqlc the column is never null.
CREATE VIEW prc_bill_reductions AS
SELECT a.ap_bill_id::uuid AS bill_id, p.id AS document_id, p.number::text AS number, p.document_date,
       p.posted_at::timestamptz AS posted_at, p.void_date, (a.cash + a.discount)::numeric AS amount
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND a.ap_bill_id IS NOT NULL
UNION ALL
SELECT a.opening_payable_line_id::uuid, p.id, p.number::text, p.document_date,
       p.posted_at::timestamptz, p.void_date, (a.cash + a.discount)::numeric
FROM prc_vendor_payment_allocations a
JOIN prc_vendor_payments p ON p.id = a.vendor_payment_id
WHERE p.status IN ('POSTED', 'VOIDED') AND a.opening_payable_line_id IS NOT NULL;

-- +goose Down
DROP VIEW prc_bill_reductions;
