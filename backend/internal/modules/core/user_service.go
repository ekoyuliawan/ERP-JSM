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
	if err := CheckSort(filter.Sort, NameOnly); err != nil {
		return UserPage{}, err
	}
	var result UserPage
	search := strings.TrimSpace(filter.Search)
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		rows, err := q.ListUsers(ctx, store.ListUsersParams{
			IsActive:   filter.IsActive,
			Search:     search,
			Sort:       filter.Sort,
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

func (s *service) CreateUser(ctx context.Context, by uuid.UUID, in NewUser) (UserWithTemporaryPassword, error) {
	in.Name, in.Email = strings.TrimSpace(in.Name), strings.TrimSpace(in.Email)
	roleIDs := DistinctIDs(in.RoleIDs)
	password, hash, err := newHashedTemporaryPassword(in.Email, in.Name)
	if err != nil {
		return UserWithTemporaryPassword{}, err
	}

	created := UserWithTemporaryPassword{TemporaryPassword: password}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		fields, err := checkUser(ctx, q, in.Name, in.Email, roleIDs)
		if err != nil {
			return err
		}
		if len(fields) > 0 {
			return &ValidationError{Fields: fields}
		}
		id, err := q.InsertNewUser(ctx, store.InsertNewUserParams{
			Email: in.Email, Name: in.Name, PasswordHash: hash, Now: s.now(), By: by,
		})
		if db.IsUniqueViolation(err, userEmailKey) {
			return emailTaken()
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
		return UserWithTemporaryPassword{}, fmt.Errorf("create user: %w", err)
	}
	return created, nil
}

func (s *service) UpdateUser(ctx context.Context, by uuid.UUID, id uuid.UUID, change UserChange) (UserWithTemporaryPassword, error) {
	change.Name, change.Email = strings.TrimSpace(change.Name), strings.TrimSpace(change.Email)
	change.RoleIDs = DistinctIDs(change.RoleIDs)
	// Whether this change reactivates is only known under the lock, and hashing there would
	// hold it for long, so an active User to be gets a password ready either way.
	var password, hash string
	if change.IsActive {
		var err error
		password, hash, err = newHashedTemporaryPassword(change.Email, change.Name)
		if err != nil {
			return UserWithTemporaryPassword{}, err
		}
	}

	var updated UserWithTemporaryPassword
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		administrator, err := q.LockAdministratorRole(ctx)
		if err != nil {
			return fmt.Errorf("lock %s role: %w", administratorRole, err)
		}
		current, err := q.LockUser(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUserNotFound
		}
		if err != nil {
			return fmt.Errorf("lock user: %w", err)
		}
		if err := checkVersion(change.Version, current.Version); err != nil {
			return err
		}
		fields, err := checkUser(ctx, q, change.Name, change.Email, change.RoleIDs)
		if err != nil {
			return err
		}
		refused, err := checkAdministratorRemains(ctx, q, administrator, by, current, change)
		if err != nil {
			return err
		}
		if fields = append(fields, refused...); len(fields) > 0 {
			return &ValidationError{Fields: fields}
		}

		err = q.UpdateUser(ctx, store.UpdateUserParams{
			ID: id, Email: change.Email, Name: change.Name, IsActive: change.IsActive,
			UpdatedAt: s.now(), UpdatedByUserID: &by,
		})
		if db.IsUniqueViolation(err, userEmailKey) {
			return emailTaken()
		}
		if err != nil {
			return fmt.Errorf("update user: %w", err)
		}
		if err := q.RemoveRolesOfUser(ctx, id); err != nil {
			return fmt.Errorf("remove roles: %w", err)
		}
		if err := q.AssignRoles(ctx, store.AssignRolesParams{UserID: id, RoleIds: change.RoleIDs}); err != nil {
			return fmt.Errorf("assign roles: %w", err)
		}
		switch {
		case !change.IsActive:
			err = s.endSessions(ctx, q, id)
		case !current.IsActive:
			updated.TemporaryPassword = password
			err = s.giveTemporaryPassword(ctx, q, id, hash)
		}
		if err != nil {
			return err
		}
		updated.UserAccount, err = readUser(ctx, q, id)
		return err
	})
	if err != nil {
		return UserWithTemporaryPassword{}, fmt.Errorf("save user: %w", err)
	}
	return updated, nil
}

