package app_test

import (
	"context"
	"errors"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// Two saves of one version of a Role: the row lock makes the second read the version the first
// left, so it is told it is stale instead of overwriting it.
func TestTwoSavesOfOneRoleVersionKeepOnlyOne(t *testing.T) {
	t.Parallel()
	in := newInstance(t)
	ctx := context.Background()
	role, err := in.Core.CreateRole(ctx, in.By(), core.NewRole{Name: "Kasir", Permissions: []core.Permission{}})
	if err != nil {
		t.Fatalf("create role: %v", err)
	}

	racers, release := holdRow(t, in, "SELECT 1 FROM core_roles WHERE id = $1 FOR UPDATE", role.ID)
	done := make(chan error, 2)
	for _, name := range []string{"Kasir Pagi", "Kasir Sore"} {
		racers.Go(func() {
			_, err := in.Core.UpdateRole(ctx, in.By(), role.ID,
				core.RoleChange{Name: name, Permissions: []core.Permission{}, Version: int(role.Version)})
			done <- err
		})
	}
	if finished, err := untilWaiting(t, in, 2, done); finished {
		t.Fatalf("a save finished while the Role was held: %v", err)
	}
	release()

	first, second := <-done, <-done
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, core.ErrVersionConflict) {
		t.Errorf("saves answered %v and %v, want one to go through and one version conflict", first, second)
	}
}
