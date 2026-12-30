-- +goose Up
-- A Nota Kredit over a Faktur Penjualan whose PPN the Customer collects reverses that PPN on both sides of
-- PPN Keluaran, so only the value of the services reaches the receivable (spec #547, ADR 0025). The note
-- keeps what its invoice says, taken each time it is saved.
ALTER TABLE sls_credit_notes
    ADD COLUMN ppn_collected_by_customer BOOLEAN NOT NULL DEFAULT false;
-- Only Drafts can name such an invoice yet: Submit and Posting refused it.
UPDATE sls_credit_notes n SET ppn_collected_by_customer = true
FROM sls_sales_invoices i
WHERE i.id = n.sales_invoice_id AND i.ppn_collected_by_customer;

-- What of the note reaches the receivable, which its split adds up to. Every other note keeps its Total.
ALTER TABLE sls_credit_notes
    ADD COLUMN net_total NUMERIC(20, 4) NOT NULL GENERATED ALWAYS AS
        (total - CASE WHEN ppn_collected_by_customer THEN total_ppn ELSE 0 END) STORED;
ALTER TABLE sls_credit_notes DROP CONSTRAINT sls_credit_notes_split_total_check;
ALTER TABLE sls_credit_notes
    ADD CONSTRAINT sls_credit_notes_split_total_check CHECK (invoice_reduction + credit_amount + pph23_correction = net_total);

-- +goose Down
-- Fails while a posted Nota Kredit left collected PPN out of its split, rather than changing what it says.
ALTER TABLE sls_credit_notes
    ADD CONSTRAINT sls_credit_notes_no_collected_split CHECK (invoice_reduction IS NULL OR NOT ppn_collected_by_customer);
ALTER TABLE sls_credit_notes DROP CONSTRAINT sls_credit_notes_split_total_check;
ALTER TABLE sls_credit_notes
    ADD CONSTRAINT sls_credit_notes_split_total_check CHECK (invoice_reduction + credit_amount + pph23_correction = total);
ALTER TABLE sls_credit_notes
    DROP CONSTRAINT sls_credit_notes_no_collected_split,
    DROP COLUMN net_total,
    DROP COLUMN ppn_collected_by_customer;
