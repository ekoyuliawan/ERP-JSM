-- +goose Up
-- Closing Entry (GLOSSARY, ADR 0010): posted by the system when the last Fiscal Period of a
-- Fiscal Year closes, it moves what is left on every Revenue and Expense Account to Laba
-- Ditahan. Reopening that period keeps it; closing again adds one for what is new.

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('CLOSING_ENTRY', 'JP/{YYYY}/{SEQ:2}', 'YEARLY');

-- No User makes, edits or voids one; its Journal Entry has source_type CLOSING_ENTRY and
-- this row's id as source_id.
CREATE TABLE fin_closing_entries (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    fiscal_year_id     UUID NOT NULL REFERENCES fin_fiscal_years (id),
    closing_number     TEXT NOT NULL UNIQUE CHECK (closing_number <> ''),
    -- The last day of the Fiscal Year.
    closing_date       DATE NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

CREATE INDEX fin_closing_entries_fiscal_year_idx ON fin_closing_entries (fiscal_year_id);

-- +goose Down
DROP TABLE fin_closing_entries;
DELETE FROM core_document_sequence_counters WHERE document_type = 'CLOSING_ENTRY';
DELETE FROM core_document_sequences WHERE document_type = 'CLOSING_ENTRY';
