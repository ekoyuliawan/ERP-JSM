-- +goose Up
-- A User is named on screen and on paper (ADR 0020). Existing Users are named after their
-- email, so no Instance needs a manual step.
ALTER TABLE core_users ADD COLUMN name TEXT;
UPDATE core_users SET name = btrim(left(email, 100));
ALTER TABLE core_users
    ALTER COLUMN name SET NOT NULL,
    ADD CONSTRAINT core_users_name_check CHECK (name = btrim(name) AND name <> '' AND char_length(name) <= 100);

-- +goose Down
ALTER TABLE core_users DROP COLUMN name;
