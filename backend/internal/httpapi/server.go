// Package httpapi implements the strict server interface generated from api/openapi.yaml
// by delegating each operation to the owning module or platform component.
package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

const (
	healthCheckTimeout = 2 * time.Second
	SessionCookieName  = "erp_session"
)

type DatabaseHealthChecker interface {
	Ping(ctx context.Context) error
}

// Config is what the API serves: Modules whole, as the composition root assembles them, so a
// module added there needs no new field here.
type Config struct {
	Database      DatabaseHealthChecker
	Modules       app.Modules
	SecureCookies bool
}

var errMissingBody = errors.New("body request wajib diisi")

type Server struct {
	database      DatabaseHealthChecker
	core          core.Service
	finance       finance.Service
	sales         sales.Service
	procurement   procurement.Service
	secureCookies bool
}

var _ gen.StrictServerInterface = (*Server)(nil)

// Mount registers every API operation on r, guarded by its access marker. It fails when
// the embedded contract has an operation without a valid marker.
func Mount(r chi.Router, cfg Config) error {
	spec, err := gen.GetSpec()
	if err != nil {
		return fmt.Errorf("load embedded OpenAPI spec: %w", err)
	}
	rules, err := accessRules(spec)
	if err != nil {
		return err
	}
	server := &Server{
		database: cfg.Database, core: cfg.Modules.Core, finance: cfg.Modules.Finance, sales: cfg.Modules.Sales,
		procurement:   cfg.Modules.Procurement,
		secureCookies: cfg.SecureCookies,
	}
	gen.HandlerWithOptions(gen.NewStrictHandlerWithOptions(server, nil, StrictOptions()), gen.ChiServerOptions{
		BaseRouter:       r,
		Middlewares:      []gen.MiddlewareFunc{requireAccess(rules, cfg.Modules.Core)},
		ErrorHandlerFunc: ParamErrorHandler,
	})
	return nil
}

// GetHealth answers 503 with status "ok" when only the database is down: the process
// itself is serving, so the container healthcheck still fails but the UI can tell
// "application up, database unreachable" apart from "application unreachable".
func (s *Server) GetHealth(ctx context.Context, _ gen.GetHealthRequestObject) (gen.GetHealthResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, healthCheckTimeout)
	defer cancel()

	if err := s.database.Ping(ctx); err != nil {
		slog.WarnContext(ctx, "database health check failed", "error", err)
		return gen.GetHealth503JSONResponse{Status: gen.Ok, Database: gen.Unavailable}, nil
	}
	return gen.GetHealth200JSONResponse{Status: gen.Ok, Database: gen.Ok}, nil
}

func (s *Server) Login(ctx context.Context, request gen.LoginRequestObject) (gen.LoginResponseObject, error) {
	if request.Body == nil {
		return nil, core.ErrInvalidCredentials
	}
	result, err := s.core.Login(ctx, request.Body.Email, request.Body.Password)
	if err != nil {
		return nil, err
	}
	me, err := s.me(ctx, result.User)
	if err != nil {
		return nil, err
	}
	return gen.Login200JSONResponse{
		Body:    me,
		Headers: gen.Login200ResponseHeaders{SetCookie: s.sessionCookie(string(result.Token), result.ExpiresAt, 0)},
	}, nil
}

func (s *Server) Logout(ctx context.Context, _ gen.LogoutRequestObject) (gen.LogoutResponseObject, error) {
	current, ok := sessionFrom(ctx)
	if !ok {
		return nil, core.ErrUnauthenticated
	}
	if err := s.core.Logout(ctx, current.token); err != nil {
		return nil, err
	}
	return gen.Logout204Response{
		Headers: gen.Logout204ResponseHeaders{SetCookie: s.sessionCookie("", time.Time{}, -1)},
	}, nil
}

func (s *Server) GetMe(ctx context.Context, _ gen.GetMeRequestObject) (gen.GetMeResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	me, err := s.me(ctx, user)
	if err != nil {
		return nil, err
	}
	return gen.GetMe200JSONResponse(me), nil
}

