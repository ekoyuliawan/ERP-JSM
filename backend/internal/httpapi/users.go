package httpapi

import (
	"context"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func (s *Server) ListUsers(ctx context.Context, request gen.ListUsersRequestObject) (gen.ListUsersResponseObject, error) {
	window, err := pageOf(request.Params.Page, request.Params.PageSize)
	if err != nil {
		return nil, err
	}
	filter := core.UserFilter{IsActive: request.Params.IsActive, Sort: valueOr(request.Params.Sort)}
	if request.Params.Q != nil {
		filter.Search = *request.Params.Q
	}
	page, err := s.core.Users(ctx, filter, window)
	if err != nil {
		return nil, err
	}
	items := make([]gen.User, 0, len(page.Items))
	for _, u := range page.Items {
		items = append(items, toUser(u))
	}
	return gen.ListUsers200JSONResponse{Items: items, Total: int(page.Total)}, nil
}

func (s *Server) CreateUser(ctx context.Context, request gen.CreateUserRequestObject) (gen.CreateUserResponseObject, error) {
	current, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	created, err := s.core.CreateUser(ctx, current.ID, core.NewUser{
		Name:    request.Body.Name,
		Email:   request.Body.Email,
		RoleIDs: request.Body.RoleIds,
	})
	if err != nil {
		return nil, err
	}
	return gen.CreateUser201JSONResponse{
		Body:    toUserWithTemporaryPassword(created),
		Headers: gen.CreateUser201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) UpdateUser(ctx context.Context, request gen.UpdateUserRequestObject) (gen.UpdateUserResponseObject, error) {
	current, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	updated, err := s.core.UpdateUser(ctx, current.ID, request.UserId, core.UserChange{
		Name:     request.Body.Name,
		Email:    request.Body.Email,
		RoleIDs:  request.Body.RoleIds,
		IsActive: request.Body.IsActive,
		Version:  request.Body.Version,
	})
	if err != nil {
		return nil, err
	}
	u := toUser(updated.UserAccount)
	body := gen.UpdatedUser{
		Id:          u.Id,
		Email:       u.Email,
		Name:        u.Name,
		Roles:       u.Roles,
		IsActive:    u.IsActive,
		LastLoginAt: u.LastLoginAt,
		Version:     u.Version,
		UpdatedAt:   u.UpdatedAt,
		UpdatedBy:   u.UpdatedBy,
	}
	if updated.TemporaryPassword != "" {
		body.TemporaryPassword = &updated.TemporaryPassword
	}
	return gen.UpdateUser200JSONResponse{
		Body:    body,
		Headers: gen.UpdateUser200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func (s *Server) ResetUserPassword(ctx context.Context, request gen.ResetUserPasswordRequestObject) (gen.ResetUserPasswordResponseObject, error) {
	current, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	reset, err := s.core.ResetPassword(ctx, current.ID, request.UserId, request.Body.Version)
	if err != nil {
		return nil, err
	}
	return gen.ResetUserPassword200JSONResponse{
		Body:    toUserWithTemporaryPassword(reset),
		Headers: gen.ResetUserPassword200ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func toUserWithTemporaryPassword(issued core.UserWithTemporaryPassword) gen.UserWithTemporaryPassword {
	u := toUser(issued.UserAccount)
	return gen.UserWithTemporaryPassword{
		Id:                u.Id,
		Email:             u.Email,
		Name:              u.Name,
		Roles:             u.Roles,
		IsActive:          u.IsActive,
		LastLoginAt:       u.LastLoginAt,
		Version:           u.Version,
		UpdatedAt:         u.UpdatedAt,
		UpdatedBy:         u.UpdatedBy,
		TemporaryPassword: issued.TemporaryPassword,
	}
}

func toUserRoles(held []core.UserRole) []gen.UserRole {
	roles := make([]gen.UserRole, 0, len(held))
	for _, r := range held {
		roles = append(roles, gen.UserRole{Id: r.ID, Name: r.Name, IsSystem: r.IsSystem})
	}
	return roles
}

func toUser(u core.UserAccount) gen.User {
	user := gen.User{
		Id:          u.ID,
		Email:       u.Email,
		Name:        u.Name,
		Roles:       toUserRoles(u.Roles),
		IsActive:    u.IsActive,
		LastLoginAt: u.LastLoginAt,
		Version:     int(u.Version),
		UpdatedAt:   u.UpdatedAt,
	}
	if u.UpdatedBy != nil {
		user.UpdatedBy = toUserRef(*u.UpdatedBy)
	}
	return user
}
