package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/go-chi/chi/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func loadSpec(t *testing.T, path string) *openapi3.T {
	t.Helper()
	doc, err := openapi3.NewLoader().LoadFromFile(path)
	if err != nil {
		t.Fatalf("load %s: %v", path, err)
	}
	return doc
}

func TestEveryOperationInTheContractHasExactlyOneAccessMarker(t *testing.T) {
	doc := loadSpec(t, "../../../api/openapi.yaml")

	rules, err := accessRules(doc)
	if err != nil {
		t.Fatal(err)
	}

	operations := 0
	for _, item := range doc.Paths.Map() {
		operations += len(item.Operations())
	}
	if len(rules) != operations {
		t.Fatalf("%d access rules for %d operations", len(rules), operations)
	}
}

func TestAccessMarkerCheckNamesEveryUnguardedOperation(t *testing.T) {
	_, err := accessRules(loadSpec(t, "testdata/access-markers.yaml"))
	if err == nil {
		t.Fatal("a contract with unguarded operations must be rejected")
	}

	for _, path := range []string{"/unguarded", "/double", "/public-false", "/bad-permission", "/uncatalogued", "/empty-list", "/uncatalogued-in-list"} {
		if !strings.Contains(err.Error(), "GET "+path+":") {
			t.Errorf("error does not name GET %s:\n%v", path, err)
		}
	}
	if strings.Contains(err.Error(), "/guarded:") || strings.Contains(err.Error(), "/guarded-by-any:") {
		t.Errorf("a well-guarded operation was reported:\n%v", err)
	}
}

// The server reads its access markers and Permission catalog from the contract embedded in
// gen, so that copy must be the contract itself, every operation and every Permission.
func TestTheServerGuardsWithTheContractInApi(t *testing.T) {
	source := loadSpec(t, "../../../api/openapi.yaml")
	embedded, err := gen.GetSpec()
	if err != nil {
		t.Fatal(err)
	}

	want, err := accessRules(source)
	if err != nil {
		t.Fatal(err)
	}
	got, err := accessRules(embedded)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("embedded contract guards %d operations differently from api/openapi.yaml (%d)", len(got), len(want))
	}
	if !slices.Equal(permissionCatalog(embedded), permissionCatalog(source)) {
		t.Fatal("embedded contract defines another Permission catalog than api/openapi.yaml")
	}
}

// pendingUser is a User who holds every Permission and still has their Temporary Password.
type pendingUser struct{ core.Service }

func (pendingUser) Authenticate(context.Context, core.SessionToken) (core.User, error) {
	catalog, err := PermissionCatalog()
	if err != nil {
		return core.User{}, err
	}
	user := core.User{MustChangePassword: true}
	for _, code := range catalog {
		user.Permissions = append(user.Permissions, core.Permission(code))
	}
	return user, nil
}

func TestATemporaryPasswordClosesEveryOperationGuardedByAPermission(t *testing.T) {
	rules, err := accessRules(loadSpec(t, "../../../api/openapi.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	guarded := requireAccess(rules, pendingUser{})(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	closed := 0
	for key, rule := range rules {
		method, pattern, _ := strings.Cut(key, " ")
		route := chi.NewRouteContext()
		route.RoutePatterns = []string{pattern}
		req := httptest.NewRequestWithContext(context.WithValue(t.Context(), chi.RouteCtxKey, route), method, "/", nil)
		req.AddCookie(&http.Cookie{Name: SessionCookieName, Value: "token"})
		res := httptest.NewRecorder()

		guarded.ServeHTTP(res, req)

		want := http.StatusNoContent
		if rule.kind == accessPermission {
			want = http.StatusForbidden
			closed++
			if !strings.Contains(res.Body.String(), "PASSWORD_CHANGE_REQUIRED") {
				t.Errorf("%s: body %s, want PASSWORD_CHANGE_REQUIRED", key, res.Body)
			}
		}
		if res.Code != want {
			t.Errorf("%s: status %d, want %d", key, res.Code, want)
		}
	}
	if closed == 0 {
		t.Fatal("the contract guards no operation by a Permission")
	}
}

// The generator pairs x-enum-varnames with the enum by position, so one Permission added without
// its name renames every constant after it, and a check then asks for another Permission.
func TestEveryPermissionConstantIsNamedAfterItsPermission(t *testing.T) {
	doc := loadSpec(t, "../../../api/openapi.yaml")
	schema := doc.Components.Schemas["Permission"].Value

	names, _ := schema.Extensions["x-enum-varnames"].([]any)
	if len(names) != len(schema.Enum) {
		t.Errorf("x-enum-varnames has %d names for %d Permissions", len(names), len(schema.Enum))
	}
	for i := range min(len(names), len(schema.Enum)) {
		code, _ := schema.Enum[i].(string)
		name, _ := names[i].(string)
		want := "Permission" + strings.NewReplacer("_", "", ".", "").Replace(code)
		if !strings.EqualFold(name, want) {
			t.Fatalf("Permission %d, %q, is named %s", i, code, name)
		}
	}
}
