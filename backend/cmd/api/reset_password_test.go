package main

import (
	"bytes"
	"context"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func resetByCommand(t *testing.T, pool *pgxpool.Pool, args ...string) (string, error) {
	t.Helper()
	var out bytes.Buffer
	err := runResetPassword(context.Background(), pool, args, &out)
	return out.String(), err
}

func TestResetPasswordLetsALockedOutAdministratorLogInAgain(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	service := core.New(pool, time.Now)
	before, err := service.Login(ctx, "admin@jsm.co.id", adminPassword)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	for range 5 {
		_, _ = service.Login(ctx, "admin@jsm.co.id", "password-yang-salah")
	}

	out, err := resetByCommand(t, pool, "--email", "ADMIN@jsm.co.id")
	if err != nil {
		t.Fatalf("reset-password: %v", err)
	}

	password := regexp.MustCompile(`[a-z2-9]{4}(-[a-z2-9]{4}){3}`).FindString(out)
	if password == "" {
		t.Fatalf("output %q, want the temporary password", out)
	}
	if _, err := service.Authenticate(ctx, before.Token); !errors.Is(err, core.ErrUnauthenticated) {
		t.Errorf("Session from before: %v, want it ended", err)
	}
	if _, err := service.Login(ctx, "admin@jsm.co.id", adminPassword); !errors.Is(err, core.ErrInvalidCredentials) {
		t.Errorf("login with the password from before: %v, want it refused", err)
	}
	again, err := service.Login(ctx, "admin@jsm.co.id", password)
	if err != nil {
		t.Fatalf("login with the temporary password: %v", err)
	}
	if !again.User.MustChangePassword {
		t.Error("must_change_password = false after the reset")
	}
	var byNoUser bool
	if err := pool.QueryRow(ctx, "SELECT updated_by_user_id IS NULL AND version = 2 FROM core_users").Scan(&byNoUser); err != nil {
		t.Fatal(err)
	}
	if !byNoUser {
		t.Error("want the change recorded on version 2, made by no User")
	}
}

func TestResetPasswordRefusesAnUnknownEmailAnInactiveUserAndNoEmail(t *testing.T) {
	pool := testdb.New(t)
	if err := provision(t, pool, provisionArgs(), adminPassword); err != nil {
		t.Fatalf("provision: %v", err)
	}
	if _, err := pool.Exec(context.Background(), "UPDATE core_users SET is_active = false"); err != nil {
		t.Fatal(err)
	}

	for name, tc := range map[string]struct {
		args []string
		want string
	}{
		"unknown email": {[]string{"--email", "lain@jsm.co.id"}, `reset-password: tidak ada User dengan email "lain@jsm.co.id"`},
		"inactive User": {
			[]string{"--email", "admin@jsm.co.id"},
			"reset-password: Password User nonaktif tidak bisa di-reset. Aktifkan kembali User itu.",
		},
		"no email":    {nil, "--email"},
		"stray words": {[]string{"--email", "admin@jsm.co.id", "sekarang"}, "sekarang"},
	} {
		out, err := resetByCommand(t, pool, tc.args...)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: error %v, want it to say %q", name, err, tc.want)
		}
		if out != "" {
			t.Errorf("%s: output %q, want none", name, out)
		}
	}
}
