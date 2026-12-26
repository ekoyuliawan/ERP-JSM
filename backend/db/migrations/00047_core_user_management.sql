-- +goose Up
-- The Administrator manages Users in the application (ADR 0020). Existing Users chose their own
-- password, and no screen has changed them yet.
ALTER TABLE core_users
    ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN version              INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    ADD COLUMN updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- NULL means Provisioning, a migration or a command on the server wrote the User.
    ADD COLUMN updated_by_user_id   UUID REFERENCES core_users (id);

-- +goose Down
ALTER TABLE core_users
    DROP COLUMN updated_by_user_id,
    DROP COLUMN updated_at,
    DROP COLUMN version,
    DROP COLUMN must_change_password;
