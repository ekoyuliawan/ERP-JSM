-- +goose Up
-- Whether a Customer withholds PPh 23 when it pays (GLOSSARY: Pemotong PPh 23). Most do not, so
-- every Customer starts as one that does not.
ALTER TABLE sls_customers ADD COLUMN withholds_pph23 BOOLEAN NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE sls_customers DROP COLUMN withholds_pph23;
