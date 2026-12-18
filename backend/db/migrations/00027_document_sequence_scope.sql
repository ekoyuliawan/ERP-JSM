-- +goose Up
-- A Document Sequence is keyed by document type and scope (GLOSSARY): '' for a type with one
-- sequence, such as a Manual Journal, and the id of the Cash Account for a cash document. A
-- scoped sequence is created from its type's template when it gives its first number, so a new
-- document type or Cash Account needs no data migration.
ALTER TABLE core_document_sequence_counters
    DROP CONSTRAINT core_document_sequence_counters_document_type_fkey;
ALTER TABLE core_document_sequence_counters
    DROP CONSTRAINT core_document_sequence_counters_pkey;
ALTER TABLE core_document_sequences
    DROP CONSTRAINT core_document_sequences_pkey;

ALTER TABLE core_document_sequences
    ADD COLUMN scope_key TEXT NOT NULL DEFAULT '' CHECK (scope_key ~ '^[0-9a-f-]*$'),
    ADD PRIMARY KEY (document_type, scope_key);
ALTER TABLE core_document_sequence_counters
    ADD COLUMN scope_key TEXT NOT NULL DEFAULT '',
    ADD PRIMARY KEY (document_type, scope_key, period_key),
    ADD FOREIGN KEY (document_type, scope_key) REFERENCES core_document_sequences (document_type, scope_key);

-- +goose Down
DELETE FROM core_document_sequence_counters WHERE scope_key <> '';
DELETE FROM core_document_sequences WHERE scope_key <> '';

ALTER TABLE core_document_sequence_counters
    DROP CONSTRAINT core_document_sequence_counters_document_type_scope_key_fkey;
ALTER TABLE core_document_sequence_counters DROP COLUMN scope_key;
ALTER TABLE core_document_sequences DROP COLUMN scope_key;

ALTER TABLE core_document_sequences ADD PRIMARY KEY (document_type);
ALTER TABLE core_document_sequence_counters
    ADD PRIMARY KEY (document_type, period_key),
    ADD FOREIGN KEY (document_type) REFERENCES core_document_sequences (document_type);
