-- +goose Up
-- Customer Credit (GLOSSARY: Customer Credit, label Kredit Pelanggan, ADR 0016, spec #144) is no
-- document: it is the part of a POSTED Customer Payment's cash that no allocation took (its
-- overpayment). What later payments draw of it is recorded here per source, in the order the
-- credit is used (oldest source first), so a Void of a source can name who used it.
-- A row exists only while the using payment is POSTED: its Posting writes the rows and its Void
-- deletes them, which gives the credit back.
CREATE TABLE sls_customer_credit_uses (
    id                  UUID PRIMARY KEY DEFAULT uuidv7(),
    user_payment_id     UUID NOT NULL REFERENCES sls_customer_payments (id),
    source_payment_id   UUID NOT NULL REFERENCES sls_customer_payments (id),
    amount              NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    UNIQUE (user_payment_id, source_payment_id),
    CHECK (user_payment_id <> source_payment_id)
);

-- Reading what a source has left looks for the uses that name it.
CREATE INDEX sls_customer_credit_uses_source_idx ON sls_customer_credit_uses (source_payment_id);

-- Finding the oldest sources and Voiding a source both look for a Customer's POSTED payments.
CREATE INDEX sls_customer_payments_posted_idx ON sls_customer_payments (customer_id, document_date, id) WHERE status = 'POSTED';

-- +goose Down
DROP INDEX sls_customer_payments_posted_idx;
DROP TABLE sls_customer_credit_uses;
