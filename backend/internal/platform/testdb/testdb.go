// Package testdb gives behaviour tests a real, isolated PostgreSQL 19 database.
//
// One container is started per test package (see Main). The schema is migrated once into a
// template database, and every test gets its own clone of it, so tests are isolated from
// each other without paying for a container or a migration run per test.
package testdb

import (
	"context"
	"errors"
	"fmt"
	"os"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/migrate"
)

const (
	image            = "postgres:19-alpine"
	adminDatabase    = "erp_admin"
	templateDatabase = "erp_template"
	setupTimeout     = 2 * time.Minute
)

type cluster struct {
	container *postgres.PostgresContainer
	admin     *pgxpool.Pool
	baseDSN   string
}

var (
	startOnce sync.Once
	shared    *cluster
	errStart  error

	// CREATE DATABASE ... TEMPLATE fails if another clone of the same template is in progress.
	cloneMu sync.Mutex
	counter atomic.Int64
)

// Main runs a package's tests and terminates the shared container afterwards. Use it from
// TestMain in every package that calls New or NewEmpty: os.Exit(testdb.Main(m)).
func Main(m *testing.M) int {
	code := m.Run()
	if shared != nil {
		shared.admin.Close()
		if err := testcontainers.TerminateContainer(shared.container); err != nil {
			fmt.Fprintf(os.Stderr, "testdb: terminate container: %v\n", err)
		}
	}
	return code
}

func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	return newDatabase(t, templateDatabase)
}

// NewEmpty is for testing migrations themselves; everything else wants New.
func NewEmpty(t *testing.T) *pgxpool.Pool {
	t.Helper()
	return newDatabase(t, "template0")
}

func newDatabase(t *testing.T, template string) *pgxpool.Pool {
	t.Helper()
	c := start(t)
	ctx, cancel := context.WithTimeout(context.Background(), setupTimeout)
	defer cancel()

	name := fmt.Sprintf("test_%d", counter.Add(1))
	cloneMu.Lock()
	_, err := c.admin.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize()+" TEMPLATE "+pgx.Identifier{template}.Sanitize())
	cloneMu.Unlock()
	if err != nil {
		t.Fatalf("create test database: %v", err)
	}

	pool, err := c.connect(ctx, name)
	if err != nil {
		t.Fatalf("connect to test database: %v", err)
	}
	t.Cleanup(func() {
		pool.Close()
		dropCtx, dropCancel := context.WithTimeout(context.Background(), setupTimeout)
		defer dropCancel()
		if _, err := c.admin.Exec(dropCtx, "DROP DATABASE "+pgx.Identifier{name}.Sanitize()+" WITH (FORCE)"); err != nil {
			t.Errorf("drop test database: %v", err)
		}
	})
	return pool
}

func start(t *testing.T) *cluster {
	t.Helper()
	startOnce.Do(func() {
		shared, errStart = startClusterRetrying()
	})
	if errStart != nil {
		t.Fatalf("start test database: %v", errStart)
	}
	return shared
}

// startClusterRetrying starts the cluster, trying again a few times. Test packages run as
// separate processes that share one testcontainers reaper; a package that finds the reaper
// another one has just created still in status "created" fails ("wait for reaper ...:
// unexpected container status"), and finds it running on the next try.
func startClusterRetrying() (*cluster, error) {
	const attempts = 3
	var errs []error
	for i := range attempts {
		if i > 0 {
			time.Sleep(time.Second)
		}
		c, err := startCluster()
		if err == nil {
			return c, nil
		}
		errs = append(errs, err)
	}
	return nil, errors.Join(errs...)
}

func startCluster() (*cluster, error) {
	if err := pinWindowsDockerHost(); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), setupTimeout)
	defer cancel()

	ctr, err := postgres.Run(ctx, image,
		postgres.WithDatabase(adminDatabase),
		postgres.WithUsername("erp"),
		postgres.WithPassword("erp"),
		postgres.BasicWaitStrategies(),
	)
	if err != nil {
		if ctr != nil {
			_ = testcontainers.TerminateContainer(ctr)
		}
		return nil, fmt.Errorf("start postgres container: %w", err)
	}
	dsn, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		_ = testcontainers.TerminateContainer(ctr)
		return nil, fmt.Errorf("postgres connection string: %w", err)
	}

	c := &cluster{container: ctr, baseDSN: dsn}
	if c.admin, err = c.connect(ctx, adminDatabase); err != nil {
		_ = testcontainers.TerminateContainer(ctr)
		return nil, err
	}
	if err := c.prepareTemplate(ctx); err != nil {
		c.admin.Close()
		_ = testcontainers.TerminateContainer(ctr)
		return nil, err
	}
	return c, nil
}

// pinWindowsDockerHost names Docker Desktop's pipe in DOCKER_HOST when nothing else does. Without
// it testcontainers finds Docker by stat-ing that pipe, which fails with "All pipe instances are
// busy" while other test packages are connecting, and then reports "rootless Docker is not
// supported on Windows". The Docker client named by DOCKER_HOST waits for a busy pipe instead.
func pinWindowsDockerHost() error {
	if runtime.GOOS != "windows" || os.Getenv("DOCKER_HOST") != "" {
		return nil
	}
	if err := os.Setenv("DOCKER_HOST", "npipe:////./pipe/docker_engine"); err != nil {
		return fmt.Errorf("set DOCKER_HOST: %w", err)
	}
	return nil
}

func (c *cluster) prepareTemplate(ctx context.Context) error {
	if _, err := c.admin.Exec(ctx, "CREATE DATABASE "+templateDatabase); err != nil {
		return fmt.Errorf("create template database: %w", err)
	}
	pool, err := c.connect(ctx, templateDatabase)
	if err != nil {
		return err
	}
	// The template must have no open connections before it can be cloned.
	defer pool.Close()
	if _, err := migrate.Up(ctx, pool); err != nil {
		return fmt.Errorf("migrate template database: %w", err)
	}
	return nil
}

func (c *cluster) connect(ctx context.Context, database string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(c.baseDSN)
	if err != nil {
		return nil, fmt.Errorf("parse test database DSN: %w", err)
	}
	cfg.ConnConfig.Database = database
	// As few connections as pgxpool gives a 2-CPU machine such as CI, so code that waits for a
	// second connection while holding one deadlocks here too instead of only in CI.
	cfg.MaxConns = 4
	pool, err := db.OpenConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect to %s: %w", database, err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping %s: %w", database, err)
	}
	return pool, nil
}
