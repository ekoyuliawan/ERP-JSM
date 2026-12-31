// Package core is the module for Instance identity and access control (Company Settings,
// User, Role, Permission, Session). Other modules may import only this root package; its
// sub-packages (store, httpapi) are private to the module.
package core

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type Service interface {
	// Provision sets up this Instance exactly once, atomically (ADR 0006).
	Provision(ctx context.Context, in ProvisionInput) error
	Login(ctx context.Context, email, password string) (LoginResult, error)
	// RolesOfUser lists the Roles a User holds, by name.
	RolesOfUser(ctx context.Context, id uuid.UUID) ([]UserRole, error)
	// Authenticate resolves a Session token to its User, or fails with ErrUnauthenticated.
	Authenticate(ctx context.Context, token SessionToken) (User, error)
	Logout(ctx context.Context, token SessionToken) error
	// ChangePassword gives a User the password they chose and ends every Session of theirs but
	// the one they chose it from. A wrong current password counts towards the lock of Login.
	// A refusal is a *ValidationError on current_password or new_password.
	ChangePassword(ctx context.Context, change PasswordChange) error
	// Users lists the Users matching filter, ordered by name, one page at a time.
	Users(ctx context.Context, filter UserFilter, page Page) (UserPage, error)
	// CreateUser adds an active User on behalf of the User by, with a Temporary Password that is
	// returned here and nowhere else. A missing name, email or Role, a taken email and a Role
	// that does not exist are a *ValidationError.
	CreateUser(ctx context.Context, by uuid.UUID, in NewUser) (UserWithTemporaryPassword, error)
	// UpdateUser changes a User on behalf of the User by, provided change.Version is still
	// current (ErrVersionConflict otherwise; ErrUserNotFound if none has id). Deactivating ends
	// every Session of theirs; reactivating gives them a Temporary Password, the only one a change
	// answers. A change that breaks a rule of CreateUser, one by a User on themselves that
	// deactivates them or takes away ADMINISTRATOR, and one that leaves no active Administrator
	// are a *ValidationError (ADR 0020).
	UpdateUser(ctx context.Context, by uuid.UUID, id uuid.UUID, change UserChange) (UserWithTemporaryPassword, error)
	// ResetPassword gives another, active User a Temporary Password, lifts the lock of too many
	// wrong passwords and ends every Session of theirs. Refusals are a *ValidationError on user.
	ResetPassword(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (UserWithTemporaryPassword, error)
	// ResetPasswordByEmail is ResetPassword run on the server itself, for when no one can log in:
	// no User makes it, so it asks no version.
	ResetPasswordByEmail(ctx context.Context, email string) (UserWithTemporaryPassword, error)
	// Roles lists every Role, the system one included, ordered by name.
	Roles(ctx context.Context) ([]Role, error)
	// Role reads one Role with its Permissions; ErrRoleNotFound if none has id.
	Role(ctx context.Context, id uuid.UUID) (RoleDetail, error)
	// CreateRole adds a Role on behalf of the User by. A taken or missing name, and Permissions
	// a Role may not hold (ADR 0020), are a *ValidationError.
	CreateRole(ctx context.Context, by uuid.UUID, in NewRole) (RoleDetail, error)
	// UpdateRole replaces a Role's name and Permissions on behalf of the User by, provided
	// change.Version is still current (ErrVersionConflict otherwise). It is in force from the
	// next request of each User holding the Role. The system Role cannot change.
	UpdateRole(ctx context.Context, by uuid.UUID, id uuid.UUID, change RoleChange) (RoleDetail, error)
	// DeleteRole removes a Role no User holds, active or not, provided version is still
	// current. The system Role cannot be removed.
	DeleteRole(ctx context.Context, id uuid.UUID, version int) error
	CompanySettings(ctx context.Context) (CompanySettings, error)
	// UpdateCompanySettings applies change on behalf of the User by, provided change.Version
	// is still the current version; otherwise it fails with ErrCompanySettingsVersionConflict.
	UpdateCompanySettings(ctx context.Context, by uuid.UUID, change CompanySettingsChange) (CompanySettings, error)
	// CompanyLogo is the logo printed on documents; NotFound while there is none.
	CompanyLogo(ctx context.Context) (CompanyLogo, error)
	// SaveCompanyLogo puts content in the place of the logo, on behalf of the User by. It must be
	// a PNG or a JPEG of at most MaxLogoBytes and MaxLogoSide, read from content itself.
	SaveCompanyLogo(ctx context.Context, by uuid.UUID, content []byte) error
	// RemoveCompanyLogo leaves the Instance without a logo, also when it has none.
	RemoveCompanyLogo(ctx context.Context) error
	// LockFiscalYearStart returns the first month of every Fiscal Year and fixes it for good
	// (ADR 0008). finance calls it in the transaction that creates a Fiscal Year, so the
	// month cannot change under that year nor after it.
	LockFiscalYearStart(ctx context.Context, tx pgx.Tx) (time.Month, error)
	// BaseCurrencyCode reads the Base Currency inside the caller's tx, for a module that
	// needs it while its own tx is open and must not wait for a second connection.
	BaseCurrencyCode(ctx context.Context, tx pgx.Tx) (string, error)
	// UserRefs resolves User ids to references, e.g. for another module showing who last
	// changed its records. Ids of no User are absent from the result.
	UserRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]UserRef, error)
	// UserRefsIn is UserRefs inside the caller's tx, e.g. the snapshot a document is read in.
	UserRefsIn(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]UserRef, error)
	// CostCenters lists the Cost Centers matching filter, ordered by code, one page at a time.
	CostCenters(ctx context.Context, filter CostCenterFilter, page Page) (CostCenterPage, error)
	// CreateCostCenter adds an active Cost Center on behalf of the User by.
	CreateCostCenter(ctx context.Context, by uuid.UUID, in NewCostCenter) (CostCenter, error)
	// UpdateCostCenter applies change on behalf of the User by, provided change.Version is
	// still current; otherwise it fails with ErrVersionConflict.
	UpdateCostCenter(ctx context.Context, by uuid.UUID, id uuid.UUID, change CostCenterChange) (CostCenter, error)
	// CostCenterRefs resolves Cost Center ids, active or not, e.g. for journal lines another
	// module shows. Ids of no Cost Center are absent from the result.
	CostCenterRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error)
	// CostCenterRefsIn is CostCenterRefs inside the caller's tx, e.g. the snapshot a journal is
	// read in, without locking them.
	CostCenterRefsIn(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error)
	// LockCostCenterRefs is CostCenterRefs inside the caller's tx, keeping each Cost Center as
	// it is (FOR SHARE) until tx ends, so a check made on it cannot be undone meanwhile.
	LockCostCenterRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CostCenterRef, error)
	// NextDocumentNumber gives the next official number of documentType for a document dated
	// documentDate, inside the caller's tx. The Document Sequence stays locked until tx ends,
	// so numbers are gapless: a tx that rolls back leaves its number to the next one.
	NextDocumentNumber(ctx context.Context, tx pgx.Tx, documentType DocumentType, documentDate time.Time) (string, error)
	// NextScopedDocumentNumber is NextDocumentNumber for a document type counted per scope, e.g.
	// per Cash Account: each (type, scope) has its own Document Sequence, created from
	// numbering.Template when it gives its first number, under the same lock as every later one.
	NextScopedDocumentNumber(ctx context.Context, tx pgx.Tx, numbering ScopedNumbering, documentDate time.Time) (string, error)
	// ActiveCostCenters lists the Cost Centers that may still be chosen, ordered by code.
	ActiveCostCenters(ctx context.Context) ([]CostCenterRef, error)
	// AllCostCenters lists every Cost Center, active or not, ordered by code, e.g. to filter
	// what was recorded under one that is no longer used.
	AllCostCenters(ctx context.Context) ([]CostCenterRef, error)

	// Items lists the Items matching filter, ordered by code, one page at a time. The modules
	// that use Items add their own settings to it (ADR 0014).
	Items(ctx context.Context, filter ItemFilter, page Page) (ItemPage, error)
	// Item reads one Item; ErrItemNotFound if none has id.
	Item(ctx context.Context, id uuid.UUID) (Item, error)
	// CreateItem adds an active Item on behalf of the User by inside the caller's tx, so the
	// caller's own settings for it commit or roll back with it. A taken code or a missing
	// field is a *ValidationError. A taken code breaks the unique index and so aborts tx: the
	// caller checks its own fields first to answer every mistake at once.
	CreateItem(ctx context.Context, tx pgx.Tx, by uuid.UUID, in NewItem) (uuid.UUID, error)
	// UpdateItem applies change inside the caller's tx, provided change.Version is still
	// current (ErrVersionConflict otherwise; ErrItemNotFound if none has id).
	UpdateItem(ctx context.Context, tx pgx.Tx, by uuid.UUID, id uuid.UUID, change ItemChange) error
	// ItemRefs resolves Item ids, active or not. Ids of no Item are absent from the result.
	ItemRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]ItemRef, error)
	// LockItemRefs is ItemRefs inside the caller's tx, keeping each Item as it is (FOR SHARE)
	// until tx ends, so a check made on it cannot be undone meanwhile.
	LockItemRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]ItemRef, error)
	// ActiveItems lists the Items a new document line may still choose, ordered by code.
	ActiveItems(ctx context.Context) ([]ItemRef, error)
}

