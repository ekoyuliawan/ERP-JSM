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

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/currency"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const (
	administratorRole = "ADMINISTRATOR"
	sessionLifetime   = 7 * 24 * time.Hour
	sessionIdleLimit  = 8 * time.Hour
	maxLoginFailures  = 5
	lockoutDuration   = 15 * time.Minute
	sessionTokenBytes = 32

	companySettingsPrimaryKey = "core_company_settings_pkey"
	// maxPaymentInstructions matches the column CHECK: room for several bank accounts.
	maxPaymentInstructions = 1000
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
		if db.IsUniqueViolation(err, companySettingsPrimaryKey) {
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
			Name:         in.AdminName,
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
	in.AdminName = strings.TrimSpace(in.AdminName)
	if in.AdminName == "" {
		in.AdminName = nameFromEmail(in.AdminEmail)
	}
	return in
}

// nameFromEmail cuts as the migration that named the existing Users did.
func nameFromEmail(email string) string {
	runes := []rune(email)
	return strings.TrimSpace(string(runes[:min(len(runes), MaxShortText)]))
}

func validateProvisionInput(in ProvisionInput) error {
	fields := companyIdentityErrors(in.LegalName, in.NPWP, in.NITKU)
	add := func(field, message string) {
		fields = append(fields, FieldError{Field: field, Message: message})
	}
	if !isISOCurrency(in.BaseCurrencyCode) {
		add("base_currency_code", "harus kode mata uang ISO 4217, misal IDR")
	}
	if !isPlainEmail(in.AdminEmail) {
		add("admin_email", "harus alamat email yang valid")
	}
	fields = AppendTooLong(fields, "admin_name", in.AdminName, MaxShortText)
	if problem := passwordProblem(in.AdminPassword, in.AdminEmail, in.AdminName); problem != "" {
		add("admin_password", problem)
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

// Login holds a row lock on the User for the whole attempt, so concurrent guesses are
// checked one after another: a burst of parallel requests cannot get more than
// maxLoginFailures password checks in before the lock is recorded.
func (s *service) Login(ctx context.Context, email, password string) (LoginResult, error) {
	var result LoginResult
	var rejected bool
	// A rejected attempt still commits, because its failure count must be kept.
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		result, rejected, err = s.attemptLogin(ctx, s.q.WithTx(tx), strings.TrimSpace(email), password)
		return err
	})
	if err != nil {
		return LoginResult{}, err
	}
	if rejected {
		return LoginResult{}, ErrInvalidCredentials
	}
	return result, nil
}

func (s *service) attemptLogin(ctx context.Context, q *store.Queries, email, password string) (LoginResult, bool, error) {
	now := s.now()
	user, err := q.LockUserForLogin(ctx, email)
	if errors.Is(err, pgx.ErrNoRows) {
		return LoginResult{}, true, spendDummyHash(password)
	}
	if err != nil {
		return LoginResult{}, false, fmt.Errorf("find user: %w", err)
	}
	// A locked User is answered exactly like a wrong password, after the same hashing
	// work, so neither the response nor its timing reveals the lock.
	if user.LockedUntil != nil && now.Before(*user.LockedUntil) {
		return LoginResult{}, true, spendDummyHash(password)
	}

	ok, err := verifyPassword(password, user.PasswordHash)
	if err != nil {
		return LoginResult{}, false, fmt.Errorf("verify password of user %s: %w", user.ID, err)
	}
	if !ok {
		if err := recordFailedPassword(ctx, q, user.ID, now); err != nil {
			return LoginResult{}, false, err
		}
		return LoginResult{}, true, nil
	}
	if !user.IsActive {
		return LoginResult{}, true, nil
	}
	if err := q.ResetFailedLogins(ctx, user.ID); err != nil {
		return LoginResult{}, false, fmt.Errorf("reset failed logins: %w", err)
	}
	permissions, err := effectivePermissions(ctx, q, user.ID)
	if err != nil {
		return LoginResult{}, false, err
	}

	token, err := newSessionToken()
	if err != nil {
		return LoginResult{}, false, err
	}
	expiresAt := now.Add(sessionLifetime)
	err = q.InsertSession(ctx, store.InsertSessionParams{
		TokenHash: hashToken(token),
		UserID:    user.ID,
		CreatedAt: now,
		ExpiresAt: expiresAt,
	})
	if err != nil {
		return LoginResult{}, false, fmt.Errorf("create session: %w", err)
	}
	return LoginResult{
		Token:     token,
		ExpiresAt: expiresAt,
		User: User{
			ID: user.ID, Email: user.Email, Name: user.Name,
			MustChangePassword: user.MustChangePassword, Permissions: permissions,
		},
	}, false, nil
}

