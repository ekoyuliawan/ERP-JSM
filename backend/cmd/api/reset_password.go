package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// runResetPassword is the way back in when no one can log in (ADR 0020): whoever may run it on
// the server already has full access, so it asks for no other proof.
func runResetPassword(ctx context.Context, pool *pgxpool.Pool, args []string, stdout io.Writer) error {
	flags := flag.NewFlagSet("reset-password", flag.ContinueOnError)
	// Parse says what is wrong in its error; its own printing would reach stdout.
	flags.SetOutput(io.Discard)
	email := flags.String("email", "", "email User yang passwordnya di-reset")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("reset-password: %w", err)
	}
	if flags.NArg() > 0 {
		return fmt.Errorf("reset-password: argumen tidak dikenal %q", flags.Args())
	}
	if strings.TrimSpace(*email) == "" {
		return errors.New("reset-password: isi --email <email User>")
	}

	reset, err := core.New(pool, time.Now).ResetPasswordByEmail(ctx, *email)
	// Whoever types the command reads why it was refused, without the layers it came through.
	if refused, ok := errors.AsType[*core.ValidationError](err); ok {
		return errors.New("reset-password: " + refused.Fields[0].Message)
	}
	if unknown, ok := errors.AsType[*core.NotFoundError](err); ok {
		return fmt.Errorf("reset-password: %w", unknown)
	}
	if err != nil {
		return fmt.Errorf("reset-password: %w", err)
	}
	_, err = fmt.Fprintf(stdout,
		"Password sementara untuk %s: %s\nUser itu wajib menggantinya saat login. Semua sesinya sudah diakhiri.\n",
		reset.Email, reset.TemporaryPassword)
	return err
}