// checkAdministratorRemains refuses a User taking their own access away, and any change that
// would leave no active Administrator. The caller holds the lock of the ADMINISTRATOR Role, so
// the count of those who remain cannot change before it commits (ADR 0020).
func checkAdministratorRemains(
	ctx context.Context, q *store.Queries, administrator, by uuid.UUID, current store.LockUserRow, change UserChange,
) ([]FieldError, error) {
	held, err := q.HoldsRole(ctx, store.HoldsRoleParams{UserID: current.ID, RoleID: administrator})
	if err != nil {
		return nil, fmt.Errorf("find role of user: %w", err)
	}
	keeps := slices.Contains(change.RoleIDs, administrator)
	var fields []FieldError
	refuse := func(field, message string) {
		fields = append(fields, FieldError{Field: field, Message: message})
	}
	if by == current.ID {
		if !change.IsActive {
			refuse("is_active", "Anda tidak bisa menonaktifkan akun sendiri.")
		}
		if held && !keeps {
			refuse("role_ids", "Anda tidak bisa melepas Role Administrator dari akun sendiri.")
		}
		return fields, nil
	}
	if !current.IsActive || !held || (change.IsActive && keeps) {
		return nil, nil
	}
	others, err := q.CountOtherActiveHolders(ctx, store.CountOtherActiveHoldersParams{RoleID: administrator, UserID: current.ID})
	if err != nil {
		return nil, fmt.Errorf("count administrators: %w", err)
	}
	if others == 0 {
		field := "role_ids"
		if !change.IsActive {
			field = "is_active"
		}
		refuse(field, "Harus ada minimal satu Administrator aktif.")
	}
	return fields, nil
}

func (s *service) ResetPassword(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (UserWithTemporaryPassword, error) {
	return s.resetPassword(ctx, &by, func(ctx context.Context, q *store.Queries) (store.LockUserRow, error) {
		current, err := q.LockUser(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return store.LockUserRow{}, ErrUserNotFound
		}
		if err != nil {
			return store.LockUserRow{}, fmt.Errorf("lock user: %w", err)
		}
		if err := checkVersion(version, current.Version); err != nil {
			return store.LockUserRow{}, err
		}
		if current.ID == by {
			return store.LockUserRow{}, resetRefused("Password sendiri tidak di-reset di sini. Pakai Ganti password di menu akun.")
		}
		return current, nil
	})
}

func (s *service) ResetPasswordByEmail(ctx context.Context, email string) (UserWithTemporaryPassword, error) {
	email = strings.TrimSpace(email)
	return s.resetPassword(ctx, nil, func(ctx context.Context, q *store.Queries) (store.LockUserRow, error) {
		current, err := q.LockUserByEmail(ctx, email)
		if errors.Is(err, pgx.ErrNoRows) {
			return store.LockUserRow{}, NotFound(fmt.Sprintf("tidak ada User dengan email %q", email))
		}
		if err != nil {
			return store.LockUserRow{}, fmt.Errorf("lock user: %w", err)
		}
		return store.LockUserRow(current), nil
	})
}

// resetPassword gives the User that find locks a Temporary Password, on behalf of by; nil when
// no User does it, but whoever runs the server.
func (s *service) resetPassword(
	ctx context.Context, by *uuid.UUID, find func(context.Context, *store.Queries) (store.LockUserRow, error),
) (UserWithTemporaryPassword, error) {
	// Made before the transaction, as CreateUser does. Whose it is does not change the rules a
	// random password of this shape passes.
	password, hash, err := newHashedTemporaryPassword("", "")
	if err != nil {
		return UserWithTemporaryPassword{}, err
	}
	reset := UserWithTemporaryPassword{TemporaryPassword: password}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := find(ctx, q)
		if err != nil {
			return err
		}
		if !current.IsActive {
			return resetRefused("Password User nonaktif tidak bisa di-reset. Aktifkan kembali User itu.")
		}
		if err := s.giveTemporaryPassword(ctx, q, current.ID, hash); err != nil {
			return err
		}
		err = q.TouchUser(ctx, store.TouchUserParams{ID: current.ID, UpdatedAt: s.now(), UpdatedByUserID: by})
		if err != nil {
			return fmt.Errorf("record the change: %w", err)
		}
		reset.UserAccount, err = readUser(ctx, q, current.ID)
		return err
	})
	if err != nil {
		return UserWithTemporaryPassword{}, fmt.Errorf("reset password: %w", err)
	}
	return reset, nil
}

