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

// lockNotAvailable is the SQLSTATE of a lock asked for with NOWAIT while another holds it.
const lockNotAvailable = "55P03"

// TextOf is the text of a nullable column, "" for NULL.
func TextOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// ReadSnapshot runs fn in one read-only REPEATABLE READ transaction, so a page and its total,
// or a report and its parts, always describe the same data.
func ReadSnapshot(ctx context.Context, pool *pgxpool.Pool, fn func(pgx.Tx) error) error {
	return pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, fn)
}

// ReadPage reads one page of a list and what counts or adds up everything that matches (its total,
// or the summary of a list) in one snapshot, so it always describes the listed items.
func ReadPage[Row, Count any](
	ctx context.Context,
	pool *pgxpool.Pool,
	list func(tx pgx.Tx) ([]Row, error),
	count func(tx pgx.Tx) (Count, error),
) ([]Row, Count, error) {
	var (
		rows  []Row
		total Count
	)
	err := ReadSnapshot(ctx, pool, func(tx pgx.Tx) error {
		var err error
		if rows, err = list(tx); err != nil {
			return err
		}
		total, err = count(tx)
		return err
	})
	return rows, total, err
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

// IsLockNotAvailable reports whether err is a NOWAIT lock that found its row held.
func IsLockNotAvailable(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == lockNotAvailable
}
