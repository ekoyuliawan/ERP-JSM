// Package app is the composition root: it assembles the modules the way the server runs them.
// The server and every backend test needing finance or sales build them through New, so no test
// runs a configuration production does not, e.g. finance without a Source Document's pending
// counter.
package app

import (
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// Modules are the module Services of one Instance, sharing one pool and one clock.
type Modules struct {
	Core    core.Service
	Finance finance.Service
	Sales   sales.Service
}

// New assembles core, finance and sales on pool, with now as their clock. finance counts the
// SUBMITTED documents of every module that owns some before a Fiscal Period closes, without
// importing them (ADR 0012).
func New(pool *pgxpool.Pool, now func() time.Time) Modules {
	coreService := core.New(pool, now)
	financeService := finance.New(pool, coreService, now, sales.NewPendingInvoiceCounter(pool))
	return Modules{
		Core:    coreService,
		Finance: financeService,
		Sales:   sales.New(pool, coreService, financeService, now),
	}
}
