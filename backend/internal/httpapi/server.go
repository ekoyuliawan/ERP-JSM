// Package httpapi implements the strict server interface generated from api/openapi.yaml
// by delegating each operation to the owning module or platform component.
package httpapi

import (
	"context"
	"time"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
)

const healthCheckTimeout = 2 * time.Second

// Pinger reports whether the database is reachable.
type Pinger interface {
	Ping(ctx context.Context) error
}

// Server satisfies gen.StrictServerInterface.
type Server struct {
	db Pinger
}

var _ gen.StrictServerInterface = (*Server)(nil)

func NewServer(db Pinger) *Server {
	return &Server{db: db}
}

func (s *Server) GetHealth(ctx context.Context, _ gen.GetHealthRequestObject) (gen.GetHealthResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, healthCheckTimeout)
	defer cancel()

	if err := s.db.Ping(ctx); err != nil {
		return gen.GetHealth503JSONResponse{Status: gen.Unavailable, Database: gen.Unavailable}, nil
	}
	return gen.GetHealth200JSONResponse{Status: gen.Ok, Database: gen.Ok}, nil
}