// recordFailedPassword counts a wrong password, at login or at a change of password alike.
func recordFailedPassword(ctx context.Context, q *store.Queries, userID uuid.UUID, now time.Time) error {
	err := q.RecordFailedLogin(ctx, store.RecordFailedLoginParams{
		ID:          userID,
		MaxFailures: maxLoginFailures,
		LockedUntil: now.Add(lockoutDuration),
	})
	if err != nil {
		return fmt.Errorf("record failed login: %w", err)
	}
	return nil
}

// ChangePassword holds the row lock Login holds, so guesses at the current password are
// checked one after another and count towards the same lock.
func (s *service) ChangePassword(ctx context.Context, change PasswordChange) error {
	var refused *ValidationError
	// A refused change still commits, because a wrong current password must stay counted.
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		refused, err = s.attemptPasswordChange(ctx, s.q.WithTx(tx), change)
		return err
	})
	if err != nil {
		return fmt.Errorf("change password of user %s: %w", change.UserID, err)
	}
	if refused != nil {
		return refused
	}
	return nil
}

func (s *service) attemptPasswordChange(ctx context.Context, q *store.Queries, change PasswordChange) (*ValidationError, error) {
	refuse := func(field, message string) (*ValidationError, error) {
		return &ValidationError{Fields: []FieldError{{Field: field, Message: message}}}, nil
	}
	user, err := q.LockUserForPasswordChange(ctx, change.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrUnauthenticated
	}
	if err != nil {
		return nil, fmt.Errorf("lock user: %w", err)
	}
	// Asked under the lock: a change made meanwhile from another Session has ended this one.
	kept := hashToken(change.Session)
	live, err := q.IsSessionLive(ctx, kept)
	if err != nil {
		return nil, fmt.Errorf("find session: %w", err)
	}
	if !live || !user.IsActive {
		return nil, ErrUnauthenticated
	}
	now := s.now()
	if user.LockedUntil != nil && now.Before(*user.LockedUntil) {
		return refuse("current_password", fmt.Sprintf(
			"terlalu sering salah, coba lagi setelah %d menit", int(lockoutDuration.Minutes())))
	}
	ok, err := verifyPassword(change.Current, user.PasswordHash)
	if err != nil {
		return nil, fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		if err := recordFailedPassword(ctx, q, change.UserID, now); err != nil {
			return nil, err
		}
		return refuse("current_password", "password lama salah")
	}
	if err := q.ResetFailedLogins(ctx, change.UserID); err != nil {
		return nil, fmt.Errorf("reset failed logins: %w", err)
	}
	if problem := passwordProblem(change.New, user.Email, user.Name); problem != "" {
		return refuse("new_password", problem)
	}
	if change.New == change.Current {
		return refuse("new_password", "harus berbeda dari password lama")
	}
	hash, err := hashPassword(change.New)
	if err != nil {
		return nil, err
	}
	if err := q.SetUserPassword(ctx, store.SetUserPasswordParams{ID: change.UserID, PasswordHash: hash}); err != nil {
		return nil, fmt.Errorf("save password: %w", err)
	}
	err = q.RevokeOtherSessionsOfUser(ctx, store.RevokeOtherSessionsOfUserParams{
		UserID: change.UserID, KeptTokenHash: kept, Now: now,
	})
	if err != nil {
		return nil, fmt.Errorf("revoke other sessions: %w", err)
	}
	return nil, nil
}

// spendDummyHash costs the same time as a real password check, for login attempts that
// are rejected without comparing a password (unknown email, locked User).
func spendDummyHash(password string) error {
	hash, err := dummyHash()
	if err != nil {
		return fmt.Errorf("prepare dummy password hash: %w", err)
	}
	_, _ = verifyPassword(password, hash)
	return nil
}

