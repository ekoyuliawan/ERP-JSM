-- +goose Up
-- A Credit Note's value first reduces what its invoice still owes; what exceeds that is Kredit
-- Pelanggan (ADR 0016), a source of credit beside the overpayment of a Customer Payment (spec #154).
-- Both parts are fixed when the Credit Note is posted, under the lock of its invoice, and kept for good:
-- readers of what an invoice owes sum invoice_reduction, readers of credit sum credit_amount.
ALTER TABLE sls_credit_notes
    ADD COLUMN invoice_reduction NUMERIC(20, 4) CHECK (invoice_reduction >= 0),
    ADD COLUMN credit_amount     NUMERIC(20, 4) CHECK (credit_amount >= 0),
    ADD CHECK ((invoice_reduction IS NULL) = (credit_amount IS NULL)),
    ADD CHECK (invoice_reduction + credit_amount = total);

-- Before this, a Credit Note could not exceed what its invoice owed: all of it reduced the invoice.
UPDATE sls_credit_notes SET invoice_reduction = total, credit_amount = 0 WHERE status IN ('POSTED', 'VOIDED');

-- The split is written while the document is still SUBMITTED (AfterPost), so only the other direction holds:
-- a Credit Note that is POSTED or VOIDED always carries it.
ALTER TABLE sls_credit_notes ADD CONSTRAINT sls_credit_notes_split_check CHECK (status NOT IN ('POSTED', 'VOIDED') OR invoice_reduction IS NOT NULL);

-- A source of credit is a POSTED Customer Payment or a POSTED Credit Note: exactly one of the two ids.
ALTER TABLE sls_customer_credit_uses ALTER COLUMN source_payment_id DROP NOT NULL;
ALTER TABLE sls_customer_credit_uses ADD COLUMN source_credit_note_id UUID REFERENCES sls_credit_notes (id);
ALTER TABLE sls_customer_credit_uses ADD CONSTRAINT sls_customer_credit_uses_one_source_check CHECK ((source_payment_id IS NULL) <> (source_credit_note_id IS NULL));
ALTER TABLE sls_customer_credit_uses ADD CONSTRAINT sls_customer_credit_uses_payment_note_key UNIQUE (user_payment_id, source_credit_note_id);
ALTER TABLE sls_customer_credit_uses ADD CONSTRAINT sls_customer_credit_uses_refund_note_key UNIQUE (user_refund_id, source_credit_note_id);

-- Reading what a Credit Note has left looks for the uses that name it.
CREATE INDEX sls_customer_credit_uses_credit_note_idx ON sls_customer_credit_uses (source_credit_note_id) WHERE source_credit_note_id IS NOT NULL;

-- Finding the oldest sources looks for a Customer's POSTED Credit Notes that made credit.
CREATE INDEX sls_credit_notes_credit_idx ON sls_credit_notes (customer_id, document_date, id) WHERE status = 'POSTED' AND credit_amount > 0;

-- +goose Down
-- Lossy: the credit of a Credit Note and the uses that drew on it are dropped, and every Credit Note goes back
-- to reducing its invoice by its whole Total.
ALTER TABLE sls_credit_notes DROP CONSTRAINT sls_credit_notes_split_check;
DROP INDEX sls_credit_notes_credit_idx;
DROP INDEX sls_customer_credit_uses_credit_note_idx;
DELETE FROM sls_customer_credit_uses WHERE source_credit_note_id IS NOT NULL;
ALTER TABLE sls_customer_credit_uses DROP CONSTRAINT sls_customer_credit_uses_refund_note_key;
ALTER TABLE sls_customer_credit_uses DROP CONSTRAINT sls_customer_credit_uses_payment_note_key;
ALTER TABLE sls_customer_credit_uses DROP CONSTRAINT sls_customer_credit_uses_one_source_check;
ALTER TABLE sls_customer_credit_uses DROP COLUMN source_credit_note_id;
ALTER TABLE sls_customer_credit_uses ALTER COLUMN source_payment_id SET NOT NULL;
ALTER TABLE sls_credit_notes DROP COLUMN credit_amount, DROP COLUMN invoice_reduction;
