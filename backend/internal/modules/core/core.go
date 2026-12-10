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
)

type Service interface {
	// Provision sets up this Instance exactly once, atomically (ADR 0006).
	Provision(ctx context.Context, in ProvisionInput) error
	Login(ctx context.Context, email, password string) (LoginResult, error)
	// Authenticate resolves a Session token to its User, or fails with ErrUnauthenticated.
	Authenticate(ctx context.Context, token SessionToken) (User, error)
	Logout(ctx context.Context, token SessionToken) error
	// DeactivateUser blocks a User from logging in and ends every Session they hold, at once.
	DeactivateUser(ctx context.Context, userID uuid.UUID) error
	// CompanySettings returns the identity of the company that owns this Instance.
	CompanySettings(ctx context.Context) (CompanySettings, error)
}

// Permission is a code from the fixed catalog the application defines (ADR 0002).
type Permission string

const (
	PermissionCompanySettingsRead   Permission = "company_settings.read"
	PermissionCompanySettingsUpdate Permission = "company_settings.update"
)

type ProvisionInput struct {
	LegalName        string
	NPWP             string
	NITKU            string
	BaseCurrencyCode string
	AdminEmail       string
	AdminPassword    string
}

type User struct {
	ID    uuid.UUID
	Email string
	// Permissions are the effective Permissions: the union over all of the User's Roles.
	Permissions []Permission
}

func (u User) Can(p Permission) bool {
	return slices.Contains(u.Permissions, p)
}

// UserRef identifies a User without their access rights, e.g. who last changed a record.
type UserRef struct {
	ID    uuid.UUID
	Email string
}

type CompanySettings struct {
	LegalName        string
	NPWP             string
	NITKU            *string
	Address          string
	BaseCurrencyCode string
	// Version is the optimistic-locking token a change must send back.
	Version   int32
	UpdatedAt time.Time
	// UpdatedBy is nil while the settings are as Provisioning wrote them.
	UpdatedBy *UserRef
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
	ErrUserNotFound       = errors.New("user tidak ditemukan")
)

type FieldError struct {
	Field   string
	Message string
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
