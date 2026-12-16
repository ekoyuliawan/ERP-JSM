// Tests may import test support.
package sales_test

import (
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestSeed(t *testing.T) {
	_ = testdb.New(t)
}
