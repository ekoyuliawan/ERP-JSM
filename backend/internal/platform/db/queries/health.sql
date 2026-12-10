-- name: Ping :one
-- A real query round-trip (not just a TCP/protocol ping) so /healthz fails when the
-- server accepts connections but cannot execute statements.
SELECT 1::int AS ok;
