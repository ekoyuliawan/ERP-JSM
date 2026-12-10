// A second module pair proves the deny rules are not specific to core -> finance.
package inventory

import (
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
	// want: depguard
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/httpapi"
)

var (
	_ sales.Service
	_ = httpapi.Handler
)
