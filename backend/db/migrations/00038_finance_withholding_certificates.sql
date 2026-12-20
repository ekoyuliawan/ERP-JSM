-- +goose Up
-- Withholding Certificate (GLOSSARY: Withholding Certificate, label Bukti Potong, spec #144), owned
-- by finance: the PPh 23 a Customer withheld from one invoice in one Customer Payment, PENDING
-- until the Customer hands over its Bukti Potong. The Customer, Customer Payment and invoice are
-- sales' own, so they are kept as ids and as the numbers the certificate names them by, with no
-- foreign key across modules.

-- PPH23_PREPAID (PPh 23 Dibayar Dimuka) is the Account a withheld PPh 23 is debited to.
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY', 'PPH23_PREPAID'));

INSERT INTO core_permissions (code) VALUES
    ('withholding_certificate.read'),
    ('withholding_certificate.update');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('withholding_certificate.read'), ('withholding_certificate.update')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

CREATE TABLE fin_withholding_certificates (
    id                      UUID PRIMARY KEY DEFAULT uuidv7(),
    customer_id             UUID NOT NULL,
    customer_payment_id     UUID NOT NULL,
    customer_payment_number TEXT NOT NULL,
    -- The allocation of the payment that withheld it, which orders a payment's certificates.
    line_no                 INTEGER NOT NULL CHECK (line_no >= 1),
    invoice_kind            TEXT NOT NULL CHECK (invoice_kind IN ('SALES_INVOICE', 'OPENING_RECEIVABLE')),
    invoice_id              UUID NOT NULL,
    invoice_number          TEXT NOT NULL,
    -- The PPh 23 the Customer withheld, not what the system estimated.
    amount                  NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    -- The date of the Customer Payment: what the age of a certificate not yet received counts from.
    withheld_date           DATE NOT NULL,
    status                  TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RECEIVED')),
    number                  TEXT CHECK (number = btrim(number) AND number <> ''),
    received_date           DATE,
    received_at             TIMESTAMPTZ,
    received_by_user_id     UUID REFERENCES core_users (id),
    created_at              TIMESTAMPTZ NOT NULL,
    UNIQUE (customer_payment_id, line_no),
    UNIQUE (customer_payment_id, invoice_kind, invoice_id),
    -- Only a RECEIVED certificate carries the Customer's number and date and who recorded them.
    CHECK ((number IS NULL) = (status = 'PENDING')),
    CHECK ((received_date IS NULL) = (status = 'PENDING')),
    CHECK ((received_at IS NULL) = (status = 'PENDING')),
    CHECK ((received_by_user_id IS NULL) = (status = 'PENDING'))
);

CREATE INDEX fin_withholding_certificates_customer_idx ON fin_withholding_certificates (customer_id, withheld_date DESC);
CREATE INDEX fin_withholding_certificates_pending_idx ON fin_withholding_certificates (withheld_date) WHERE status = 'PENDING';

-- +goose Down
DROP TABLE fin_withholding_certificates;
DELETE FROM fin_account_mappings WHERE code = 'PPH23_PREPAID';
ALTER TABLE fin_account_mappings DROP CONSTRAINT fin_account_mappings_code_check;
ALTER TABLE fin_account_mappings ADD CONSTRAINT fin_account_mappings_code_check
    CHECK (code IN ('RETAINED_EARNINGS', 'AR_TRADE', 'PPN_OUT', 'OPENING_BALANCE_EQUITY'));
DELETE FROM core_role_permissions WHERE permission_code LIKE 'withholding_certificate.%';
DELETE FROM core_permissions WHERE code LIKE 'withholding_certificate.%';
