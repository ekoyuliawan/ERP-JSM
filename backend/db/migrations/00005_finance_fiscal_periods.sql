-- +goose Up
-- Fiscal Year and Fiscal Period (GLOSSARY), owned by finance.

INSERT INTO core_permissions (code) VALUES
    ('fiscal_period.create'),
    ('fiscal_period.read'),
    ('fiscal_period.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('fiscal_period.create'), ('fiscal_period.read'), ('fiscal_period.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A Fiscal Year is exactly twelve months starting on the first of a month. Years never
-- overlap and are never deleted; that they follow one another without gaps is checked
-- by finance when a year is created.
CREATE TABLE fin_fiscal_years (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    name               TEXT NOT NULL UNIQUE CHECK (btrim(name) <> ''),
    start_date         DATE NOT NULL UNIQUE CHECK (extract(day FROM start_date) = 1),
    end_date           DATE NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    CHECK (end_date = (start_date + INTERVAL '1 year' - INTERVAL '1 day')::date),
    EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&)
);

-- One calendar month each. The last close and the last reopen are kept separately, so
-- both "who locked it" and "who opened it again" stay visible.
CREATE TABLE fin_fiscal_periods (
    id                  UUID PRIMARY KEY DEFAULT uuidv7(),
    fiscal_year_id      UUID NOT NULL REFERENCES fin_fiscal_years (id),
    start_date          DATE NOT NULL UNIQUE CHECK (extract(day FROM start_date) = 1),
    end_date            DATE NOT NULL,
    status              TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    closed_at           TIMESTAMPTZ,
    closed_by_user_id   UUID REFERENCES core_users (id),
    reopened_at         TIMESTAMPTZ,
    reopened_by_user_id UUID REFERENCES core_users (id),
    CHECK (end_date = (start_date + INTERVAL '1 month' - INTERVAL '1 day')::date),
    CHECK ((closed_at IS NULL) = (closed_by_user_id IS NULL)),
    CHECK ((reopened_at IS NULL) = (reopened_by_user_id IS NULL)),
    EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&)
);

CREATE INDEX fin_fiscal_periods_fiscal_year_id_idx ON fin_fiscal_periods (fiscal_year_id);

-- +goose Down
DROP TABLE fin_fiscal_periods;
DROP TABLE fin_fiscal_years;
DELETE FROM core_role_permissions WHERE permission_code IN ('fiscal_period.create', 'fiscal_period.read', 'fiscal_period.update');
DELETE FROM core_permissions WHERE code IN ('fiscal_period.create', 'fiscal_period.read', 'fiscal_period.update');
