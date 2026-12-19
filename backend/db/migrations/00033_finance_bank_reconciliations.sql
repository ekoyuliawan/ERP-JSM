-- +goose Up
-- Bank Reconciliation (GLOSSARY: Bank Reconciliation, spec #134), owned by finance. It matches
-- the lines of a Cash Account's Account against a bank statement and writes no Journal Entry,
-- so it is no Source Document and does not depend on a Fiscal Period.

INSERT INTO core_permissions (code) VALUES
    ('bank_reconciliation.create'),
    ('bank_reconciliation.read'),
    ('bank_reconciliation.post'),
    ('bank_reconciliation.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR Role
-- (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('bank_reconciliation.create'), ('bank_reconciliation.read'),
    ('bank_reconciliation.post'), ('bank_reconciliation.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

CREATE TABLE fin_bank_reconciliations (
    id                   UUID PRIMARY KEY DEFAULT uuidv7(),
    cash_account_id      UUID NOT NULL REFERENCES fin_cash_accounts (id),
    statement_date       DATE NOT NULL,
    statement_balance    NUMERIC(20, 4) NOT NULL,
    status               TEXT NOT NULL CHECK (status IN ('DRAFT', 'COMPLETED')),
    -- What the report showed when the reconciliation was completed: lines posted later, even
    -- with an earlier date, do not change a completed report. NULL while a DRAFT.
    book_balance         NUMERIC(20, 4),
    receipts_in_transit  NUMERIC(20, 4) CHECK (receipts_in_transit >= 0),
    payments_in_transit  NUMERIC(20, 4) CHECK (payments_in_transit >= 0),
    completed_at         TIMESTAMPTZ,
    completed_by_user_id UUID REFERENCES core_users (id),
    -- A reopened reconciliation is a DRAFT again; these keep the last time it was reopened.
    reopened_at          TIMESTAMPTZ,
    reopened_by_user_id  UUID REFERENCES core_users (id),
    version              INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at           TIMESTAMPTZ NOT NULL,
    created_by_user_id   UUID NOT NULL REFERENCES core_users (id),
    updated_at           TIMESTAMPTZ NOT NULL,
    updated_by_user_id   UUID NOT NULL REFERENCES core_users (id),
    CONSTRAINT fin_bank_reconciliations_completed CHECK (
        (status = 'COMPLETED') = (completed_at IS NOT NULL AND completed_by_user_id IS NOT NULL
            AND book_balance IS NOT NULL AND receipts_in_transit IS NOT NULL AND payments_in_transit IS NOT NULL)
    ),
    CONSTRAINT fin_bank_reconciliations_reopened CHECK ((reopened_at IS NULL) = (reopened_by_user_id IS NULL))
);

-- One Draft per Cash Account, and the statements of completed reconciliations run in date order.
CREATE UNIQUE INDEX fin_bank_reconciliations_draft_key
    ON fin_bank_reconciliations (cash_account_id) WHERE status = 'DRAFT';
CREATE UNIQUE INDEX fin_bank_reconciliations_completed_date_key
    ON fin_bank_reconciliations (cash_account_id, statement_date) WHERE status = 'COMPLETED';

-- The Journal Entry lines of a reconciliation: those ticked as on the statement, and, once it is
-- completed, those still in transit.
CREATE TABLE fin_bank_reconciliation_lines (
    reconciliation_id     UUID NOT NULL REFERENCES fin_bank_reconciliations (id),
    journal_entry_line_id UUID NOT NULL REFERENCES fin_journal_entry_lines (id),
    is_ticked             BOOLEAN NOT NULL,
    PRIMARY KEY (reconciliation_id, journal_entry_line_id)
);

-- A line is matched in at most one reconciliation: the next one carries on from what was in transit.
CREATE UNIQUE INDEX fin_bank_reconciliation_lines_ticked_key
    ON fin_bank_reconciliation_lines (journal_entry_line_id) WHERE is_ticked;

-- +goose Down
DROP TABLE fin_bank_reconciliation_lines;
DROP TABLE fin_bank_reconciliations;
DELETE FROM core_role_permissions WHERE permission_code LIKE 'bank_reconciliation.%';
DELETE FROM core_permissions WHERE code LIKE 'bank_reconciliation.%';
