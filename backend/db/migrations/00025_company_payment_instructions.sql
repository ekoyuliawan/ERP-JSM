-- +goose Up
-- Payment instructions are printed on every Sales Invoice (spec #54); NULL means none.
ALTER TABLE core_company_settings
    ADD COLUMN payment_instructions TEXT CHECK (char_length(payment_instructions) <= 1000);

-- +goose Down
ALTER TABLE core_company_settings DROP COLUMN payment_instructions;
