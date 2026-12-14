package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/config"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/httpserver"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/web"
)

const shutdownTimeout = 15 * time.Second

func serve(ctx context.Context, cfg config.Config, pool *pgxpool.Pool) error {
	spa, err := web.FS()
	if err != nil {
		return fmt.Errorf("load embedded SPA: %w", err)
	}
	coreService := core.New(pool, time.Now)
	// finance asks sales how many Sales Invoices await posting before a period closes, without
	// importing sales (ADR 0012).
	financeService := finance.New(pool, coreService, time.Now, sales.NewPendingInvoiceCounter(pool))
	handler, err := httpserver.NewRouter(httpserver.Deps{
		API: httpapi.Config{
			Database:      db.NewHealthChecker(pool),
			Core:          coreService,
			Finance:       financeService,
			Sales:         sales.New(pool, coreService, financeService, time.Now),
			SecureCookies: cfg.SecureCookies,
		},
		AppOrigin: cfg.AppOrigin,
		Web:       spa,
	})
	if err != nil {
		return fmt.Errorf("build router: %w", err)
	}

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("serving", "addr", cfg.HTTPAddr)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("http server: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	return nil
}
