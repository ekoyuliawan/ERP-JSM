package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

const problemContentType = "application/problem+json"

// WriteProblem writes an RFC 9457 error body. Every API error path goes through here so
// the frontend can rely on `code` instead of parsing messages (coding-standards.md §2a).
func WriteProblem(w http.ResponseWriter, status int, code gen.ErrorCode, detail string) {
	problem := gen.Problem{
		Type:   "about:blank",
		Title:  http.StatusText(status),
		Status: status,
		Code:   code,
	}
	if detail != "" {
		problem.Detail = &detail
	}
	w.Header().Set("Content-Type", problemContentType)
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(problem); err != nil {
		slog.Error("write problem response", "error", err)
	}
}

// StrictOptions maps the generated server's decode and handler errors to problem+json.
// Handler errors are logged but never echoed, so internal details don't leak to clients.
func StrictOptions() gen.StrictHTTPServerOptions {
	return gen.StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, err error) {
			WriteProblem(w, http.StatusBadRequest, gen.ErrorCodeInvalidRequest, err.Error())
		},
		ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			slog.ErrorContext(r.Context(), "api handler failed", "path", r.URL.Path, "error", err)
			WriteProblem(w, http.StatusInternalServerError, gen.ErrorCodeInternalError, "")
		},
	}
}

// ParamErrorHandler maps path/query parameter binding errors from the generated router.
func ParamErrorHandler(w http.ResponseWriter, _ *http.Request, err error) {
	WriteProblem(w, http.StatusBadRequest, gen.ErrorCodeInvalidRequest, err.Error())
}
