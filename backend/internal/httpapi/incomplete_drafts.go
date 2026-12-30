package httpapi

import (
	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// What a line of a Draf saved before it was complete may leave out, to and from the wire (ADR 0019).

// idOrZero is the id a request names, or uuid.Nil while nothing is chosen.
func idOrZero(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

// optionalAccountRef is the Account of a line, or nil while none is chosen.
func optionalAccountRef(a finance.AccountRef) *gen.AccountRef {
	if a.ID == uuid.Nil {
		return nil
	}
	ref := toAccountRef(a)
	return &ref
}

// optionalAccountType is the type of the Account of a line, or nil while none is chosen.
func optionalAccountType(t finance.AccountType) *gen.AccountType {
	if t == "" {
		return nil
	}
	out := gen.AccountType(t)
	return &out
}
