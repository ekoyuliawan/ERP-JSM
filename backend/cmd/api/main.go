// Command api is the single ERP-JSM binary.
//
//	api serve       serve the API and the embedded SPA
//	api migrate up  apply pending schema migrations (never done implicitly by serve)
//	api provision   set up this Instance once (Company Settings, ADMINISTRATOR, first admin)
//	api reset-password --email <email>   give a User a Temporary Password
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	// The time zone database, so TZ (e.g. Asia/Jakarta, for the time an export is printed) works
	// on an image without one.
	_ "time/tzdata"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/config"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/migrate"
)

const usage = "usage: api <serve | migrate up | provision [flags] | reset-password --email <email>>"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := run(ctx, os.Args[1:], os.Stdin, os.Stdout)
	stop()
	if err != nil {
		slog.Error("api", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, stdin io.Reader, stdout io.Writer) error {
	if len(args) == 0 {
		return errors.New(usage)
	}
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	pool, err := db.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	switch args[0] {
	case "serve":
		return serve(ctx, cfg, pool)
	case "migrate":
		return runMigrate(ctx, pool, args[1:], stdout)
	case "provision":
		return runProvision(ctx, pool, args[1:], stdin, stdout)
	case "reset-password":
		return runResetPassword(ctx, pool, args[1:], stdout)
	default:
		return fmt.Errorf("unknown subcommand %q; %s", args[0], usage)
	}
}

func runMigrate(ctx context.Context, pool *pgxpool.Pool, args []string, stdout io.Writer) error {
	if len(args) != 1 || args[0] != "up" {
		return errors.New("usage: api migrate up")
	}
	applied, err := migrate.Up(ctx, pool)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(stdout, "%d migrasi diterapkan\n", applied)
	return err
}
