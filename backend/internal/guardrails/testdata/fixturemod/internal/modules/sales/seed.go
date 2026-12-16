// Production code may use neither test support nor testing itself, so the tests gate
// (scripts/check-tests.mjs) can trust a non-test file importing testing to be test support.
package sales

import (
	// want: depguard
	"testing"

	// want: depguard
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func Seed(tb testing.TB) string {
	return testdb.New(tb)
}
