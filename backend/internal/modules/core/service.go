package core

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/currency"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

const (
	administratorRole = "ADMINISTRATOR"
	sessionLifetime   = 7 * 24 * time.Hour
	sessionTokenBytes = 32
	passwordMinChars  = 12
	passwordMaxChars  = 128

	companySettingsPrimaryKey = "core_company_settings_pkey"
	uniqueViolation           = "23505"
)

var (
	npwpPattern  = regexp.MustCompile(`^[0-9]{16}$`)
	nitkuPattern = regexp.MustCompile(`^[0-9]{22}$`)
)

type service struct {
	pool *pgxpool.Pool
	q    *store.Queries
	now  func() time.Time
}

// New returns the core Service. now is injected so expiry rules can be tested without sleeping.
func New(pool *pgxpool.Pool, now func() time.Time) Service {
	return &service{pool: pool, q: store.New(pool), now: now}
}

func (s *service) Provision(ctx context.Context, in ProvisionInput) error {
	in = normalizeProvisionInput(in)
	if err := validateProvisionInput(in); err != nil {
		return err
	}
	passwordHash, err := hashPassword(in.AdminPassword)
	if err != nil {
		return err
	}
	var nitku *string
	if in.NITKU != "" {
		nitku = &in.NITKU
	}
	now := s.now()

	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		err := q.InsertCompanySettings(ctx, store.InsertCompanySettingsParams{
			LegalName:        in.LegalName,
			Npwp:             in.NPWP,
			Nitku:            nitku,
			BaseCurrencyCode: in.BaseCurrencyCode,
			UpdatedAt:        now,
		})
		if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok &&
			pgErr.Code == uniqueViolation && pgErr.ConstraintName == companySettingsPrimaryKey {
			return ErrAlreadyProvisioned
		}
		if err != nil {
			return fmt.Errorf("create company settings: %w", err)
		}

		roleID, err := q.InsertSystemRole(ctx, administratorRole)
		if err != nil {
			return fmt.Errorf("create %s role: %w", administratorRole, err)
		}
		if err := q.GrantEntireCatalog(ctx, roleID); err != nil {
			return fmt.Errorf("grant permission catalog: %w", err)
		}
		userID, err := q.InsertUser(ctx, store.InsertUserParams{
			Email:        in.AdminEmail,
			PasswordHash: passwordHash,
			CreatedAt:    now,
		})
		if err != nil {
			return fmt.Errorf("create admin user: %w", err)
		}
		if err := q.AssignRole(ctx, store.AssignRoleParams{UserID: userID, RoleID: roleID}); err != nil {
			return fmt.Errorf("assign %s role: %w", administratorRole, err)
		}
		return nil
	})
}

func normalizeProvisionInput(in ProvisionInput) ProvisionInput {
	in.LegalName = strings.TrimSpace(in.LegalName)
	in.NPWP = strings.TrimSpace(in.NPWP)
	in.NITKU = strings.TrimSpace(in.NITKU)
	in.BaseCurrencyCode = strings.ToUpper(strings.TrimSpace(in.BaseCurrencyCode))
	in.AdminEmail = strings.TrimSpace(in.AdminEmail)
	return in
}

func validateProvisionInput(in ProvisionInput) error {
	var fields []FieldError
	add := func(field, message string) {
		fields = append(fields, FieldError{Field: field, Message: message})
	}
	if in.LegalName == "" {
		add("legal_name", "wajib diisi")
	}
	if !npwpPattern.MatchString(in.NPWP) {
		add("npwp", "harus 16 digit angka")
	}
	if in.NITKU != "" && !nitkuPattern.MatchString(in.NITKU) {
		add("nitku", "harus 22 digit angka")
	}
	if !isISOCurrency(in.BaseCurrencyCode) {
		add("base_currency_code", "harus kode mata uang ISO 4217, misal IDR")
	}
	if !isPlainEmail(in.AdminEmail) {
		add("admin_email", "harus alamat email yang valid")
	}
	if n := utf8.RuneCountInString(in.AdminPassword); n < passwordMinChars || n > passwordMaxChars {
		add("admin_password", fmt.Sprintf("harus %d–%d karakter", passwordMinChars, passwordMaxChars))
	}
	if len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	return nil
}

// ISO 4217 X-codes are precious metals, fund units and test codes, not currencies a
// company keeps its books in.
func isISOCurrency(code string) bool {
	if len(code) != 3 || strings.HasPrefix(code, "X") {
		return false
	}
	_, err := currency.ParseISO(code)
	return err == nil
}

// isPlainEmail accepts a bare address only: "Admin <a@b.co>" parses as an email but is
// not what an operator means to store as a login.
func isPlainEmail(email string) bool {
	addr, err := mail.ParseAddress(email)
	return err == nil && addr.Address == email
}

func (s *service) Login(ctx context.Context, email, password string) (LoginResult, error) {
	user, err := s.q.FindUserForLogin(ctx, strings.TrimSpace(email))
	if errors.Is(err, pgx.ErrNoRows) {
		hash, hashErr := dummyHash()
		if hashErr != nil {
			return LoginResult{}, hashErr
		}
		_, _ = verifyPassword(password, hash)
		return LoginResult{}, ErrInvalidCredentials
	}
	if err != nil {
		return LoginResult{}, fmt.Errorf("find user: %w", err)
	}

	ok, err := verifyPassword(password, user.PasswordHash)
	if err != nil {
		return LoginResult{}, fmt.Errorf("verify password of user %s: %w", user.ID, err)
	}
	if !ok {
		return LoginResult{}, ErrInvalidCredentials
	}

	token, err := newSessionToken()
	if err != nil {
		return LoginResult{}, err
	}
	now := s.now()
	expiresAt := now.Add(sessionLifetime)
	err = s.q.InsertSession(ctx, store.InsertSessionParams{
		TokenHash: hashToken(token),
		UserID:    user.ID,
		CreatedAt: now,
		ExpiresAt: expiresAt,
	})
	if err != nil {
		return LoginResult{}, fmt.Errorf("create session: %w", err)
	}
	return LoginResult{
		Token:     token,
		ExpiresAt: expiresAt,
		User:      User{ID: user.ID, Email: user.Email},
	}, nil
}

func (s *service) Authenticate(ctx context.Context, token SessionToken) (User, error) {
	if token == "" {
		return User{}, ErrUnauthenticated
	}
	row, err := s.q.FindSessionUser(ctx, store.FindSessionUserParams{TokenHash: hashToken(token), Now: s.now()})
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrUnauthenticated
	}
	if err != nil {
		return User{}, fmt.Errorf("find session: %w", err)
	}
	return User{ID: row.ID, Email: row.Email}, nil
}

func (s *service) Logout(ctx context.Context, token SessionToken) error {
	err := s.q.RevokeSession(ctx, store.RevokeSessionParams{TokenHash: hashToken(token), Now: s.now()})
	if err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

func newSessionToken() (SessionToken, error) {
	raw := make([]byte, sessionTokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate session token: %w", err)
	}
	return SessionToken(base64.RawURLEncoding.EncodeToString(raw)), nil
}

func hashToken(token SessionToken) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
