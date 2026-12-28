-- name: ListVATBills :many
-- The POSTED and VOIDED Tagihan Vendor and Uang Muka Vendor with PPN booked between date_from and
-- date_to or whose Faktur Pajak is dated then: finance says which Masa Pajak each counts in (spec
-- #488). The PPN that can be credited and that which cannot are told apart, with the DPP of the lines
-- bearing each, and beside them what the Uang Muka Vendor the bill deducts took of each: its PPN as
-- deducted and its DPP in the proportion of the value deducted, credited or not as the Uang Muka
-- Vendor's was.
SELECT b.kind, b.id, b.number::text AS number, b.posting_date, b.currency_code, b.vendor_name, b.vendor_npwp,
       b.tax_invoice_number, b.tax_invoice_date, b.void_date,
       l.dpp::numeric AS dpp, l.ppn::numeric AS ppn, l.other_dpp::numeric AS other_dpp, l.other_ppn::numeric AS other_ppn,
       d.dpp::numeric AS deposit_dpp, d.ppn::numeric AS deposit_ppn,
       d.other_dpp::numeric AS deposit_other_dpp, d.other_ppn::numeric AS deposit_other_ppn
FROM prc_ap_bills b
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(dpp_amount) FILTER (WHERE ppn_creditable AND ppn_amount <> 0), 0) AS dpp,
           COALESCE(sum(ppn_amount) FILTER (WHERE ppn_creditable), 0) AS ppn,
           COALESCE(sum(dpp_amount) FILTER (WHERE NOT ppn_creditable AND ppn_amount <> 0), 0) AS other_dpp,
           COALESCE(sum(ppn_amount) FILTER (WHERE NOT ppn_creditable), 0) AS other_ppn
    FROM prc_ap_bill_lines
    WHERE ap_bill_id = b.id
) l
CROSS JOIN LATERAL (
    SELECT COALESCE(sum(dl.dpp_amount * u.amount / dep.subtotal) FILTER (WHERE dl.ppn_creditable AND u.ppn_amount <> 0), 0) AS dpp,
           COALESCE(sum(u.ppn_amount) FILTER (WHERE dl.ppn_creditable), 0) AS ppn,
           COALESCE(sum(dl.dpp_amount * u.amount / dep.subtotal) FILTER (WHERE NOT dl.ppn_creditable AND u.ppn_amount <> 0), 0) AS other_dpp,
           COALESCE(sum(u.ppn_amount) FILTER (WHERE NOT dl.ppn_creditable), 0) AS other_ppn
    FROM prc_ap_bill_deposits u
    JOIN prc_ap_bills dep ON dep.id = u.vendor_deposit_id
    JOIN prc_ap_bill_lines dl ON dl.ap_bill_id = dep.id AND dl.line_no = 1
    WHERE u.ap_bill_id = b.id
) d
WHERE b.status IN ('POSTED', 'VOIDED') AND b.total_ppn <> 0
  AND (b.posting_date BETWEEN @date_from AND @date_to OR b.tax_invoice_date BETWEEN @date_from AND @date_to);
