-- +goose Up
-- A Manual Journal made as the accrual reversal of another (Pembalikan bulan berikutnya) names it.
-- One journal has at most one such reversal that is not VOIDED.
ALTER TABLE fin_manual_journals
    ADD COLUMN reverses_manual_journal_id UUID REFERENCES fin_manual_journals (id),
    ADD CONSTRAINT fin_manual_journals_reverses_check CHECK (reverses_manual_journal_id <> id);

CREATE UNIQUE INDEX fin_manual_journals_live_reversal_idx ON fin_manual_journals (reverses_manual_journal_id)
    WHERE status <> 'VOIDED';

-- Every reversal of a journal, voided ones too, is read by its detail page and its Void.
CREATE INDEX fin_manual_journals_reverses_idx ON fin_manual_journals (reverses_manual_journal_id)
    WHERE reverses_manual_journal_id IS NOT NULL;

-- +goose Down
DROP INDEX fin_manual_journals_reverses_idx;
DROP INDEX fin_manual_journals_live_reversal_idx;
ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_reverses_check,
    DROP COLUMN reverses_manual_journal_id;
