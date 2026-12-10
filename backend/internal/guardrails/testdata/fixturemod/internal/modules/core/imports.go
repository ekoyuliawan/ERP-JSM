package core

import (
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	// want: depguard
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	// want: depguard
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/httpserver"
)

var (
	_ finance.Service
	_ = store.Query
	_ = httpserver.Noop
)
