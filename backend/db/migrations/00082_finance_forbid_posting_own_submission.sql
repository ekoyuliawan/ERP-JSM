-- +goose Up
-- The company setting that keeps a submitter from posting their own Source Document (#591). It lives
-- with the Approval Settings, which only an Administrator changes, and is off for every Instance.
ALTER TABLE fin_approval_settings
    ADD COLUMN forbid_posting_own_submission BOOLEAN NOT NULL DEFAULT FALSE;

-- +goose Down
ALTER TABLE fin_approval_settings
    DROP COLUMN forbid_posting_own_submission;
