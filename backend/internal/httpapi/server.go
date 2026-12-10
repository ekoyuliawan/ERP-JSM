// Package httpapi implements the strict server interface generated from api/openapi.yaml
// by delegating each operation to the owning module or platform component.
package httpapi

import (
	"context"
	"log/slog"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

const healthCheckTimeout = 2 * time.Second

type DatabaseHealthChecker interface {
	Ping(ctx context.Context) error
}

type Server struct {
	database DatabaseHealthChecker
}

var _ gen.StrictServerInterface = (*Server)(nil)

func NewServer(database DatabaseHealthChecker) *Server {
	return &Server{database: database}
}

// GetHealth answers 503 with status "ok" when only the database is down: the process
// itself is serving, so the container healthcheck still fails but the UI can tell
// "application up, database unreachable" apart from "application unreachable".
func (s *Server) GetHealth(ctx context.Context, _ gen.GetHealthRequestObject) (gen.GetHealthResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, healthCheckTimeout)
	defer cancel()

	if err := s.database.Ping(ctx); err != nil {
		slog.WarnContext(ctx, "database health check failed", "error", err)
		return gen.GetHealth503JSONResponse{Status: gen.Ok, Database: gen.Unavailable}, nil
	}
	return gen.GetHealth200JSONResponse{Status: gen.Ok, Database: gen.Ok}, nil
}
