-- +goose Up
-- A Manual Journal marked Perlu dibalik bulan berikutnya only reminds: nothing is made or posted
-- for it. An accrual reversal is never marked.
ALTER TABLE fin_manual_journals
    ADD COLUMN reverse_next_month BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT fin_manual_journals_reversal_unmarked_check
        CHECK (NOT reverse_next_month OR reverses_manual_journal_id IS NULL);

-- unreversed is Belum dibalik, said in one place for the queue of the list and for the warning when
-- a Fiscal Period is closed: a marked POSTED journal with no POSTED reversal. A reversal still
-- DRAFT or SUBMITTED does not count. The rest is the view of 00076.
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
        ))::boolean AS provisional,
       (j.status = 'POSTED' AND j.reverse_next_month AND NOT EXISTS (
            SELECT 1 FROM fin_manual_journals r
            WHERE r.reverses_manual_journal_id = j.id AND r.status = 'POSTED'
        ))::boolean AS unreversed
FROM fin_manual_journals j;

-- +goose Down
DROP VIEW fin_manual_journal_list;
-- The totals are those of the complete lines: of a Draf they are provisional.
CREATE VIEW fin_manual_journal_list AS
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

ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_reversal_unmarked_check,
    DROP COLUMN reverse_next_month;
