package core

import "math"

// Optimistic locking of a record a User edits (coding-standards.md): the client sends the
// version it read, and the change applies only while that is still the stored version.

// VersionViolations is the field error of a change that did not send the version it edited:
// versions start at 1, so 0 means none was sent.
func VersionViolations(edited int) []FieldError {
	if edited >= 1 {
		return nil
	}
	return []FieldError{{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"}}
}

// IsCurrentVersion reports whether the version a client edited is still the stored one. No
// stored version lies outside 1..int32, so such an edited version is always stale; once this
// holds, int32(edited) is exact.
func IsCurrentVersion(edited int, current int32) bool {
	return edited >= 1 && edited <= math.MaxInt32 && int32(edited) == current
}
