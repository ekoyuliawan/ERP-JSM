-- +goose Up
-- Payment Term master (GLOSSARY: Payment Term, spec #144), owned by sales. It replaces the number
-- of days a Customer carried: each Customer now refers to a term, and a Sales Invoice freezes the
-- term it was submitted under.

INSERT INTO core_permissions (code) VALUES
    ('payment_term.create'),
    ('payment_term.read'),
    ('payment_term.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES ('payment_term.create'), ('payment_term.read'), ('payment_term.update')) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

-- A Payment Term is never deleted, only deactivated. Its numbers do not change while a Customer or
-- a Sales Invoice refers to it (a new rule is a new term), which sales enforces; an invoice also
-- keeps a copy of the numbers it was submitted under.
CREATE TABLE sls_payment_terms (
    id                 UUID PRIMARY KEY DEFAULT uuidv7(),
    name               TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
    net_days           INTEGER NOT NULL CHECK (net_days BETWEEN 0 AND 365),
    -- Both or neither: X% off when paid within M days of the invoice date, M no later than Net N.
    discount_percent   NUMERIC(20, 6) CHECK (discount_percent > 0 AND discount_percent < 100),
    discount_days      INTEGER CHECK (discount_days >= 0),
    is_active          BOOLEAN NOT NULL DEFAULT true,
    version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at         TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID NOT NULL REFERENCES core_users (id),
    updated_at         TIMESTAMPTZ NOT NULL,
    updated_by_user_id UUID NOT NULL REFERENCES core_users (id),
    CONSTRAINT sls_payment_terms_discount_check CHECK (
        (discount_percent IS NULL AND discount_days IS NULL)
        OR (discount_percent IS NOT NULL AND discount_days IS NOT NULL AND discount_days <= net_days)
    )
);

CREATE UNIQUE INDEX sls_payment_terms_name_key ON sls_payment_terms (lower(name));

-- One "Net N" per distinct number of days the Customers carry, made by whoever first saved a
-- Customer with it.
INSERT INTO sls_payment_terms (name, net_days, created_at, created_by_user_id, updated_at, updated_by_user_id)
SELECT 'Net ' || d.payment_term_days, d.payment_term_days, now(), d.created_by_user_id, now(), d.created_by_user_id
FROM (
    SELECT DISTINCT ON (payment_term_days) payment_term_days, created_by_user_id
    FROM sls_customers
    ORDER BY payment_term_days, created_at, id
) d;

ALTER TABLE sls_customers ADD COLUMN payment_term_id UUID REFERENCES sls_payment_terms (id);
UPDATE sls_customers c SET payment_term_id = t.id FROM sls_payment_terms t WHERE t.net_days = c.payment_term_days;
ALTER TABLE sls_customers ALTER COLUMN payment_term_id SET NOT NULL;
ALTER TABLE sls_customers DROP COLUMN payment_term_days;
CREATE INDEX sls_customers_payment_term_idx ON sls_customers (payment_term_id);

-- The term as invoiced, frozen on submit like the Customer (GLOSSARY: Sales Invoice); null in a
-- DRAFT. An invoice submitted before terms were masters has Net = due date - invoice date and no
-- discount.
-- term_id says which term the numbers came from, so the term stays fixed while the invoice holds it;
-- an invoice submitted before terms were masters has none.
ALTER TABLE sls_sales_invoices
    ADD COLUMN term_id               UUID REFERENCES sls_payment_terms (id),
    ADD COLUMN term_net_days         INTEGER CHECK (term_net_days >= 0),
    ADD COLUMN term_discount_percent NUMERIC(20, 6) CHECK (term_discount_percent > 0 AND term_discount_percent < 100),
    ADD COLUMN term_discount_days    INTEGER CHECK (term_discount_days >= 0);
UPDATE sls_sales_invoices SET term_net_days = due_date - invoice_date WHERE status <> 'DRAFT';
CREATE INDEX sls_sales_invoices_term_idx ON sls_sales_invoices (term_id) WHERE term_id IS NOT NULL;
-- Like the frozen Customer (00026), a DRAFT may carry the term for the moment of its submit.
ALTER TABLE sls_sales_invoices
    ADD CONSTRAINT sls_sales_invoices_term_net_check CHECK (status = 'DRAFT' OR term_net_days IS NOT NULL),
    ADD CONSTRAINT sls_sales_invoices_term_discount_check CHECK (
        (term_discount_percent IS NULL AND term_discount_days IS NULL)
        OR (term_discount_percent IS NOT NULL AND term_discount_days IS NOT NULL AND term_net_days IS NOT NULL
            AND term_discount_days <= term_net_days)
    );

-- +goose Down
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_term_net_check,
    DROP CONSTRAINT sls_sales_invoices_term_discount_check,
    DROP COLUMN term_id,
    DROP COLUMN term_net_days,
    DROP COLUMN term_discount_percent,
    DROP COLUMN term_discount_days;

ALTER TABLE sls_customers ADD COLUMN payment_term_days INTEGER;
UPDATE sls_customers c SET payment_term_days = t.net_days FROM sls_payment_terms t WHERE t.id = c.payment_term_id;
ALTER TABLE sls_customers ALTER COLUMN payment_term_days SET NOT NULL;
ALTER TABLE sls_customers ADD CONSTRAINT sls_customers_payment_term_days_check CHECK (payment_term_days BETWEEN 0 AND 365);
ALTER TABLE sls_customers DROP COLUMN payment_term_id;

DROP TABLE sls_payment_terms;
DELETE FROM core_role_permissions WHERE permission_code IN ('payment_term.create', 'payment_term.read', 'payment_term.update');
DELETE FROM core_permissions WHERE code IN ('payment_term.create', 'payment_term.read', 'payment_term.update');
