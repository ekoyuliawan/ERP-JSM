package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/term"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// runProvision deliberately has no password flag: arguments end up in shell history and
// the process list, so the password only ever comes from a prompt or stdin (ADR 0006).
func runProvision(ctx context.Context, pool *pgxpool.Pool, args []string, stdin io.Reader, stdout io.Writer) error {
	var in core.ProvisionInput
	flags := flag.NewFlagSet("provision", flag.ContinueOnError)
	flags.SetOutput(stdout)
	flags.StringVar(&in.LegalName, "legal-name", "", "nama legal PT")
	flags.StringVar(&in.NPWP, "npwp", "", "NPWP badan, 16 digit")
	flags.StringVar(&in.NITKU, "nitku", "", "NITKU, 22 digit (opsional)")
	flags.StringVar(&in.BaseCurrencyCode, "base-currency", "", "kode ISO 4217 Base Currency, misal IDR")
	flags.StringVar(&in.AdminEmail, "admin-email", "", "email administrator pertama")
	flags.StringVar(&in.AdminName, "admin-name", "", "nama administrator pertama (opsional, tanpa ini sama dengan email)")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("provision: %w", err)
	}
	if flags.NArg() > 0 {
		return fmt.Errorf("provision: argumen tidak dikenal %q", flags.Args())
	}

	password, err := readAdminPassword(stdin, stdout)
	if err != nil {
		return err
	}
	in.AdminPassword = password

	if err := core.New(pool, time.Now).Provision(ctx, in); err != nil {
		return fmt.Errorf("provision: %w", err)
	}
	_, err = fmt.Fprintf(stdout, "Instance %q siap; administrator %s dapat login.\n", in.LegalName, in.AdminEmail)
	return err
}

func readAdminPassword(stdin io.Reader, stdout io.Writer) (string, error) {
	if f, ok := stdin.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		return promptPassword(f, stdout)
	}
	line, err := bufio.NewReader(stdin).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", fmt.Errorf("read admin password from stdin: %w", err)
	}
	return strings.TrimRight(line, "\r\n"), nil
}

func promptPassword(tty *os.File, stdout io.Writer) (string, error) {
	read := func(prompt string) (string, error) {
		if _, err := fmt.Fprint(stdout, prompt); err != nil {
			return "", fmt.Errorf("write password prompt: %w", err)
		}
		b, err := term.ReadPassword(int(tty.Fd()))
		_, _ = fmt.Fprintln(stdout)
		if err != nil {
			return "", fmt.Errorf("read admin password: %w", err)
		}
		return string(b), nil
	}
	password, err := read("Password administrator: ")
	if err != nil {
		return "", err
	}
	confirm, err := read("Ulangi password: ")
	if err != nil {
		return "", err
	}
	if password != confirm {
		return "", errors.New("provision: kedua password tidak sama")
	}
	return password, nil
}
