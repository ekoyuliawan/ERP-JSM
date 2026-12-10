-- +goose Up
-- Identity and access control of one Instance (ADR 0002, ADR 0006).

CREATE TABLE core_users (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    email              TEXT NOT NULL CHECK (email = btrim(email) AND email <> ''),
    password_hash      TEXT NOT NULL,
    is_active          BOOLEAN NOT NULL DEFAULT true,
    failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
    locked_until       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL
);

-- Email identifies a User case-insensitively: "Admin@PT.co.id" and "admin@pt.co.id" are one User.
CREATE UNIQUE INDEX core_users_email_key ON core_users (lower(email));

-- Exactly one row per Instance: the primary key can only ever be TRUE.
CREATE TABLE core_company_settings (
    singleton          BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    legal_name         TEXT NOT NULL CHECK (btrim(legal_name) <> ''),
    npwp               TEXT NOT NULL CHECK (npwp ~ '^[0-9]{16}$'),
    nitku              TEXT CHECK (nitku ~ '^[0-9]{22}$'),
    address            TEXT NOT NULL DEFAULT '',
    base_currency_code TEXT NOT NULL CHECK (base_currency_code ~ '^[A-Z]{3}$'),
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at         TIMESTAMPTZ NOT NULL,
    -- NULL means the row was last written by Provisioning, not by a User.
    updated_by_user_id UUID REFERENCES core_users (id)
);

CREATE TABLE core_roles (
    id        UUID PRIMARY KEY DEFAULT uuidv7(),
    name      TEXT NOT NULL UNIQUE CHECK (btrim(name) <> ''),
    is_system BOOLEAN NOT NULL DEFAULT false
);

-- The catalog is defined by the application, never by an Instance (ADR 0002): rows only
-- arrive through migrations.
CREATE TABLE core_permissions (
    code TEXT PRIMARY KEY
        CHECK (code ~ '^[a-z][a-z_]*\.(create|read|update|submit|approve|post|void)$')
);

INSERT INTO core_permissions (code) VALUES
    ('company_settings.read'),
    ('company_settings.update');

CREATE TABLE core_role_permissions (
    role_id         UUID NOT NULL REFERENCES core_roles (id),
    permission_code TEXT NOT NULL REFERENCES core_permissions (code),
    PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE core_user_roles (
    user_id UUID NOT NULL REFERENCES core_users (id),
    role_id UUID NOT NULL REFERENCES core_roles (id),
    PRIMARY KEY (user_id, role_id)
);

-- Only the SHA-256 of a Session token is stored, so a database leak does not leak
-- usable Sessions (ADR 0006).
CREATE TABLE core_sessions (
    id               UUID PRIMARY KEY DEFAULT uuidv7(),
    token_hash       BYTEA NOT NULL UNIQUE CHECK (length(token_hash) = 32),
    user_id          UUID NOT NULL REFERENCES core_users (id),
    created_at       TIMESTAMPTZ NOT NULL,
    last_activity_at TIMESTAMPTZ NOT NULL,
    expires_at       TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
    revoked_at       TIMESTAMPTZ
);

CREATE INDEX core_sessions_user_id_idx ON core_sessions (user_id);

-- +goose Down
DROP TABLE core_sessions;
DROP TABLE core_user_roles;
DROP TABLE core_role_permissions;
DROP TABLE core_permissions;
DROP TABLE core_roles;
DROP TABLE core_company_settings;
DROP TABLE core_users;
