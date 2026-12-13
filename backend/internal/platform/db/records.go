package db

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// uniqueViolation is the SQLSTATE of a broken unique constraint or index.
const uniqueViolation = "23505"

// ReadSnapshot runs fn in one read-only REPEATABLE READ transaction, so a page and its total,
// or a report and its parts, always describe the same data.
func ReadSnapshot(ctx context.Context, pool *pgxpool.Pool, fn func(pgx.Tx) error) error {
	return pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, fn)
}

// likeEscaper keeps what a User searches for literal: % and _ are not wildcards to them.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// SearchPattern is what a User searched for, trimmed and escaped for ILIKE; nil when blank,
// which a list query reads as no search.
func SearchPattern(search string) *string {
	trimmed := strings.TrimSpace(search)
	if trimmed == "" {
		return nil
	}
	escaped := likeEscaper.Replace(trimmed)
	return &escaped
}

// IsUniqueViolation reports whether err broke the unique constraint or index named constraint,
// e.g. a code already taken.
func IsUniqueViolation(err error, constraint string) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == uniqueViolation && pgErr.ConstraintName == constraint
}
