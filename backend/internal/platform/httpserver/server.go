// Package httpserver assembles the single-origin HTTP handler: the generated API routes
// plus the embedded SPA (ADR 0002: one application container per Instance).
package httpserver

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

const apiPrefix = "/api/"

type Deps struct {
	Database      httpapi.DatabaseHealthChecker
	Core          core.Service
	SecureCookies bool
	Web           fs.FS
}

func NewRouter(deps Deps) (http.Handler, error) {
	api, err := httpapi.NewHandler(httpapi.Config{
		Database:      deps.Database,
		Core:          deps.Core,
		SecureCookies: deps.SecureCookies,
	})
	if err != nil {
		return nil, err
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Recoverer)
	gen.HandlerWithOptions(api, gen.ChiServerOptions{BaseRouter: r, ErrorHandlerFunc: httpapi.ParamErrorHandler})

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

// spaHandler serves static assets and falls back to index.html so that client-side
// routes (e.g. /settings/company) survive a browser reload.
func spaHandler(web fs.FS) http.Handler {
	files := http.FileServerFS(web)
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		name := strings.TrimPrefix(req.URL.Path, "/")
		if name != "" {
			if info, err := fs.Stat(web, name); err == nil && !info.IsDir() {
				files.ServeHTTP(w, req)
				return
			}
		}
		index, err := fs.ReadFile(web, "index.html")
		if err != nil {
			http.Error(w, "frontend belum di-build", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(index)
	})
}
