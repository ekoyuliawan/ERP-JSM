-- +goose Up
-- The contact and signatory printed on documents (spec #488); NULL means none.
ALTER TABLE core_company_settings
    ADD COLUMN signatory_name  TEXT CHECK (char_length(signatory_name) <= 100),
    ADD COLUMN signatory_title TEXT CHECK (char_length(signatory_title) <= 100),
    ADD COLUMN signing_city    TEXT CHECK (char_length(signing_city) <= 100),
    ADD COLUMN phone           TEXT CHECK (char_length(phone) <= 100),
    ADD COLUMN email           TEXT CHECK (char_length(email) <= 100);

-- The logo lives in the database so that it is in its backup. It has a table and a version of its
-- own: replacing it does not make the form of the other settings stale.
CREATE TABLE core_company_logo (
    singleton          BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    content_type       TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg')),
    content            BYTEA NOT NULL CHECK (octet_length(content) <= 1048576),
    -- Never repeats, not even after a removal, so the image's address can be cached.
    version            UUID NOT NULL DEFAULT gen_random_uuid(),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id)
);

-- +goose Down
DROP TABLE core_company_logo;
ALTER TABLE core_company_settings
    DROP COLUMN signatory_name,
    DROP COLUMN signatory_title,
    DROP COLUMN signing_city,
    DROP COLUMN phone,
    DROP COLUMN email;
