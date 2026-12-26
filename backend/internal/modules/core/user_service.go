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

const userEmailKey = "core_users_email_key"

func (s *service) Users(ctx context.Context, filter UserFilter, page Page) (UserPage, error) {
	var result UserPage
	search := strings.TrimSpace(filter.Search)
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListUsers(ctx, store.ListUsersParams{
			IsActive:   filter.IsActive,
			Search:     search,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list users: %w", err)
		}
		result.Total, err = q.CountUsers(ctx, store.CountUsersParams{IsActive: filter.IsActive, Search: search})
		if err != nil {
			return fmt.Errorf("count users: %w", err)
		}
		result.Items = make([]UserAccount, 0, len(rows))
		for _, row := range rows {
			result.Items = append(result.Items, toUserAccount(store.GetUserRow(row)))
		}
		return addDetails(ctx, q, result.Items)
	})
	if err != nil {
		return UserPage{}, fmt.Errorf("read user page: %w", err)
	}
	return result, nil
}

func (s *service) CreateUser(ctx context.Context, by uuid.UUID, in NewUser) (CreatedUser, error) {
	in.Name, in.Email = strings.TrimSpace(in.Name), strings.TrimSpace(in.Email)
	roleIDs := slices.Clone(in.RoleIDs)
	slices.SortFunc(roleIDs, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	roleIDs = slices.Compact(roleIDs)

	password, err := newTemporaryPassword()
	if err != nil {
		return CreatedUser{}, err
	}
	// The policy every password of a User passes (ADR 0006).
	if problem := passwordProblem(password, in.Email, in.Name); problem != "" {
		return CreatedUser{}, fmt.Errorf("temporary password %s", problem)
	}
	// Hashed before the transaction: argon2id takes long enough to matter while a row is locked.
	hash, err := hashPassword(password)
	if err != nil {
		return CreatedUser{}, err
	}

	created := CreatedUser{TemporaryPassword: password}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := checkUser(ctx, q, in.Name, in.Email, roleIDs); err != nil {
			return err
		}
		id, err := q.InsertNewUser(ctx, store.InsertNewUserParams{
			Email: in.Email, Name: in.Name, PasswordHash: hash, Now: s.now(), By: by,
		})
		if db.IsUniqueViolation(err, userEmailKey) {
			return &ValidationError{Fields: []FieldError{{Field: "email", Message: "sudah dipakai User lain, termasuk yang nonaktif"}}}
		}
		if err != nil {
			return fmt.Errorf("insert user: %w", err)
		}
		if err := q.AssignRoles(ctx, store.AssignRolesParams{UserID: id, RoleIds: roleIDs}); err != nil {
			return fmt.Errorf("assign roles: %w", err)
		}
		created.UserAccount, err = readUser(ctx, q, id)
		return err
	})
	if err != nil {
		return CreatedUser{}, fmt.Errorf("create user: %w", err)
	}
	return created, nil
}

// checkUser answers every mistake of a User's fields at once. A taken email is only known when
// the row is written. The Roles stay locked until the transaction ends.
func checkUser(ctx context.Context, q *store.Queries, name, email string, roleIDs []uuid.UUID) error {
	var fields []FieldError
	add := func(field, message string) {
		fields = append(fields, FieldError{Field: field, Message: message})
	}
	if name == "" {
		add("name", "wajib diisi")
	}
	fields = AppendTooLong(fields, "name", name, MaxShortText)
	if !isPlainEmail(email) {
		add("email", "harus alamat email yang valid")
	}
	if len(roleIDs) == 0 {
		add("role_ids", "wajib diisi paling sedikit satu Role")
	} else {
		found, err := q.LockRolesToAssign(ctx, roleIDs)
		if err != nil {
			return fmt.Errorf("lock roles: %w", err)
		}
		if len(found) != len(roleIDs) {
			add("role_ids", "ada Role yang tidak ada, mungkin sudah dihapus")
		}
	}
	if len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	return nil
}

func readUser(ctx context.Context, q *store.Queries, id uuid.UUID) (UserAccount, error) {
	row, err := q.GetUser(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return UserAccount{}, ErrUserNotFound
	}
	if err != nil {
		return UserAccount{}, fmt.Errorf("get user: %w", err)
	}
	users := []UserAccount{toUserAccount(row)}
	if err := addDetails(ctx, q, users); err != nil {
		return UserAccount{}, err
	}
	return users[0], nil
}

// addDetails gives each of users the Roles they hold, ordered by name, and their last login.
func addDetails(ctx context.Context, q *store.Queries, users []UserAccount) error {
	ids := make([]uuid.UUID, 0, len(users))
	at := make(map[uuid.UUID]int, len(users))
	for i, u := range users {
		ids = append(ids, u.ID)
		at[u.ID] = i
	}
	rows, err := q.ListRolesOfUsers(ctx, ids)
	if err != nil {
		return fmt.Errorf("list roles of users: %w", err)
	}
	for _, row := range rows {
		i := at[row.UserID]
		users[i].Roles = append(users[i].Roles, UserRole{ID: row.ID, Name: row.Name, IsSystem: row.IsSystem})
	}
	logins, err := q.ListLastLogins(ctx, ids)
	if err != nil {
		return fmt.Errorf("list last logins: %w", err)
	}
	for _, login := range logins {
		users[at[login.UserID]].LastLoginAt = &login.LastLoginAt
	}
	return nil
}

func toUserAccount(row store.GetUserRow) UserAccount {
	account := UserAccount{
		ID:        row.ID,
		Email:     row.Email,
		Name:      row.Name,
		IsActive:  row.IsActive,
		Version:   row.Version,
		UpdatedAt: row.UpdatedAt,
	}
	if row.UpdatedByID != nil && row.UpdatedByEmail != nil && row.UpdatedByName != nil {
		account.UpdatedBy = &UserRef{ID: *row.UpdatedByID, Email: *row.UpdatedByEmail, Name: *row.UpdatedByName}
	}
	return account
}
