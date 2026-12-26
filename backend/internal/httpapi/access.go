package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/go-chi/chi/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

const (
	markerPublic        = "x-public"
	markerAuthenticated = "x-authenticated"
	markerPermission    = "x-required-permission"
)

var permissionPattern = regexp.MustCompile(`^[a-z][a-z_]*\.(create|read|update|submit|approve|post|void)$`)

var (
	errPermissionDenied       = errors.New("permission denied")
	errPasswordChangeRequired = errors.New("password sementara belum diganti")
)

type accessKind int

const (
	accessPublic accessKind = iota + 1
	accessAuthenticated
	accessPermission
)

type accessRule struct {
	kind accessKind
	// permissions are the Permissions of an accessPermission rule; holding any one suffices.
	permissions []core.Permission
}

func (rule accessRule) allows(user core.User) bool {
	return slices.ContainsFunc(rule.permissions, user.Can)
}

// accessRules reads the access marker of every operation in the contract, keyed by
// "<METHOD> <path template>". It fails, naming
// every offending operation, unless each has exactly one well-formed marker, so an endpoint
// can never be served without a deliberate access decision (coding-standards.md §2a).
func accessRules(doc *openapi3.T) (map[string]accessRule, error) {
	catalog := permissionCatalog(doc)
	rules := map[string]accessRule{}
	var problems []string
	for path, item := range doc.Paths.Map() {
		for method, op := range item.Operations() {
			rule, err := accessRuleOf(op, catalog)
			if err != nil {
				problems = append(problems, fmt.Sprintf("%s %s: %v", method, path, err))
				continue
			}
			rules[routeKey(method, path)] = rule
		}
	}
	if len(problems) > 0 {
		slices.Sort(problems)
		return nil, fmt.Errorf("penanda akses tidak valid:\n%s", strings.Join(problems, "\n"))
	}
	return rules, nil
}

// chi route patterns use the same {param} syntax as OpenAPI path templates.
func routeKey(method, pathTemplate string) string {
	return method + " " + pathTemplate
}

// PermissionCatalog is every Permission the application defines: the Permission enum of
// the embedded contract. Migrations must seed exactly these into core_permissions.
func PermissionCatalog() ([]string, error) {
	spec, err := gen.GetSpec()
	if err != nil {
		return nil, fmt.Errorf("load embedded OpenAPI spec: %w", err)
	}
	return permissionCatalog(spec), nil
}

// permissionCatalog is the Permission enum of the contract. A required permission outside
// it is a typo that would lock every User out of the operation, so it is rejected up front.
func permissionCatalog(doc *openapi3.T) []string {
	var catalog []string
	if doc.Components == nil {
		return catalog
	}
	schema, ok := doc.Components.Schemas["Permission"]
	if !ok || schema.Value == nil {
		return catalog
	}
	for _, value := range schema.Value.Enum {
		if code, ok := value.(string); ok {
			catalog = append(catalog, code)
		}
	}
	return catalog
}

func accessRuleOf(op *openapi3.Operation, catalog []string) (accessRule, error) {
	var found []string
	for _, marker := range []string{markerPublic, markerAuthenticated, markerPermission} {
		if _, ok := op.Extensions[marker]; ok {
			found = append(found, marker)
		}
	}
	if len(found) != 1 {
		return accessRule{}, fmt.Errorf("butuh tepat satu dari %s, %s, %s; ditemukan %v",
			markerPublic, markerAuthenticated, markerPermission, found)
	}
	marker, value := found[0], op.Extensions[found[0]]
	if marker == markerPermission {
		permissions, err := requiredPermissions(value, catalog)
		if err != nil {
			return accessRule{}, err
		}
		return accessRule{kind: accessPermission, permissions: permissions}, nil
	}
	if value != true {
		return accessRule{}, fmt.Errorf("%s harus bernilai true, bukan %v", marker, value)
	}
	if marker == markerPublic {
		return accessRule{kind: accessPublic}, nil
	}
	return accessRule{kind: accessAuthenticated}, nil
}

// requiredPermissions reads an x-required-permission value: one Permission, or a non-empty
// list of Permissions of which any one is enough.
func requiredPermissions(value any, catalog []string) ([]core.Permission, error) {
	var names []any
	switch v := value.(type) {
	case string:
		names = []any{v}
	case []any:
		names = v
	}
	if len(names) == 0 {
		return nil, fmt.Errorf("%s harus satu Permission atau daftar Permission, bukan %v", markerPermission, value)
	}
	permissions := make([]core.Permission, 0, len(names))
	for _, name := range names {
		permission, ok := name.(string)
		if !ok || !permissionPattern.MatchString(permission) {
			return nil, fmt.Errorf("%s harus berbentuk <resource>.<action>, bukan %v", markerPermission, name)
		}
		if !slices.Contains(catalog, permission) {
			return nil, fmt.Errorf("%s %q tidak ada di katalog Permission (components.schemas.Permission)", markerPermission, permission)
		}
		permissions = append(permissions, core.Permission(permission))
	}
	return permissions, nil
}

type sessionContextKey struct{}

type session struct {
	user  core.User
	token core.SessionToken
}

// errNoSession means an operation guarded by its access marker ran without a Session: a
// wiring bug, so it is answered as an internal error.
var errNoSession = errors.New("guarded operation reached without a session")

// currentUser is the User of the Session that requireAccess attached to ctx.
func currentUser(ctx context.Context) (core.User, error) {
	s, ok := sessionFrom(ctx)
	if !ok {
		return core.User{}, errNoSession
	}
	return s.user, nil
}

func sessionFrom(ctx context.Context) (session, bool) {
	s, ok := ctx.Value(sessionContextKey{}).(session)
	return s, ok
}

// requireAccess runs as a per-route chi middleware, i.e. before the strict server decodes
// the request body, so a request without a Session gets 401 even when its body is invalid.
func requireAccess(rules map[string]accessRule, authenticator core.Service) gen.MiddlewareFunc {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := routeKey(r.Method, chi.RouteContext(r.Context()).RoutePattern())
			rule, known := rules[key]
			if !known {
				writeErrorProblem(w, r, fmt.Errorf("route %s has no access rule", key))
				return
			}
			if rule.kind == accessPublic {
				next.ServeHTTP(w, r)
				return
			}
			user, token, err := authenticate(r, authenticator)
			if err == nil && rule.kind == accessPermission {
				err = permit(rule, user)
			}
			if err != nil {
				writeErrorProblem(w, r, err)
				return
			}
			ctx := context.WithValue(r.Context(), sessionContextKey{}, session{user: user, token: token})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// permit decides an operation guarded by a Permission. A Temporary Password is known to whoever
// handed it over, so nothing runs under it until its User has replaced it (ADR 0020).
func permit(rule accessRule, user core.User) error {
	if user.MustChangePassword {
		return errPasswordChangeRequired
	}
	if !rule.allows(user) {
		return errPermissionDenied
	}
	return nil
}

func authenticate(r *http.Request, authenticator core.Service) (core.User, core.SessionToken, error) {
	cookie, err := r.Cookie(SessionCookieName)
	if err != nil {
		return core.User{}, "", core.ErrUnauthenticated
	}
	token := core.SessionToken(cookie.Value)
	user, err := authenticator.Authenticate(r.Context(), token)
	return user, token, err
}
