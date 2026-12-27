-- +goose Up
-- Tax adjustments and Bill Deductions of Tagihan Vendor (#443, spec #436). ppn_amount and
-- pph23_amount stay what the bill posts; the flags say the User changed them, so working the
-- line out again leaves them.
ALTER TABLE prc_ap_bill_lines
    ADD COLUMN ppn_overridden   BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN pph23_overridden BOOLEAN NOT NULL DEFAULT FALSE,
    -- PPN that cannot be credited is part of what the line costs, debited to the line's Account.
    ADD COLUMN ppn_creditable   BOOLEAN NOT NULL DEFAULT TRUE,
    ADD CONSTRAINT prc_ap_bill_lines_pph23_override_check CHECK (NOT pph23_overridden OR pph23_amount <= amount);

ALTER TABLE prc_ap_bills
    -- Utang ke Vendor is total - total_pph23 - total_deductions.
    ADD COLUMN total_deductions NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0);

CREATE TABLE prc_ap_bill_deductions (
    id              UUID PRIMARY KEY DEFAULT uuidv7(),
    -- Deductions go with their draft when it is deleted, like its lines.
    ap_bill_id      UUID NOT NULL REFERENCES prc_ap_bills (id) ON DELETE CASCADE,
    line_no         INTEGER NOT NULL CHECK (line_no >= 1),
    description     TEXT NOT NULL CHECK (description = btrim(description) AND description <> ''),
    -- Kept without a foreign key to fin_ tables, as the lines' is (ADR 0014).
    account_id      UUID NOT NULL,
    amount          NUMERIC(20, 4) NOT NULL CHECK (amount > 0),
    cost_center_id  UUID REFERENCES core_cost_centers (id),
    UNIQUE (ap_bill_id, line_no)
);

-- +goose Down
DROP TABLE prc_ap_bill_deductions;
ALTER TABLE prc_ap_bills DROP COLUMN total_deductions;
ALTER TABLE prc_ap_bill_lines
    DROP CONSTRAINT prc_ap_bill_lines_pph23_override_check,
    DROP COLUMN ppn_overridden,
    DROP COLUMN pph23_overridden,
    DROP COLUMN ppn_creditable;