// CompanySettingsChange is what a User may change. Base Currency is absent on purpose: it is
// fixed at Provisioning. An empty NITKU means the company has none.
type CompanySettingsChange struct {
	LegalName string
	NPWP      string
	NITKU     string
	Address   string
	// PaymentInstructions is printed on every Sales Invoice; empty means none.
	PaymentInstructions string
	// SignatoryName, SignatoryTitle and SigningCity close a printed Sales Invoice and Credit
	// Note, Phone and Email head every printed document; empty means none.
	SignatoryName  string
	SignatoryTitle string
	SigningCity    string
	Phone          string
	Email          string
	// FiscalYearStartMonth may only differ from the current month until it is locked.
	FiscalYearStartMonth time.Month
	Version              int
}

// Permission is a code from the fixed catalog the application defines (ADR 0002); the
// catalog itself is the Permission enum of api/openapi.yaml.
type Permission string

// Role is a named set of Permissions given to Users.
type Role struct {
	ID   uuid.UUID
	Name string
	// IsSystem marks ADMINISTRATOR, which holds every Permission and cannot change.
	IsSystem bool
	// UserCount counts every User holding the Role, inactive ones included.
	UserCount int64
	Version   int32
	UpdatedAt time.Time
	// UpdatedBy is nil while the Role is as Provisioning or a migration wrote it.
	UpdatedBy *UserRef
}

