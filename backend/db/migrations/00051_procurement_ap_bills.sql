-- +goose Up
-- Tagihan Vendor (GLOSSARY: AP Bill, spec #436), owned by procurement. The Vendor Deposit will share
-- the table and its implementation, told apart by kind (ADR 0021), so kind is there from the start.
-- Account and Tax Code ids are kept without a foreign key to fin_ tables (ADR 0014); procurement
-- checks them through finance when it saves, submits and posts.

INSERT INTO core_permissions (code) VALUES
    ('ap_bill.create'),
    ('ap_bill.read'),
    ('ap_bill.submit'),
    ('ap_bill.post'),
    ('ap_bill.void');

-- Every migration that adds Permissions also grants them to the system ADMINISTRATOR
-- Role (see 00002_finance_accounts.sql).
INSERT INTO core_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM core_roles r
CROSS JOIN (VALUES
    ('ap_bill.create'), ('ap_bill.read'), ('ap_bill.submit'), ('ap_bill.post'), ('ap_bill.void')
) AS p (code)
WHERE r.is_system AND r.name = 'ADMINISTRATOR';

INSERT INTO core_document_sequences (document_type, format, reset_rule) VALUES
    ('AP_BILL', 'TV/{YYYY}/{MM}/{SEQ:4}', 'MONTHLY');

-- Draft codes may skip numbers (a rolled-back insert still consumes one); only the official
-- number given at posting is gapless.
CREATE SEQUENCE prc_ap_bill_draft_seq;

CREATE TABLE prc_ap_bills (
    id                          UUID PRIMARY KEY DEFAULT uuidv7(),
    kind                        TEXT NOT NULL CHECK (kind IN ('AP_BILL')),
    draft_code                  TEXT NOT NULL UNIQUE,
    number                      TEXT UNIQUE,
    status                      TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED')),
    vendor_id                   UUID NOT NULL REFERENCES prc_vendors (id),
    -- The number on the Vendor's own invoice.
    vendor_bill_number          TEXT NOT NULL CHECK (vendor_bill_number = btrim(vendor_bill_number) AND vendor_bill_number <> ''),
    bill_date                   DATE NOT NULL,
    -- The date of the Journal Entry and the number; never before the bill's own date (ADR 0021).
    posting_date                DATE NOT NULL CHECK (posting_date >= bill_date),
    due_date                    DATE NOT NULL CHECK (due_date >= bill_date),
    notes                       TEXT CHECK (notes = btrim(notes) AND notes <> ''),
    currency_code               TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    exchange_rate               NUMERIC(20, 6) NOT NULL CHECK (exchange_rate > 0),
    -- The Vendor and its Payment Term as billed, frozen on submit; null in a DRAFT.
    vendor_name                 TEXT,
    vendor_type                 TEXT CHECK (vendor_type IN ('COMPANY', 'INDIVIDUAL', 'GOVERNMENT')),
    vendor_npwp                 TEXT,
    vendor_nitku                TEXT,
    vendor_is_pkp               BOOLEAN,
    term_id                     UUID,
    term_net_days               INTEGER CHECK (term_net_days >= 0),
    term_discount_percent       NUMERIC(20, 6) CHECK (term_discount_percent > 0 AND term_discount_percent < 100),
    term_discount_days          INTEGER CHECK (term_discount_days >= 0),
    subtotal                    NUMERIC(20, 4) NOT NULL CHECK (subtotal >= 0),
    total_dpp                   NUMERIC(20, 4) NOT NULL CHECK (total_dpp >= 0),
    total_ppn                   NUMERIC(20, 4) NOT NULL CHECK (total_ppn >= 0),
    total                       NUMERIC(20, 4) NOT NULL CHECK (total = subtotal + total_ppn),
    -- PPh 23 withheld from the Vendor: Utang ke Vendor is total - total_pph23.
    total_pph23                 NUMERIC(20, 4) NOT NULL CHECK (total_pph23 >= 0),
    journal_entry_id            UUID,
    reversal_journal_entry_id   UUID,
    void_date                   DATE,
    void_reason                 TEXT,
    version                     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at                  TIMESTAMPTZ NOT NULL,
    created_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    updated_at                  TIMESTAMPTZ NOT NULL,
    updated_by_user_id          UUID NOT NULL REFERENCES core_users (id),
    submitted_at                TIMESTAMPTZ,
    submitted_by_user_id        UUID REFERENCES core_users (id),
    posted_at                   TIMESTAMPTZ,
    posted_by_user_id           UUID REFERENCES core_users (id),
    voided_at                   TIMESTAMPTZ,
    voided_by_user_id           UUID REFERENCES core_users (id),
    -- A DRAFT may carry the frozen Vendor and term for the moment of its submit; every other status must.
    CHECK (status = 'DRAFT' OR (vendor_name IS NOT NULL AND vendor_type IS NOT NULL AND vendor_is_pkp IS NOT NULL
                                AND term_id IS NOT NULL AND term_net_days IS NOT NULL)),
    CHECK ((term_discount_percent IS NULL AND term_discount_days IS NULL)
           OR (term_discount_percent IS NOT NULL AND term_discount_days IS NOT NULL AND term_net_days IS NOT NULL
               AND term_discount_days <= term_net_days)),
    -- Only a POSTED (or later VOIDED) bill carries its official number, its Journal Entry and who
    -- posted it; only a VOIDED one its reversal, void date and reason, and who voided it.
    CHECK ((number IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((journal_entry_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((posted_at IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((posted_by_user_id IS NULL) = (status IN ('DRAFT', 'SUBMITTED'))),
    CHECK ((submitted_at IS NULL) = (status = 'DRAFT')),
    CHECK ((submitted_by_user_id IS NULL) = (status = 'DRAFT')),
    CHECK ((reversal_journal_entry_id IS NULL) = (status <> 'VOIDED')),
    CHECK ((void_date IS NULL) = (status <> 'VOIDED')),
    CHECK ((void_reason IS NULL) = (status <> 'VOIDED')),
    CHECK ((voided_at IS NULL) = (status <> 'VOIDED')),
    CHECK ((voided_by_user_id IS NULL) = (status <> 'VOIDED'))
);

-- One Vendor's invoice is booked once: its number is unique, whatever its case, among the bills
-- that are on their way to the ledger or in it. A DRAFT may repeat it (the screen warns).
CREATE UNIQUE INDEX prc_ap_bills_vendor_bill_number_key
    ON prc_ap_bills (vendor_id, lower(vendor_bill_number)) WHERE status IN ('SUBMITTED', 'POSTED');
CREATE INDEX prc_ap_bills_vendor_idx ON prc_ap_bills (vendor_id, lower(vendor_bill_number));
CREATE INDEX prc_ap_bills_posting_date_idx ON prc_ap_bills (posting_date DESC, created_at DESC);
CREATE INDEX prc_ap_bills_term_idx ON prc_ap_bills (term_id) WHERE term_id IS NOT NULL;
-- Closing a Fiscal Period counts the SUBMITTED bills posted in it (ADR 0012).
CREATE INDEX prc_ap_bills_submitted_idx ON prc_ap_bills (posting_date) WHERE status = 'SUBMITTED';

CREATE TABLE prc_ap_bill_lines (
    id              UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Lines go with their draft when it is deleted; nothing else ever deletes a bill.
    ap_bill_id      UUID NOT NULL REFERENCES prc_ap_bills (id) ON DELETE CASCADE,
    line_no         INTEGER NOT NULL CHECK (line_no >= 1),
    description     TEXT NOT NULL CHECK (description = btrim(description) AND description <> ''),
    account_id      UUID NOT NULL,
    quantity        NUMERIC(20, 4) NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(20, 4) NOT NULL CHECK (unit_price >= 0),
    amount          NUMERIC(20, 4) NOT NULL CHECK (amount >= 0),
    tax_code_id     UUID,
    dpp_amount      NUMERIC(20, 4) NOT NULL CHECK (dpp_amount >= 0),
    ppn_amount      NUMERIC(20, 4) NOT NULL CHECK (ppn_amount >= 0),
    pph23_amount    NUMERIC(20, 4) NOT NULL CHECK (pph23_amount >= 0),
    cost_center_id  UUID REFERENCES core_cost_centers (id),
    UNIQUE (ap_bill_id, line_no),
    CHECK (tax_code_id IS NOT NULL OR (dpp_amount = 0 AND ppn_amount = 0 AND pph23_amount = 0))
);

-- +goose Down
DROP TABLE prc_ap_bill_lines;
DROP TABLE prc_ap_bills;
DROP SEQUENCE prc_ap_bill_draft_seq;
DELETE FROM core_document_sequences WHERE document_type = 'AP_BILL';
DELETE FROM core_role_permissions WHERE permission_code IN ('ap_bill.create', 'ap_bill.read', 'ap_bill.submit', 'ap_bill.post', 'ap_bill.void');
DELETE FROM core_permissions WHERE code IN ('ap_bill.create', 'ap_bill.read', 'ap_bill.submit', 'ap_bill.post', 'ap_bill.void');
