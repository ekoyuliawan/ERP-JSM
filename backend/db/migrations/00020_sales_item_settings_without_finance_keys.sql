-- +goose Up
-- sales names finance's Accounts and Tax Codes only through finance.Service (ADR 0012, ADR
-- 0014): finance checks them when an Item is saved, and neither is ever deleted. A foreign key
-- to fin_ tables would make finance's schema a contract of sales.
ALTER TABLE sls_item_sales_settings
    DROP CONSTRAINT sls_item_sales_settings_revenue_account_id_fkey,
    DROP CONSTRAINT sls_item_sales_settings_default_tax_code_id_fkey;

-- +goose Down
ALTER TABLE sls_item_sales_settings
    ADD CONSTRAINT sls_item_sales_settings_revenue_account_id_fkey
        FOREIGN KEY (revenue_account_id) REFERENCES fin_accounts (id),
    ADD CONSTRAINT sls_item_sales_settings_default_tax_code_id_fkey
        FOREIGN KEY (default_tax_code_id) REFERENCES fin_tax_codes (id);
