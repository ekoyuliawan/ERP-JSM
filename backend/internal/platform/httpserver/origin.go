package httpserver

import (
	"net/http"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

// requireAppOrigin is the CSRF defence (ADR 0006): browsers attach Origin to every
// non-GET request, so a state-changing request whose Origin is missing or not exactly the
// app's own was not sent by this app's pages. SameSite=Strict is the second layer.
func requireAppOrigin(appOrigin string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			safe := r.Method == http.MethodGet || r.Method == http.MethodHead
			if !safe && r.Header.Get("Origin") != appOrigin {
				httpapi.WriteProblem(w, http.StatusForbidden, gen.ErrorCodeOriginRejected, "")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
