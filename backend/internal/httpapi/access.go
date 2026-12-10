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

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

const (
	markerPublic        = "x-public"
	markerAuthenticated = "x-authenticated"
	markerPermission    = "x-required-permission"
)

var permissionPattern = regexp.MustCompile(`^[a-z][a-z_]*\.(create|read|update|submit|approve|post|void)$`)

// errPermissionDenied is returned for every x-required-permission operation until the
// first such operation ships together with the permission check (ticket #6): denying is
// the only safe default for an operation whose permission cannot be verified yet.
var errPermissionDenied = errors.New("permission denied")

type accessKind int

const (
	accessPublic accessKind = iota + 1
	accessAuthenticated
	accessPermission
)

type accessRule struct {
	kind       accessKind
	permission string
}

// accessRules reads the access marker of every operation in the contract. It fails, naming
// every offending operation, unless each has exactly one well-formed marker, so an endpoint
// can never be served without a deliberate access decision (coding-standards.md §2a).
func accessRules(doc *openapi3.T) (map[string]accessRule, error) {
	rules := map[string]accessRule{}
	var problems []string
	for path, item := range doc.Paths.Map() {
		for method, op := range item.Operations() {
			rule, err := accessRuleOf(op)
			if err != nil {
				problems = append(problems, fmt.Sprintf("%s %s: %v", method, path, err))
				continue
			}
			rules[op.OperationID] = rule
		}
	}
	if len(problems) > 0 {
		slices.Sort(problems)
		return nil, fmt.Errorf("penanda akses tidak valid:\n%s", strings.Join(problems, "\n"))
	}
	return rules, nil
}

func accessRuleOf(op *openapi3.Operation) (accessRule, error) {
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
	value := op.Extensions[found[0]]
	switch found[0] {
	case markerPublic, markerAuthenticated:
		if value != true {
			return accessRule{}, fmt.Errorf("%s harus bernilai true, bukan %v", found[0], value)
		}
		if found[0] == markerPublic {
			return accessRule{kind: accessPublic}, nil
		}
		return accessRule{kind: accessAuthenticated}, nil
	default:
		permission, ok := value.(string)
		if !ok || !permissionPattern.MatchString(permission) {
			return accessRule{}, fmt.Errorf("%s harus berbentuk <resource>.<action>, bukan %v", markerPermission, value)
		}
		return accessRule{kind: accessPermission, permission: permission}, nil
	}
}

type sessionContextKey struct{}

type session struct {
	user  core.User
	token core.SessionToken
}

func sessionFrom(ctx context.Context) (session, bool) {
	s, ok := ctx.Value(sessionContextKey{}).(session)
	return s, ok
}

// requireAccess enforces each operation's access marker before its handler runs.
func requireAccess(rules map[string]accessRule, authenticator core.Service) gen.StrictMiddlewareFunc {
	return func(next gen.StrictHandlerFunc, operationID string) gen.StrictHandlerFunc {
		rule, known := rules[operationID]
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
			if !known {
				return nil, fmt.Errorf("operation %s has no access rule", operationID)
			}
			if rule.kind == accessPublic {
				return next(ctx, w, r, request)
			}
			cookie, err := r.Cookie(SessionCookieName)
			if err != nil {
				return nil, core.ErrUnauthenticated
			}
			token := core.SessionToken(cookie.Value)
			user, err := authenticator.Authenticate(ctx, token)
			if err != nil {
				return nil, err
			}
			if rule.kind == accessPermission {
				return nil, errPermissionDenied
			}
			ctx = context.WithValue(ctx, sessionContextKey{}, session{user: user, token: token})
			return next(ctx, w, r, request)
		}
	}
}
