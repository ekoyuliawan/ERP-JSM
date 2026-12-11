-- +goose Up
-- Posting a Manual Journal: its official number comes from a Document Sequence (core), and
-- the Posting Engine writes a Journal Entry, final from the moment it exists (ADR 0003,
-- ADR 0007).

-- Document Sequence (GLOSSARY): how a document type's official numbers look and when their
-- counter starts again. A number follows the calendar of the document's own date.
CREATE TABLE core_document_sequences (
    document_type TEXT PRIMARY KEY CHECK (document_type ~ '^[A-Z][A-Z_]*$'),
    -- Tokens: {YYYY}, {MM}, and exactly one {SEQ:n}, the counter padded to n digits.
    format        TEXT NOT NULL CHECK (format ~ '\{SEQ:[1-9]\}' AND format !~ '\{SEQ:[1-9]\}.*\{SEQ:'),
    reset_rule    TEXT NOT NULL CHECK (reset_rule IN ('NEVER', 'YEARLY', 'MONTHLY'))
);

-- The last number given per document type and reset period: '' when the counter never
-- resets, 'YYYY' when it resets yearly, 'YYYY-MM' when monthly.
CREATE TABLE core_document_sequence_counters (
    document_type TEXT NOT NULL REFERENCES core_document_sequences (document_type),
    period_key    TEXT NOT NULL CHECK (period_key ~ '^(|\d{4}|\d{4}-\d{2})$'),
    last_value    INTEGER NOT NULL CHECK (last_value >= 1),
    PRIMARY KEY (document_type, period_key)
);

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('MANUAL_JOURNAL', 'JV/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

-- Journal Entry (GLOSSARY): the ledger. Only the Posting Engine writes it, and nothing ever
-- changes or deletes it; a mistake is corrected by a Reversing Journal Entry.
CREATE TABLE fin_journal_entries (
    id                        UUID PRIMARY KEY DEFAULT uuidv7(),
    entry_date                DATE NOT NULL,
    -- The source document, of any module, and the official number it was posted under.
    source_type               TEXT NOT NULL CHECK (source_type ~ '^[A-Z][A-Z_]*$'),
    source_id                 UUID NOT NULL,
    source_number             TEXT NOT NULL CHECK (source_number <> ''),
    entry_kind                TEXT NOT NULL CHECK (entry_kind IN ('ORIGINAL', 'REVERSAL')),
    -- An entry is reversed at most once, and only a REVERSAL reverses one.
    reverses_journal_entry_id UUID UNIQUE REFERENCES fin_journal_entries (id),
    description               TEXT NOT NULL CHECK (description <> ''),
    created_at                TIMESTAMPTZ NOT NULL,
    created_by_user_id        UUID NOT NULL REFERENCES core_users (id),
    CHECK ((entry_kind = 'REVERSAL') = (reverses_journal_entry_id IS NOT NULL))
);

-- A source document reaches the ledger once.
CREATE UNIQUE INDEX fin_journal_entries_original_source_idx
    ON fin_journal_entries (source_type, source_id) WHERE entry_kind = 'ORIGINAL';

CREATE TABLE fin_journal_entry_lines (
    id               UUID PRIMARY KEY DEFAULT uuidv7(),
    journal_entry_id UUID NOT NULL REFERENCES fin_journal_entries (id),
    line_no          INTEGER NOT NULL CHECK (line_no >= 1),
    account_id       UUID NOT NULL REFERENCES fin_accounts (id),
    side             TEXT NOT NULL CHECK (side IN ('DEBIT', 'CREDIT')),
    currency_code    TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate    NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    amount_tx        NUMERIC(20, 4) NOT NULL CHECK (amount_tx > 0),
    amount_base      NUMERIC(20, 4) NOT NULL CHECK (amount_base > 0),
    cost_center_id   UUID REFERENCES core_cost_centers (id),
    -- The Project dimension has no master yet (spec Slice 1), so no line may name one.
    project_id       UUID CHECK (project_id IS NULL),
    memo             TEXT CHECK (memo = btrim(memo) AND memo <> ''),
    UNIQUE (journal_entry_id, line_no)
);

-- An Account's lines, e.g. to tell whether anything was ever posted to it.
CREATE INDEX fin_journal_entry_lines_account_idx ON fin_journal_entry_lines (account_id);

-- The ledger is append-only (ADR 0003): the database refuses to change or delete it, even
-- for code that tries.
-- +goose StatementBegin
CREATE FUNCTION fin_journal_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER fin_journal_entries_append_only
    BEFORE UPDATE OR DELETE ON fin_journal_entries
    FOR EACH ROW EXECUTE FUNCTION fin_journal_append_only();
CREATE TRIGGER fin_journal_entry_lines_append_only
    BEFORE UPDATE OR DELETE ON fin_journal_entry_lines
    FOR EACH ROW EXECUTE FUNCTION fin_journal_append_only();
CREATE TRIGGER fin_journal_entries_no_truncate
    BEFORE TRUNCATE ON fin_journal_entries
    FOR EACH STATEMENT EXECUTE FUNCTION fin_journal_append_only();
CREATE TRIGGER fin_journal_entry_lines_no_truncate
    BEFORE TRUNCATE ON fin_journal_entry_lines
    FOR EACH STATEMENT EXECUTE FUNCTION fin_journal_append_only();

-- Who posted the journal, when, and the Journal Entry it made. Only a POSTED (or later
-- VOIDED) journal has them.
ALTER TABLE fin_manual_journals
    ADD COLUMN posted_at         TIMESTAMPTZ,
    ADD COLUMN posted_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN journal_entry_id  UUID UNIQUE REFERENCES fin_journal_entries (id),
    ADD CHECK ((posted_at IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    ADD CHECK ((posted_by_user_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    ADD CHECK ((journal_entry_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED')));

-- +goose Down
ALTER TABLE fin_manual_journals
    DROP COLUMN journal_entry_id,
    DROP COLUMN posted_by_user_id,
    DROP COLUMN posted_at;
DROP TABLE fin_journal_entry_lines;
DROP TABLE fin_journal_entries;
DROP FUNCTION fin_journal_append_only();
DROP TABLE core_document_sequence_counters;
DROP TABLE core_document_sequences;
