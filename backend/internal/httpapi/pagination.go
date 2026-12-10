package httpapi

import (
	"fmt"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// The paged-list convention of the whole API (api/openapi.yaml, parameters Page and
// PageSize): page counts from 1, page_size defaults to 50 and may be at most 200.
const (
	defaultPageSize = 50
	maxPageSize     = 200
)

// pageOf applies the defaults and rejects a page or page_size out of bounds per field,
// so every list answers them the same way.
func pageOf(number *gen.Page, size *gen.PageSize) (core.Page, error) {
	page := core.Page{Number: 1, Size: defaultPageSize}
	var fields []core.FieldError
	if number != nil {
		page.Number = *number
		if page.Number < 1 {
			fields = append(fields, core.FieldError{Field: "page", Message: "minimal 1"})
		}
	}
	if size != nil {
		page.Size = *size
		if page.Size < 1 || page.Size > maxPageSize {
			fields = append(fields, core.FieldError{Field: "page_size", Message: fmt.Sprintf("harus antara 1 dan %d", maxPageSize)})
		}
	}
	if len(fields) > 0 {
		return core.Page{}, &core.ValidationError{Fields: fields}
	}
	return page, nil
}
