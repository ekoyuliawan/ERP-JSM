-- +goose Up
-- PPh 23 correction by a Credit Note (spec #154, GLOSSARY: Credit Note, Withholding Certificate). A Credit Note over an
-- invoice whose PPh 23 the Customer already withheld corrects the part of it on the cancelled services: the correction
-- is journalled Debit AR_TRADE / Kredit PPH23_PREPAID, so what reaches the receivable is the Total less it.

-- Like the split of the Total, the correction is fixed when the Credit Note is posted and kept for good.
ALTER TABLE sls_credit_notes ADD COLUMN pph23_correction NUMERIC(20, 4) CHECK (pph23_correction >= 0);
UPDATE sls_credit_notes SET pph23_correction = 0 WHERE invoice_reduction IS NOT NULL;

-- invoice_reduction + credit_amount = total held while the Total all reached the receivable; now it is the Total less the correction.
-- +goose StatementBegin
DO $$
DECLARE
    old_check RECORD;
    dropped   INTEGER := 0;
BEGIN
    FOR old_check IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'sls_credit_notes'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%invoice_reduction + credit_amount%'
    LOOP
        EXECUTE format('ALTER TABLE sls_credit_notes DROP CONSTRAINT %I', old_check.conname);
        dropped := dropped + 1;
    END LOOP;
    IF dropped = 0 THEN
        RAISE EXCEPTION 'the old split check of sls_credit_notes was not found';
    END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE sls_credit_notes
    ADD CONSTRAINT sls_credit_notes_correction_pair_check CHECK ((invoice_reduction IS NULL) = (pph23_correction IS NULL)),
    ADD CONSTRAINT sls_credit_notes_split_total_check CHECK (invoice_reduction + credit_amount + pph23_correction = total);

-- A Withholding Certificate is worth less once a Credit Note corrects it, down to nothing, and then waits for the
-- Customer's corrected Bukti Potong (CORRECTION_PENDING) unless it was never received.
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_amount_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_amount_check CHECK (amount >= 0);
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_status_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_status_check
    CHECK (status IN ('PENDING', 'RECEIVED', 'CORRECTION_PENDING'));

-- What each Credit Note took off each certificate, so that its Void gives it back. A PENDING certificate is deleted with its
-- Customer Payment only once every reduction on it is restored, so what goes with it is history. The Credit Note is sales' own, kept as
-- its id and number with no foreign key across modules.
CREATE TABLE fin_withholding_certificate_reductions (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    certificate_id     UUID NOT NULL REFERENCES fin_withholding_certificates (id) ON DELETE CASCADE,
    credit_note_id     UUID NOT NULL,
    credit_note_number TEXT NOT NULL,
    amount             NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    created_at         TIMESTAMPTZ NOT NULL,
    -- Set when the Credit Note is voided and the amount is back on the certificate.
    restored_at        TIMESTAMPTZ,
    -- Set when the Customer's corrected Bukti Potong is recorded: the reduction is then in the new Bukti Potong, so the
    -- Credit Note can no longer be voided.
    corrected_at       TIMESTAMPTZ,
    UNIQUE (certificate_id, credit_note_id),
    CHECK (restored_at IS NULL OR corrected_at IS NULL)
);

CREATE INDEX fin_withholding_certificate_reductions_note_idx ON fin_withholding_certificate_reductions (credit_note_id);

-- The numbers and dates of the Bukti Potong a certificate had before the Customer handed over a corrected one.
CREATE TABLE fin_withholding_certificate_numbers (
    id                  UUID PRIMARY KEY DEFAULT uuidv7(),
    certificate_id      UUID NOT NULL REFERENCES fin_withholding_certificates (id) ON DELETE CASCADE,
    number              TEXT NOT NULL,
    received_date       DATE NOT NULL,
    received_at         TIMESTAMPTZ NOT NULL,
    received_by_user_id UUID NOT NULL REFERENCES core_users (id),
    replaced_at         TIMESTAMPTZ NOT NULL
);

CREATE INDEX fin_withholding_certificate_numbers_certificate_idx ON fin_withholding_certificate_numbers (certificate_id, replaced_at);

-- +goose Down
-- Lossy: the corrections of every POSTED Credit Note go back to being Kredit Pelanggan and every certificate to its value
-- before them.
UPDATE fin_withholding_certificates c SET amount = c.amount + r.restored
FROM (SELECT certificate_id, sum(amount) AS restored FROM fin_withholding_certificate_reductions WHERE restored_at IS NULL GROUP BY certificate_id) r
WHERE r.certificate_id = c.id;
DROP TABLE fin_withholding_certificate_numbers;
DROP TABLE fin_withholding_certificate_reductions;
UPDATE fin_withholding_certificates SET status = 'RECEIVED' WHERE status = 'CORRECTION_PENDING';
DELETE FROM fin_withholding_certificates WHERE amount = 0;
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_status_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_status_check CHECK (status IN ('PENDING', 'RECEIVED'));
ALTER TABLE fin_withholding_certificates DROP CONSTRAINT fin_withholding_certificates_amount_check;
ALTER TABLE fin_withholding_certificates ADD CONSTRAINT fin_withholding_certificates_amount_check CHECK (amount > 0);
ALTER TABLE sls_credit_notes DROP CONSTRAINT sls_credit_notes_split_total_check;
ALTER TABLE sls_credit_notes DROP CONSTRAINT sls_credit_notes_correction_pair_check;
UPDATE sls_credit_notes SET credit_amount = credit_amount + pph23_correction WHERE pph23_correction > 0;
ALTER TABLE sls_credit_notes ADD CHECK (invoice_reduction + credit_amount = total);
ALTER TABLE sls_credit_notes DROP COLUMN pph23_correction;
