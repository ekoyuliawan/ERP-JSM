-- +goose Up
-- What sales keeps per Item (ADR 0014): the Revenue Account every Sales Invoice line of the
-- Item posts to, and the Tax Code a new line starts with. Both are checked through finance when
-- saved; the database only keeps the references.
CREATE TABLE sls_item_sales_settings (
    item_id             UUID PRIMARY KEY REFERENCES core_items (id),
    revenue_account_id  UUID NOT NULL REFERENCES fin_accounts (id),
    default_tax_code_id UUID REFERENCES fin_tax_codes (id)
);

-- +goose Down
DROP TABLE sls_item_sales_settings;
