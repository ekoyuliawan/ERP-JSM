// Package httpserver assembles the single-origin HTTP handler: the generated API routes
// plus the embedded SPA (ADR 0002: one application container per Instance).
package httpserver

import (
	"compress/gzip"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

const apiPrefix = "/api/"

type Deps struct {
	API httpapi.Config
	// AppOrigin is the only origin allowed to send state-changing requests (CSRF).
	AppOrigin string
	Web       fs.FS
}

func NewRouter(deps Deps) (http.Handler, error) {
	if deps.AppOrigin == "" {
		return nil, errors.New("origin aplikasi (ERP_APP_ORIGIN) wajib diisi agar request lintas situs dapat ditolak")
	}
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Recoverer, requireAppOrigin(deps.AppOrigin))
	if err := httpapi.Mount(r, deps.API); err != nil {
		return nil, fmt.Errorf("mount API: %w", err)
	}

	spa := spaHandler(deps.Web)
	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		if strings.HasPrefix(req.URL.Path, apiPrefix) {
			httpapi.WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, "")
			return
		}
		spa.ServeHTTP(w, req)
	})
	return r, nil
}

// assetsPrefix holds the files Vite names after a hash of their content, so a given name
// never changes and may be cached for good.
const assetsPrefix = "assets/"

// compressibleTypes are the application's own text files. API answers never pass through
// the compressor: they mix stored data with what the user sent, and are small.
var compressibleTypes = []string{"text/html", "text/css", "text/javascript", "application/javascript", "image/svg+xml"}

// spaHandler serves static assets, gzipped when asked, and falls back to index.html so that
// client-side routes (e.g. /settings/company) survive a browser reload. A missing file under
// /assets/ is a 404 instead: an open page from the previous version asking for it would
// otherwise receive HTML as JavaScript.
func spaHandler(web fs.FS) http.Handler {
	files := http.FileServerFS(web)
	static := http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		name := strings.TrimPrefix(req.URL.Path, "/")
		if name != "" {
			if info, err := fs.Stat(web, name); err == nil && !info.IsDir() {
				if strings.HasPrefix(name, assetsPrefix) {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				files.ServeHTTP(w, req)
				return
			}
		}
		if strings.HasPrefix(name, assetsPrefix) {
			http.NotFound(w, req)
			return
		}
		index, err := fs.ReadFile(web, "index.html")
		if err != nil {
			http.Error(w, "frontend belum di-build", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(index)
	})
	compressed := middleware.Compress(gzip.DefaultCompression, compressibleTypes...)(static)
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		// The compressor would gzip a partial answer, which the browser cannot read.
		req.Header.Del("Range")
		// The compressor names Vary only on what it compresses; a shared cache needs it on
		// the plain copy too.
		w.Header().Set("Vary", "Accept-Encoding")
		compressed.ServeHTTP(w, req)
	})
}
