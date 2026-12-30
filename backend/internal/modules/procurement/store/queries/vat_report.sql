-- name: ListVATBills :many
-- The POSTED and VOIDED Tagihan Vendor and Uang Muka Vendor with PPN booked between date_from and
-- date_to or whose first Faktur Pajak is dated then: finance says which Masa Pajak each counts in (spec
-- #488). The PPN that can be credited and that which cannot are told apart, with the DPP of the lines
-- bearing each. A bill's own PPN is never less than what it deducts, so one without PPN has nothing to
-- report.
SELECT b.kind, b.id, b.number::text AS number, b.posting_date, b.currency_code, b.vendor_name, b.vendor_npwp,
       b.tax_invoice_number, b.tax_invoice_date, b.tax_invoice_first_date, b.void_date,
       l.dpp::numeric AS dpp, l.ppn::numeric AS ppn, l.other_dpp::numeric AS other_dpp, l.other_ppn::numeric AS other_ppn
FROM prc_ap_bills b
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(dpp_amount) FILTER (WHERE ppn_creditable AND ppn_amount <> 0), 0) AS dpp,
           COALESCE(sum(ppn_amount) FILTER (WHERE ppn_creditable), 0) AS ppn,
           COALESCE(sum(dpp_amount) FILTER (WHERE NOT ppn_creditable AND ppn_amount <> 0), 0) AS other_dpp,
           COALESCE(sum(ppn_amount) FILTER (WHERE NOT ppn_creditable), 0) AS other_ppn
    FROM prc_ap_bill_lines
    WHERE ap_bill_id = b.id
) l
WHERE b.status IN ('POSTED', 'VOIDED') AND b.total_ppn <> 0
  AND (b.posting_date BETWEEN @date_from AND @date_to OR b.tax_invoice_first_date BETWEEN @date_from AND @date_to);

-- name: ListVATDeductions :many
-- What every POSTED and VOIDED Tagihan Vendor deducts of the Uang Muka Vendor with PPN that those of
-- ap_bill_ids deduct, each Uang Muka Vendor's in the order they were posted: finance's Laporan PPN
-- takes its DPP and PPN off the bills.
SELECT u.ap_bill_id, u.vendor_deposit_id, u.amount, u.ppn_amount, b.void_date,
       dep.subtotal, dep.currency_code, dl.dpp_amount::numeric AS dpp_amount, dl.ppn_creditable
FROM prc_ap_bill_deposits u
JOIN prc_ap_bills b ON b.id = u.ap_bill_id
JOIN prc_ap_bills dep ON dep.id = u.vendor_deposit_id
JOIN prc_ap_bill_lines dl ON dl.ap_bill_id = dep.id AND dl.line_no = 1
WHERE b.status IN ('POSTED', 'VOIDED') AND dl.ppn_amount <> 0
  AND u.vendor_deposit_id IN (SELECT vendor_deposit_id FROM prc_ap_bill_deposits WHERE ap_bill_id = ANY(@ap_bill_ids::uuid[]))
ORDER BY u.vendor_deposit_id, b.posted_at, b.id;
