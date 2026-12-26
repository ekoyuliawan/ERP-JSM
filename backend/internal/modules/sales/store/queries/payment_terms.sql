-- name: PaymentTermReferenced :one
-- Whether a Customer refers to the term, or a submitted invoice was made under it: finance then
-- keeps its numbers as they are.
SELECT (EXISTS (SELECT 1 FROM sls_customers WHERE payment_term_id = @id)
    OR EXISTS (SELECT 1 FROM sls_sales_invoices WHERE term_id = @id))::boolean;