type RoleDetail struct {
	Role
	Permissions []Permission
}

type NewRole struct {
	Name        string
	Permissions []Permission
}

type RoleChange struct {
	Name        string
	Permissions []Permission
	Version     int
}

type ProvisionInput struct {
	LegalName        string
	NPWP             string
	NITKU            string
	BaseCurrencyCode string
	AdminEmail       string
	// AdminName is optional; empty names the administrator after AdminEmail.
	AdminName     string
	AdminPassword string
}

type User struct {
	ID    uuid.UUID
	Email string
	Name  string
	// MustChangePassword is set while the User still has a Temporary Password.
	MustChangePassword bool
	// Permissions are the effective Permissions: the union over all of the User's Roles.
	Permissions []Permission
}

func (u User) Can(p Permission) bool {
	return slices.Contains(u.Permissions, p)
}

// UserRole is a Role as a User holds it.
type UserRole struct {
	ID       uuid.UUID
	Name     string
	IsSystem bool
}

// UserAccount is a User as the Administrator manages them.
type UserAccount struct {
	ID       uuid.UUID
	Email    string
	Name     string
	Roles    []UserRole
	IsActive bool
	// LastLoginAt is when their latest Session began; nil if they never logged in.
	LastLoginAt *time.Time
	Version     int32
	UpdatedAt   time.Time
	// UpdatedBy is nil while the User is as Provisioning or a migration wrote them.
	UpdatedBy *UserRef
}

// UserFilter narrows the list of Users. Search matches a part of the name or the email.
type UserFilter struct {
	IsActive *bool
	Search   string
	// Sort is name, "-" before it for downwards; empty is the list's own order.
	Sort string
}