func (s *Server) ChangeMyPassword(ctx context.Context, request gen.ChangeMyPasswordRequestObject) (gen.ChangeMyPasswordResponseObject, error) {
	current, ok := sessionFrom(ctx)
	if !ok {
		return nil, errNoSession
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	err := s.core.ChangePassword(ctx, core.PasswordChange{
		UserID: current.user.ID, Session: current.token,
		Current: request.Body.CurrentPassword, New: request.Body.NewPassword,
	})
	if err != nil {
		return nil, err
	}
	return gen.ChangeMyPassword204Response{}, nil
}

// sessionCookie is HttpOnly so scripts cannot read the token and SameSite=Strict so other
// sites cannot send it (ADR 0006). maxAge -1 deletes the cookie.
func (s *Server) sessionCookie(value string, expires time.Time, maxAge int) string {
	cookie := http.Cookie{
		Name:     SessionCookieName,
		Value:    value,
		Path:     "/",
		Expires:  expires,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   s.secureCookies,
		SameSite: http.SameSiteStrictMode,
	}
	return cookie.String()
}

func (s *Server) GetCompanySettings(ctx context.Context, _ gen.GetCompanySettingsRequestObject) (gen.GetCompanySettingsResponseObject, error) {
	settings, err := s.core.CompanySettings(ctx)
	if err != nil {
		return nil, err
	}
	return gen.GetCompanySettings200JSONResponse(toCompanySettings(settings)), nil
}

func (s *Server) UpdateCompanySettings(ctx context.Context, request gen.UpdateCompanySettingsRequestObject) (gen.UpdateCompanySettingsResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, errMissingBody
	}
	change := core.CompanySettingsChange{
		LegalName:            request.Body.LegalName,
		NPWP:                 request.Body.Npwp,
		NITKU:                valueOr(request.Body.Nitku),
		Address:              request.Body.Address,
		PaymentInstructions:  valueOr(request.Body.PaymentInstructions),
		SignatoryName:        valueOr(request.Body.SignatoryName),
		SignatoryTitle:       valueOr(request.Body.SignatoryTitle),
		SigningCity:          valueOr(request.Body.SigningCity),
		Phone:                valueOr(request.Body.Phone),
		Email:                valueOr(request.Body.Email),
		FiscalYearStartMonth: time.Month(request.Body.FiscalYearStartMonth),
		Version:              request.Body.Version,
	}
	settings, err := s.core.UpdateCompanySettings(ctx, user.ID, change)
	if err != nil {
		return nil, err
	}
	return gen.UpdateCompanySettings200JSONResponse(toCompanySettings(settings)), nil
}

func toCompanySettings(settings core.CompanySettings) gen.CompanySettings {
	body := gen.CompanySettings{
		LegalName:                  settings.LegalName,
		Npwp:                       settings.NPWP,
		Nitku:                      settings.NITKU,
		Address:                    settings.Address,
		PaymentInstructions:        settings.PaymentInstructions,
		SignatoryName:              settings.SignatoryName,
		SignatoryTitle:             settings.SignatoryTitle,
		SigningCity:                settings.SigningCity,
		Phone:                      settings.Phone,
		Email:                      settings.Email,
		BaseCurrencyCode:           settings.BaseCurrencyCode,
		FiscalYearStartMonth:       int(settings.FiscalYearStartMonth),
		FiscalYearStartMonthLocked: settings.FiscalYearStartMonthLocked,
		Version:                    int(settings.Version),
		UpdatedAt:                  settings.UpdatedAt,
	}
	if by := settings.UpdatedBy; by != nil {
		body.UpdatedBy = toUserRef(*by)
	}
	return body
}

func toUserRef(u core.UserRef) *gen.UserRef {
	return &gen.UserRef{Id: u.ID, Email: u.Email, Name: u.Name}
}

// me is the signed-in User, with the company facts every page may need.
func (s *Server) me(ctx context.Context, user core.User) (gen.Me, error) {
	permissions := make([]gen.Permission, 0, len(user.Permissions))
	for _, p := range user.Permissions {
		permissions = append(permissions, gen.Permission(p))
	}
	settings, err := s.core.CompanySettings(ctx)
	if err != nil {
		return gen.Me{}, fmt.Errorf("read company settings: %w", err)
	}
	costCenters, err := s.core.ActiveCostCenters(ctx)
	if err != nil {
		return gen.Me{}, fmt.Errorf("read cost centers: %w", err)
	}
	roles, err := s.core.RolesOfUser(ctx, user.ID)
	if err != nil {
		return gen.Me{}, fmt.Errorf("read roles: %w", err)
	}
	forbidsOwnPosting, err := s.finance.ForbidsPostingOwnSubmission(ctx)
	if err != nil {
		return gen.Me{}, fmt.Errorf("read approval settings: %w", err)
	}
	openSince, err := s.finance.OpenSince(ctx)
	if err != nil {
		return gen.Me{}, fmt.Errorf("read fiscal periods: %w", err)
	}
	company := gen.CompanyHeading{
		LegalName: settings.LegalName, Npwp: settings.NPWP, Address: settings.Address,
		PaymentInstructions: settings.PaymentInstructions,
		SignatoryName:       settings.SignatoryName, SignatoryTitle: settings.SignatoryTitle,
		SigningCity: settings.SigningCity, Phone: settings.Phone, Email: settings.Email,
	}
	if settings.LogoVersion != nil {
		company.LogoVersion = new(settings.LogoVersion.String())
	}
	me := gen.Me{
		Id: user.ID, Email: user.Email, Name: user.Name, Permissions: permissions,
		Roles:                toUserRoles(roles),
		MustChangePassword:   user.MustChangePassword,
		UsesCostCenters:      len(costCenters) > 0,
		FiscalYearStartMonth: int(settings.FiscalYearStartMonth),
		Company:              company,

		ForbidPostingOwnSubmission: forbidsOwnPosting,
	}
	if openSince != nil {
		me.OpenSince = &openapi_types.Date{Time: *openSince}
	}
	return me, nil
}