func (s *service) Authenticate(ctx context.Context, token SessionToken) (User, error) {
	if token == "" {
		return User{}, ErrUnauthenticated
	}
	now := s.now()
	row, err := s.q.TouchSession(ctx, store.TouchSessionParams{
		TokenHash:  hashToken(token),
		Now:        now,
		IdleCutoff: now.Add(-sessionIdleLimit),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrUnauthenticated
	}
	if err != nil {
		return User{}, fmt.Errorf("find session: %w", err)
	}
	permissions, err := effectivePermissions(ctx, s.q, row.ID)
	if err != nil {
		return User{}, err
	}
	return User{
		ID: row.ID, Email: row.Email, Name: row.Name,
		MustChangePassword: row.MustChangePassword, Permissions: permissions,
	}, nil
}

func effectivePermissions(ctx context.Context, q *store.Queries, userID uuid.UUID) ([]Permission, error) {
	codes, err := q.ListEffectivePermissions(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("list permissions of user %s: %w", userID, err)
	}
	permissions := make([]Permission, 0, len(codes))
	for _, code := range codes {
		permissions = append(permissions, Permission(code))
	}
	return permissions, nil
}

func (s *service) CompanySettings(ctx context.Context) (CompanySettings, error) {
	return readCompanySettings(ctx, s.q)
}

func (s *service) UpdateCompanySettings(ctx context.Context, by uuid.UUID, change CompanySettingsChange) (CompanySettings, error) {
	change = normalizeCompanySettingsChange(change)
	fields := companyIdentityErrors(change.LegalName, change.NPWP, change.NITKU)
	fields = AppendTooLong(fields, "payment_instructions", change.PaymentInstructions, maxPaymentInstructions)
	fields = AppendTooLong(fields, "signatory_name", change.SignatoryName, MaxShortText)
	fields = AppendTooLong(fields, "signatory_title", change.SignatoryTitle, MaxShortText)
	fields = AppendTooLong(fields, "signing_city", change.SigningCity, MaxShortText)
	fields = AppendTooLong(fields, "phone", change.Phone, MaxShortText)
	fields = AppendTooLong(fields, "email", change.Email, MaxShortText)
	if change.Email != "" && !isPlainEmail(change.Email) {
		fields = append(fields, FieldError{Field: "email", Message: "harus alamat email yang valid"})
	}
	if change.FiscalYearStartMonth < time.January || change.FiscalYearStartMonth > time.December {
		fields = append(fields, FieldError{Field: "fiscal_year_start_month", Message: "harus antara 1 dan 12"})
	}
	fields = append(fields, VersionViolations(change.Version)...)
	if len(fields) > 0 {
		return CompanySettings{}, &ValidationError{Fields: fields}
	}
	var settings CompanySettings
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockCompanySettings(ctx)
		if err != nil {
			return fmt.Errorf("lock company settings: %w", err)
		}
		if !IsCurrentVersion(change.Version, current.Version) {
			return ErrCompanySettingsVersionConflict
		}
		if current.FiscalYearStartMonthLocked && time.Month(current.FiscalYearStartMonth) != change.FiscalYearStartMonth {
			return &ValidationError{Fields: []FieldError{{
				Field:   "fiscal_year_start_month",
				Message: "tidak dapat diubah karena Periode Fiskal sudah dibuat",
			}}}
		}
		updated, err := q.UpdateCompanySettings(ctx, store.UpdateCompanySettingsParams{
			LegalName:            change.LegalName,
			Npwp:                 change.NPWP,
			Nitku:                optionalText(change.NITKU),
			Address:              change.Address,
			PaymentInstructions:  optionalText(change.PaymentInstructions),
			SignatoryName:        optionalText(change.SignatoryName),
			SignatoryTitle:       optionalText(change.SignatoryTitle),
			SigningCity:          optionalText(change.SigningCity),
			Phone:                optionalText(change.Phone),
			Email:                optionalText(change.Email),
			FiscalYearStartMonth: int16(change.FiscalYearStartMonth), //nolint:gosec // checked to be 1-12 above
			UpdatedAt:            s.now(),
			UpdatedByUserID:      &by,
			Version:              int32(change.Version),
		})
		if err != nil {
			return fmt.Errorf("update company settings: %w", err)
		}
		if updated == 0 {
			return ErrCompanySettingsVersionConflict
		}
		settings, err = readCompanySettings(ctx, q)
		return err
	})
	if err != nil {
		return CompanySettings{}, fmt.Errorf("save company settings: %w", err)
	}
	return settings, nil
}

