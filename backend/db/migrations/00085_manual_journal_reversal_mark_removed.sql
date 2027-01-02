-- +goose Up
-- Who removed the mark Perlu dibalik bulan berikutnya from a posted Manual Journal (Hapus tanda),
-- and when. Only a journal that is no longer marked has them, and the mark is not set again.
ALTER TABLE fin_manual_journals
    ADD COLUMN reversal_mark_removed_at         TIMESTAMPTZ,
    ADD COLUMN reversal_mark_removed_by_user_id UUID REFERENCES core_users (id),
    ADD CONSTRAINT fin_manual_journals_reversal_mark_removed_check CHECK (
        (reversal_mark_removed_at IS NULL) = (reversal_mark_removed_by_user_id IS NULL)
        AND (reversal_mark_removed_at IS NULL OR NOT reverse_next_month)
    );

-- +goose Down
ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_reversal_mark_removed_check,
    DROP COLUMN reversal_mark_removed_by_user_id,
    DROP COLUMN reversal_mark_removed_at;
