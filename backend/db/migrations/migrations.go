// Package migrations embeds the goose migrations shared by every module, so the binary
// can apply them with `api migrate up` and tests can apply the very same files.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
