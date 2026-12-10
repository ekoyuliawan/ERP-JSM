-- +goose Up
-- The first month of every Fiscal Year (ADR 0008). It is locked once finance creates the
-- first Fiscal Period, because moving it would shift the bounds of periods already used.
-- core cannot read finance's tables, so finance sets the lock through core.Service in the
-- same transaction that creates the Fiscal Year.
ALTER TABLE core_company_settings
    ADD COLUMN fiscal_year_start_month        SMALLINT NOT NULL DEFAULT 1
        CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    ADD COLUMN fiscal_year_start_month_locked BOOLEAN NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE core_company_settings
    DROP COLUMN fiscal_year_start_month_locked,
    DROP COLUMN fiscal_year_start_month;
