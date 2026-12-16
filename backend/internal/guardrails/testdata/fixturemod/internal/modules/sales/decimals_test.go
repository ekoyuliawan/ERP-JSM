// Tests may parse literal amounts with a panicking parser.
package sales_test

import (
	"testing"

	"github.com/shopspring/decimal"
)

func TestLiteral(t *testing.T) {
	_ = decimal.RequireFromString("1.5")
}
