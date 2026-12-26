package core

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const (
	roleNameKey = "core_roles_name_key"
	// roleField carries a refusal that is about the Role itself, not one of its inputs.
	roleField = "role"
)

func (s *service) Roles(ctx context.Context) ([]Role, error) {
	rows, err := s.q.ListRoles(ctx)
	if err != nil {
		return nil, fmt.Errorf("list roles: %w", err)
	}
	roles := make([]Role, 0, len(rows))
	for _, row := range rows {
		roles = append(roles, toRole(store.GetRoleRow(row)))
	}
	return roles, nil
}

func (s *service) Role(ctx context.Context, id uuid.UUID) (RoleDetail, error) {
	var detail RoleDetail
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		detail, err = readRole(ctx, s.q.WithTx(tx), id)
		return err
	})
	if err != nil {
		return RoleDetail{}, fmt.Errorf("read role: %w", err)
	}
	return detail, nil
}

func (s *service) CreateRole(ctx context.Context, by uuid.UUID, in NewRole) (RoleDetail, error) {
	var created RoleDetail
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		name, permissions, err := checkRole(ctx, q, in.Name, in.Permissions)
		if err != nil {
			return err
		}
		id, err := q.InsertRole(ctx, store.InsertRoleParams{Name: name, UpdatedAt: s.now(), UpdatedByUserID: &by})
		if db.IsUniqueViolation(err, roleNameKey) {
			return roleNameTaken()
		}
		if err != nil {
			return fmt.Errorf("insert role: %w", err)
		}
		if err := grantPermissions(ctx, q, id, permissions); err != nil {
			return err
		}
		created, err = readRole(ctx, q, id)
		return err
	})
	if err != nil {
		return RoleDetail{}, fmt.Errorf("create role: %w", err)
	}
	return created, nil
}

func (s *service) UpdateRole(ctx context.Context, by uuid.UUID, id uuid.UUID, change RoleChange) (RoleDetail, error) {
	var updated RoleDetail
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := lockChangeableRole(ctx, q, id, change.Version, "diubah"); err != nil {
			return err
		}
		name, permissions, err := checkRole(ctx, q, change.Name, change.Permissions)
		if err != nil {
			return err
		}
		err = q.UpdateRole(ctx, store.UpdateRoleParams{ID: id, Name: name, UpdatedAt: s.now(), UpdatedByUserID: &by})
		if db.IsUniqueViolation(err, roleNameKey) {
			return roleNameTaken()
		}
		if err != nil {
			return fmt.Errorf("update role: %w", err)
		}
		if err := q.RevokeRolePermissions(ctx, id); err != nil {
			return fmt.Errorf("revoke permissions: %w", err)
		}
		if err := grantPermissions(ctx, q, id, permissions); err != nil {
			return err
		}
		updated, err = readRole(ctx, q, id)
		return err
	})
	if err != nil {
		return RoleDetail{}, fmt.Errorf("save role: %w", err)
	}
	return updated, nil
}

func (s *service) DeleteRole(ctx context.Context, id uuid.UUID, version int) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := lockChangeableRole(ctx, q, id, version, "dihapus"); err != nil {
			return err
		}
		users, err := q.CountUsersOfRole(ctx, id)
		if err != nil {
			return fmt.Errorf("count users of role: %w", err)
		}
		if users > 0 {
			return &ValidationError{Fields: []FieldError{{
				Field: roleField,
				Message: fmt.Sprintf("Role ini tidak bisa dihapus karena masih dipakai %d User, termasuk yang nonaktif.",
					users),
			}}}
		}
		if err := q.RevokeRolePermissions(ctx, id); err != nil {
			return fmt.Errorf("revoke permissions: %w", err)
		}
		if err := q.DeleteRole(ctx, id); err != nil {
			return fmt.Errorf("delete role: %w", err)
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("remove role: %w", err)
	}
	return nil
}

// lockChangeableRole locks the Role, refusing the system one and a stale version.
func lockChangeableRole(ctx context.Context, q *store.Queries, id uuid.UUID, version int, verb string) error {
	role, err := q.LockRole(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrRoleNotFound
	}
	if err != nil {
		return fmt.Errorf("lock role: %w", err)
	}
	if role.IsSystem {
		return &ValidationError{Fields: []FieldError{{Field: roleField, Message: "Role Administrator tidak bisa " + verb + "."}}}
	}
	// A change that sends no version is told so by the field, not as a conflict.
	if fields := VersionViolations(version); len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	if !IsCurrentVersion(version, role.Version) {
		return ErrVersionConflict
	}
	return nil
}

// checkRole answers every mistake of a Role's name and Permissions at once, and returns both as
// they are stored. A taken name is only known when the row is written.
func checkRole(
	ctx context.Context, q *store.Queries, name string, permissions []Permission,
) (string, []string, error) {
	var fields []FieldError
	name = strings.TrimSpace(name)
	if name == "" {
		fields = append(fields, FieldError{Field: "name", Message: "wajib diisi"})
	}
	fields = AppendTooLong(fields, "name", name, MaxShortText)

	codes, err := q.ListPermissionCodes(ctx)
	if err != nil {
		return "", nil, fmt.Errorf("list permission catalog: %w", err)
	}
	catalog := make([]Permission, 0, len(codes))
	for _, code := range codes {
		catalog = append(catalog, Permission(code))
	}
	if permissions == nil {
		fields = append(fields, FieldError{Field: "permissions", Message: "wajib diisi"})
	}
	wanted := slices.Clone(permissions)
	slices.Sort(wanted)
	wanted = slices.Compact(wanted)
	fields = append(fields, rolePermissionErrors(wanted, catalog)...)
	if len(fields) > 0 {
		return "", nil, &ValidationError{Fields: fields}
	}
	granted := make([]string, 0, len(wanted))
	for _, p := range wanted {
		granted = append(granted, string(p))
	}
	return name, granted, nil
}

func roleNameTaken() error {
	return &ValidationError{Fields: []FieldError{{Field: "name", Message: "sudah dipakai Role lain"}}}
}

func grantPermissions(ctx context.Context, q *store.Queries, roleID uuid.UUID, codes []string) error {
	err := q.GrantPermissions(ctx, store.GrantPermissionsParams{RoleID: roleID, PermissionCodes: codes})
	if err != nil {
		return fmt.Errorf("grant permissions: %w", err)
	}
	return nil
}

func readRole(ctx context.Context, q *store.Queries, id uuid.UUID) (RoleDetail, error) {
	row, err := q.GetRole(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return RoleDetail{}, ErrRoleNotFound
	}
	if err != nil {
		return RoleDetail{}, fmt.Errorf("get role: %w", err)
	}
	codes, err := q.ListRolePermissions(ctx, id)
	if err != nil {
		return RoleDetail{}, fmt.Errorf("list role permissions: %w", err)
	}
	detail := RoleDetail{Role: toRole(row), Permissions: make([]Permission, 0, len(codes))}
	for _, code := range codes {
		detail.Permissions = append(detail.Permissions, Permission(code))
	}
	return detail, nil
}

func toRole(row store.GetRoleRow) Role {
	role := Role{
		ID:        row.ID,
		Name:      row.Name,
		IsSystem:  row.IsSystem,
		UserCount: row.UserCount,
		Version:   row.Version,
		UpdatedAt: row.UpdatedAt,
	}
	if row.UpdatedByID != nil && row.UpdatedByEmail != nil && row.UpdatedByName != nil {
		role.UpdatedBy = &UserRef{ID: *row.UpdatedByID, Email: *row.UpdatedByEmail, Name: *row.UpdatedByName}
	}
	return role
}
