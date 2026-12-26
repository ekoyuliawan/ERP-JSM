package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func (s *Server) ListRoles(ctx context.Context, _ gen.ListRolesRequestObject) (gen.ListRolesResponseObject, error) {
	roles, err := s.core.Roles(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]gen.Role, 0, len(roles))
	for _, role := range roles {
		items = append(items, toRole(role))
	}
	return gen.ListRoles200JSONResponse{Items: items}, nil
}

func (s *Server) GetRole(ctx context.Context, request gen.GetRoleRequestObject) (gen.GetRoleResponseObject, error) {
	role, err := s.core.Role(ctx, request.RoleId)
	if err != nil {
		return nil, err
	}
	return gen.GetRole200JSONResponse(toRoleDetail(role)), nil
}

func (s *Server) CreateRole(ctx context.Context, request gen.CreateRoleRequestObject) (gen.CreateRoleResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.core.CreateRole(ctx, user.ID, core.NewRole{
		Name:        request.Body.Name,
		Permissions: fromPermissions(request.Body.Permissions),
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateRole201JSONResponse(toRoleDetail(created)), nil
}

func (s *Server) UpdateRole(ctx context.Context, request gen.UpdateRoleRequestObject) (gen.UpdateRoleResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	updated, err := s.core.UpdateRole(ctx, user.ID, request.RoleId, core.RoleChange{
		Name:        request.Body.Name,
		Permissions: fromPermissions(request.Body.Permissions),
		Version:     request.Body.Version,
	})
	if err != nil {
		return nil, err
	}
	return gen.UpdateRole200JSONResponse(toRoleDetail(updated)), nil
}

func (s *Server) DeleteRole(ctx context.Context, request gen.DeleteRoleRequestObject) (gen.DeleteRoleResponseObject, error) {
	if err := s.core.DeleteRole(ctx, request.RoleId, request.Params.Version); err != nil {
		return nil, err
	}
	return gen.DeleteRole204Response{}, nil
}

func toRole(r core.Role) gen.Role {
	role := gen.Role{
		Id:        r.ID,
		Name:      r.Name,
		IsSystem:  r.IsSystem,
		UserCount: r.UserCount,
		Version:   int(r.Version),
		UpdatedAt: r.UpdatedAt,
	}
	if r.UpdatedBy != nil {
		role.UpdatedBy = toUserRef(*r.UpdatedBy)
	}
	return role
}

func toRoleDetail(r core.RoleDetail) gen.RoleDetail {
	role := toRole(r.Role)
	permissions := make([]gen.Permission, 0, len(r.Permissions))
	for _, p := range r.Permissions {
		permissions = append(permissions, gen.Permission(p))
	}
	return gen.RoleDetail{
		Id:          role.Id,
		Name:        role.Name,
		IsSystem:    role.IsSystem,
		UserCount:   role.UserCount,
		Version:     role.Version,
		UpdatedAt:   role.UpdatedAt,
		UpdatedBy:   role.UpdatedBy,
		Permissions: permissions,
	}
}

// fromPermissions keeps a list the request left out apart from an empty one, which core refuses:
// a change without it must not take every Permission away.
func fromPermissions(codes []gen.Permission) []core.Permission {
	if codes == nil {
		return nil
	}
	permissions := make([]core.Permission, 0, len(codes))
	for _, code := range codes {
		permissions = append(permissions, core.Permission(code))
	}
	return permissions
}
