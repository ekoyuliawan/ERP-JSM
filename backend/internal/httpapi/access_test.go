package httpapi

import (
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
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