// giveTemporaryPassword replaces the password of the User and ends every Session they hold.
// The caller holds the lock on the User that Login holds, so no Session starts meanwhile.
func (s *service) giveTemporaryPassword(ctx context.Context, q *store.Queries, id uuid.UUID, hash string) error {
	if err := q.SetTemporaryPassword(ctx, store.SetTemporaryPasswordParams{ID: id, PasswordHash: hash}); err != nil {
		return fmt.Errorf("save password: %w", err)
	}
	return s.endSessions(ctx, q, id)
}

func (s *service) endSessions(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	err := q.RevokeAllSessionsOfUser(ctx, store.RevokeAllSessionsOfUserParams{UserID: id, Now: s.now()})
	if err != nil {
		return fmt.Errorf("revoke sessions of user %s: %w", id, err)
	}
	return nil
}

// newHashedTemporaryPassword is a Temporary Password, judged by the policy every password of a
// User passes (ADR 0020), and its hash. argon2id takes long enough to matter while a row is
// locked, so callers make it before their transaction.
func newHashedTemporaryPassword(email, name string) (password, hash string, err error) {
	password, err = newTemporaryPassword()
	if err != nil {
		return "", "", err
	}
	if problem := passwordProblem(password, email, name); problem != "" {
		return "", "", fmt.Errorf("temporary password %s", problem)
	}
	hash, err = hashPassword(password)
	if err != nil {
		return "", "", err
	}
	return password, hash, nil
}

// checkVersion refuses a change made on an older version of a record. A change that sends no
// version is told so by the field, not as a conflict.
func checkVersion(sent int, current int32) error {
	if fields := VersionViolations(sent); len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	if !IsCurrentVersion(sent, current) {
		return ErrVersionConflict
	}
	return nil
}

// DistinctIDs is ids without repeats, sorted: the order rows named together are locked in.
func DistinctIDs(ids []uuid.UUID) []uuid.UUID {
	distinct := slices.Clone(ids)
	slices.SortFunc(distinct, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	return slices.Compact(distinct)
}

func emailTaken() error {
	return &ValidationError{Fields: []FieldError{{Field: "email", Message: "sudah dipakai User lain, termasuk yang nonaktif"}}}
}

func resetRefused(message string) error {
	return &ValidationError{Fields: []FieldError{{Field: "user", Message: message}}}
}

// checkUser answers every mistake of a User's fields at once. A taken email is only known when
// the row is written. The Roles stay locked until the transaction ends.
func checkUser(ctx context.Context, q *store.Queries, name, email string, roleIDs []uuid.UUID) ([]FieldError, error) {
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
			return nil, fmt.Errorf("lock roles: %w", err)
		}
		if len(found) != len(roleIDs) {
			add("role_ids", "ada Role yang tidak ada, mungkin sudah dihapus")
		}
	}
	return fields, nil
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

func (s *service) RolesOfUser(ctx context.Context, id uuid.UUID) ([]UserRole, error) {
	rows, err := s.q.ListRolesOfUsers(ctx, []uuid.UUID{id})
	if err != nil {
		return nil, fmt.Errorf("list roles of user %s: %w", id, err)
	}
	roles := make([]UserRole, 0, len(rows))
	for _, row := range rows {
		roles = append(roles, UserRole{ID: row.ID, Name: row.Name, IsSystem: row.IsSystem})
	}
	return roles, nil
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
