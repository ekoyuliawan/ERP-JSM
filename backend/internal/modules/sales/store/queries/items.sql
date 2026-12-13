-- name: ListItemSalesSettings :many
SELECT item_id, revenue_account_id, default_tax_code_id
FROM sls_item_sales_settings
WHERE item_id = ANY(@item_ids::uuid[]);

-- name: SaveItemSalesSettings :exec
INSERT INTO sls_item_sales_settings (item_id, revenue_account_id, default_tax_code_id)
VALUES (@item_id, @revenue_account_id, sqlc.narg(default_tax_code_id))
ON CONFLICT (item_id) DO UPDATE
SET revenue_account_id = EXCLUDED.revenue_account_id,
    default_tax_code_id = EXCLUDED.default_tax_code_id;
