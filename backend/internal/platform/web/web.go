// Package web embeds the production SPA build. The frontend build output is copied into
// dist/ before `go build` (see the Dockerfile); in development Vite serves the SPA instead.
package web

import (
	"embed"
	"fmt"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

func FS() (fs.FS, error) {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		return nil, fmt.Errorf("embedded SPA: %w", err)
	}
	return sub, nil
}
