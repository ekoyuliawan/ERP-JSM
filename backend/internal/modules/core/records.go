package core

import (
	"context"
	"errors"
	"math"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Helpers every module shares to keep its master records: paged lists, searches, unique codes
// and optimistic locking.

// ReadSnapshot runs fn in one read-only REPEATABLE READ transaction, so a page and its total
// always describe the same data.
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

// MissingVersion is the field error of a change that did not send the version it edited:
// versions start at 1, so 0 means none was sent.
func MissingVersion(edited int) []FieldError {
	if edited >= 1 {
		return nil
	}
	return []FieldError{{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"}}
}

// IsCurrentVersion reports whether the version a client edited is still the stored one. No
// stored version lies outside 1..int32, so such an edited version is always stale.
func IsCurrentVersion(edited int, current int32) bool {
	return edited >= 1 && edited <= math.MaxInt32 && int32(edited) == current
}
