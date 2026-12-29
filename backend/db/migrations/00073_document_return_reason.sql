-- +goose Up
-- The last time a Source Document was sent back to DRAFT: by whom, when, and why (#532). The reason
-- is required of anyone but the submitter, which the lifecycle holds, not the table. A later submit
-- keeps the record; a document returned before this migration has none.
ALTER TABLE fin_manual_journals
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT fin_manual_journals_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE fin_cash_movements
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT fin_cash_movements_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE fin_cash_transfers
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT fin_cash_transfers_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE sls_sales_invoices
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT sls_sales_invoices_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE sls_opening_receivables
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT sls_opening_receivables_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE sls_customer_payments
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT sls_customer_payments_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE sls_credit_notes
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT sls_credit_notes_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE sls_customer_refunds
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT sls_customer_refunds_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE prc_ap_bills
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT prc_ap_bills_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE prc_vendor_payments
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT prc_vendor_payments_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));
ALTER TABLE prc_opening_payables
    ADD COLUMN returned_at         TIMESTAMPTZ,
    ADD COLUMN returned_by_user_id UUID REFERENCES core_users (id),
    ADD COLUMN return_reason       TEXT CHECK (return_reason = btrim(return_reason) AND return_reason <> ''),
    ADD CONSTRAINT prc_opening_payables_returned_check
        CHECK ((returned_at IS NULL) = (returned_by_user_id IS NULL) AND (return_reason IS NULL OR returned_at IS NOT NULL));

-- +goose Down
ALTER TABLE prc_opening_payables
    DROP CONSTRAINT prc_opening_payables_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE prc_vendor_payments
    DROP CONSTRAINT prc_vendor_payments_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE prc_ap_bills
    DROP CONSTRAINT prc_ap_bills_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE sls_customer_refunds
    DROP CONSTRAINT sls_customer_refunds_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE sls_credit_notes
    DROP CONSTRAINT sls_credit_notes_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE sls_customer_payments
    DROP CONSTRAINT sls_customer_payments_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE sls_opening_receivables
    DROP CONSTRAINT sls_opening_receivables_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE sls_sales_invoices
    DROP CONSTRAINT sls_sales_invoices_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE fin_cash_transfers
    DROP CONSTRAINT fin_cash_transfers_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE fin_cash_movements
    DROP CONSTRAINT fin_cash_movements_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
ALTER TABLE fin_manual_journals
    DROP CONSTRAINT fin_manual_journals_returned_check,
    DROP COLUMN return_reason,
    DROP COLUMN returned_by_user_id,
    DROP COLUMN returned_at;
