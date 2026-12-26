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
	filter := core.UserFilter{IsActive: request.Params.IsActive}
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
	u := toUser(created.UserAccount)
	return gen.CreateUser201JSONResponse{
		Body: gen.UserWithTemporaryPassword{
			Id:                u.Id,
			Email:             u.Email,
			Name:              u.Name,
			Roles:             u.Roles,
			IsActive:          u.IsActive,
			LastLoginAt:       u.LastLoginAt,
			Version:           u.Version,
			UpdatedAt:         u.UpdatedAt,
			UpdatedBy:         u.UpdatedBy,
			TemporaryPassword: created.TemporaryPassword,
		},
		Headers: gen.CreateUser201ResponseHeaders{CacheControl: "no-store"},
	}, nil
}

func toUser(u core.UserAccount) gen.User {
	roles := make([]gen.UserRole, 0, len(u.Roles))
	for _, r := range u.Roles {
		roles = append(roles, gen.UserRole{Id: r.ID, Name: r.Name, IsSystem: r.IsSystem})
	}
	user := gen.User{
		Id:          u.ID,
		Email:       u.Email,
		Name:        u.Name,
		Roles:       roles,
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