func (s *service) LockFiscalYearStart(ctx context.Context, tx pgx.Tx) (time.Month, error) {
	month, err := s.q.WithTx(tx).LockFiscalYearStartMonth(ctx)
	if err != nil {
		return 0, fmt.Errorf("lock fiscal year start month: %w", err)
	}
	return time.Month(month), nil
}

func (s *service) BaseCurrencyCode(ctx context.Context, tx pgx.Tx) (string, error) {
	code, err := s.q.WithTx(tx).GetBaseCurrencyCode(ctx)
	if err != nil {
		return "", fmt.Errorf("read base currency: %w", err)
	}
	return code, nil
}

func normalizeCompanySettingsChange(change CompanySettingsChange) CompanySettingsChange {
	change.LegalName = strings.TrimSpace(change.LegalName)
	change.NPWP = strings.TrimSpace(change.NPWP)
	change.NITKU = strings.TrimSpace(change.NITKU)
	change.Address = strings.TrimSpace(change.Address)
	change.PaymentInstructions = strings.TrimSpace(change.PaymentInstructions)
	change.SignatoryName = strings.TrimSpace(change.SignatoryName)
	change.SignatoryTitle = strings.TrimSpace(change.SignatoryTitle)
	change.SigningCity = strings.TrimSpace(change.SigningCity)
	change.Phone = strings.TrimSpace(change.Phone)
	change.Email = strings.TrimSpace(change.Email)
	return change
}

// optionalText is what a column holding NULL for "none" takes.
func optionalText(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

// companyIdentityErrors holds the rules Provisioning and later changes share, so the two
// can never disagree on what a valid company identity is.
func companyIdentityErrors(legalName, npwp, nitku string) []FieldError {
	var fields []FieldError
	if legalName == "" {
		fields = append(fields, FieldError{Field: "legal_name", Message: "wajib diisi"})
	}
	if !npwpPattern.MatchString(npwp) {
		fields = append(fields, FieldError{Field: "npwp", Message: "harus 16 digit angka"})
	}
	if nitku != "" && !nitkuPattern.MatchString(nitku) {
		fields = append(fields, FieldError{Field: "nitku", Message: "harus 22 digit angka"})
	}
	return fields
}

func readCompanySettings(ctx context.Context, q *store.Queries) (CompanySettings, error) {
	row, err := q.GetCompanySettings(ctx)
	if err != nil {
		return CompanySettings{}, fmt.Errorf("read company settings: %w", err)
	}
	settings := CompanySettings{
		LegalName:                  row.LegalName,
		NPWP:                       row.Npwp,
		NITKU:                      row.Nitku,
		Address:                    row.Address,
		PaymentInstructions:        row.PaymentInstructions,
		SignatoryName:              row.SignatoryName,
		SignatoryTitle:             row.SignatoryTitle,
		SigningCity:                row.SigningCity,
		Phone:                      row.Phone,
		Email:                      row.Email,
		LogoVersion:                row.LogoVersion,
		BaseCurrencyCode:           row.BaseCurrencyCode,
		FiscalYearStartMonth:       time.Month(row.FiscalYearStartMonth),
		FiscalYearStartMonthLocked: row.FiscalYearStartMonthLocked,
		Version:                    row.Version,
		UpdatedAt:                  row.UpdatedAt,
	}
	if row.UpdatedByID != nil && row.UpdatedByEmail != nil && row.UpdatedByName != nil {
		settings.UpdatedBy = &UserRef{ID: *row.UpdatedByID, Email: *row.UpdatedByEmail, Name: *row.UpdatedByName}
	}
	return settings, nil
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

func (s *service) UserRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]UserRef, error) {
	return userRefs(ctx, s.q, ids)
}

func (s *service) UserRefsIn(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]UserRef, error) {
	return userRefs(ctx, s.q.WithTx(tx), ids)
}

func userRefs(ctx context.Context, q *store.Queries, ids []uuid.UUID) (map[uuid.UUID]UserRef, error) {
	rows, err := q.ListUserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("list user refs: %w", err)
	}
	refs := make(map[uuid.UUID]UserRef, len(rows))
	for _, row := range rows {
		refs[row.ID] = UserRef{ID: row.ID, Email: row.Email, Name: row.Name}
	}
	return refs, nil
}
