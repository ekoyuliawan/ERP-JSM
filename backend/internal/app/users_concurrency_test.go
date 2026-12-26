package app_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// Two Administrators who each take the other away at once must not both succeed: the Instance
// would have none left (ADR 0020). The hold stops the first change after its count of who
// remains, as race describes.
func TestOfTwoAdministratorsTakingEachOtherAwayAtOnceOnlyOneSucceeds(t *testing.T) {
	for name, takeAway := range map[string]struct {
		field  string
		change func(target core.UserAccount, otherRole uuid.UUID) core.UserChange
	}{
		"by deactivating": {"is_active", func(u core.UserAccount, _ uuid.UUID) core.UserChange {
			return core.UserChange{Name: u.Name, Email: u.Email, RoleIDs: []uuid.UUID{u.Roles[0].ID}, Version: int(u.Version)}
		}},
		"by taking the Role": {"role_ids", func(u core.UserAccount, otherRole uuid.UUID) core.UserChange {
			return core.UserChange{Name: u.Name, Email: u.Email, RoleIDs: []uuid.UUID{otherRole}, IsActive: true, Version: int(u.Version)}
		}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			in := newInstance(t)
			ctx := context.Background()
			first, second, otherRole := in.twoAdministrators(t)

			r := race(t, in, "core_user_roles",
				func() error {
					_, err := in.Core.UpdateUser(ctx, first.ID, second.ID, takeAway.change(second, otherRole))
					return err
				},
				func() error {
					_, err := in.Core.UpdateUser(ctx, second.ID, first.ID, takeAway.change(first, otherRole))
					return err
				})

			if r.action != nil {
				t.Errorf("the first change: %v, want it done", r.action)
			}
			refused, ok := errors.AsType[*core.ValidationError](r.contender)
			if !ok || len(refused.Fields) != 1 || refused.Fields[0].Field != takeAway.field {
				t.Errorf("the second change: %v, want it refused on %s", r.contender, takeAway.field)
			}
			var remaining int
			err := in.Pool.QueryRow(ctx, `SELECT count(*) FROM core_users u
				JOIN core_user_roles ur ON ur.user_id = u.id
				JOIN core_roles r ON r.id = ur.role_id
				WHERE r.is_system AND u.is_active`).Scan(&remaining)
			if err != nil {
				t.Fatal(err)
			}
			if remaining != 1 {
				t.Errorf("%d active Administrators, want 1", remaining)
			}
		})
	}
}

// twoAdministrators is the administrator of Provisioning and a second one, as they are listed,
// with a Role that is not ADMINISTRATOR.
func (in instance) twoAdministrators(t *testing.T) (first, second core.UserAccount, otherRole uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	roles, err := in.Core.Roles(ctx)
	if err != nil {
		t.Fatalf("list roles: %v", err)
	}
	var administrator uuid.UUID
	for _, r := range roles {
		if r.IsSystem {
			administrator = r.ID
		} else {
			otherRole = r.ID
		}
	}
	added, err := in.Core.CreateUser(ctx, in.By(), core.NewUser{Name: "Rina", Email: "rina@jsm.co.id", RoleIDs: []uuid.UUID{administrator}})
	if err != nil {
		t.Fatalf("add the second Administrator: %v", err)
	}
	page, err := in.Core.Users(ctx, core.UserFilter{}, core.Page{Number: 1, Size: 10})
	if err != nil {
		t.Fatalf("list users: %v", err)
	}
	for _, u := range page.Items {
		if u.ID == in.By() {
			first = u
		}
	}
	return first, added.UserAccount, otherRole
}