type UserPage struct {
	Items []UserAccount
	Total int64
}

type NewUser struct {
	Name    string
	Email   string
	RoleIDs []uuid.UUID
}

type UserChange struct {
	Name     string
	Email    string
	RoleIDs  []uuid.UUID
	IsActive bool
	Version  int
}

// UserWithTemporaryPassword is a User with the only copy of the Temporary Password just given to
// them; empty when what was done gave none.
type UserWithTemporaryPassword struct {
	UserAccount
	TemporaryPassword string
}

// UserRef identifies a User without their access rights, e.g. who last changed a record.
type UserRef struct {
	ID    uuid.UUID
	Email string
	Name  string
}

type CompanySettings struct {
	LegalName           string
	NPWP                string
	NITKU               *string
	Address             string
	PaymentInstructions *string
	SignatoryName       *string
	SignatoryTitle      *string
	SigningCity         *string
	Phone               *string
	Email               *string
	// LogoVersion changes with every logo saved; nil while there is none.
	LogoVersion          *uuid.UUID
	BaseCurrencyCode     string
	FiscalYearStartMonth time.Month
	// FiscalYearStartMonthLocked is set once the first Fiscal Period exists (ADR 0008).
	FiscalYearStartMonthLocked bool
	// Version is the optimistic-locking token a change must send back.
	Version   int32
	UpdatedAt time.Time
	// UpdatedBy is nil while the settings are as Provisioning wrote them.
	UpdatedBy *UserRef
}

// PasswordChange is a signed-in User replacing their own password from Session.
type PasswordChange struct {
	UserID  uuid.UUID
	Session SessionToken
	Current string
	New     string
}

// SessionToken is the secret a browser presents in its cookie. Only its hash is stored.
type SessionToken string

type LoginResult struct {
	Token     SessionToken
	ExpiresAt time.Time
	User      User
}

var (
	ErrAlreadyProvisioned = errors.New("instance sudah di-provision")
	// ErrInvalidCredentials deliberately does not say whether the email or the password
	// was wrong, so login responses cannot be used to discover registered emails.
	ErrInvalidCredentials = errors.New("email atau password salah")
	ErrUnauthenticated    = errors.New("session tidak valid")
	ErrUserNotFound       = NotFound("user tidak ditemukan")
	// ErrCompanySettingsVersionConflict means someone else saved Company Settings after
	// the version the change was based on.
	ErrCompanySettingsVersionConflict = errors.New("company settings sudah diubah orang lain")
	// ErrVersionConflict means someone else saved a record after the version a change was
	// based on. Company Settings keep their own, older error.
	ErrVersionConflict    = errors.New("data sudah diubah orang lain")
	ErrCostCenterNotFound = NotFound("pusat biaya tidak ditemukan")
	ErrRoleNotFound       = NotFound("role tidak ditemukan")
)

// ErrNotFound is what the "not found" error of every entity in every module wraps, so the HTTP
// API answers each with one 404 without knowing the entity.
var ErrNotFound = errors.New("tidak ditemukan")

// NotFoundError carries the message of one entity's "not found", which the 404 shows.
type NotFoundError struct {
	message string
}

func (e *NotFoundError) Error() string { return e.message }

func (e *NotFoundError) Unwrap() error { return ErrNotFound }

func NotFound(message string) error {
	return &NotFoundError{message: message}
}

type FieldError struct {
	Field   string
	Message string
}

// HasFieldError reports whether fields already refuses field.
func HasFieldError(fields []FieldError, field string) bool {
	return slices.ContainsFunc(fields, func(f FieldError) bool { return f.Field == field })
}

type ValidationError struct {
	Fields []FieldError
}

func (e *ValidationError) Error() string {
	parts := make([]string, 0, len(e.Fields))
	for _, f := range e.Fields {
		parts = append(parts, f.Field+": "+f.Message)
	}
	return "input tidak valid: " + strings.Join(parts, "; ")
}

// InvalidField is the ValidationError of one field.
func InvalidField(field, message string) error {
	return &ValidationError{Fields: []FieldError{{Field: field, Message: message}}}
}
