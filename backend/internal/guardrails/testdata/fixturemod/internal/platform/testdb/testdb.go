// Test support may import testing: it exists only to serve _test.go files.
package testdb

import "testing"

func New(tb testing.TB) string {
	tb.Helper()
	return ""
}
