package httpapi

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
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
