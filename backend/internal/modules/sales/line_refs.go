package sales

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// lineRefIDs collects what the lines of a document name, so each kind is resolved in one call.
type lineRefIDs struct {
	items, taxCodes, accounts, costCenters []uuid.UUID
}

func (ids *lineRefIDs) add(itemID, revenueAccountID uuid.UUID, taxCodeID, costCenterID *uuid.UUID) {
	ids.items = append(ids.items, itemID)
	ids.accounts = append(ids.accounts, revenueAccountID)
	if taxCodeID != nil {
		ids.taxCodes = append(ids.taxCodes, *taxCodeID)
	}
	if costCenterID != nil {
		ids.costCenters = append(ids.costCenters, *costCenterID)
	}
}

// resolvedLineRefs is what the lines of a document read name, as they exist now.
type resolvedLineRefs struct {
	items       map[uuid.UUID]core.ItemRef
	taxCodes    map[uuid.UUID]finance.TaxCodeRef
	accounts    map[uuid.UUID]finance.PostingAccountRef
	costCenters map[uuid.UUID]core.CostCenterRef
}

func (s *service) resolveLineRefs(ctx context.Context, ids lineRefIDs) (resolvedLineRefs, error) {
	var refs resolvedLineRefs
	var err error
	if refs.items, err = s.core.ItemRefs(ctx, ids.items); err != nil {
		return refs, fmt.Errorf("resolve items: %w", err)
	}
	if refs.taxCodes, err = s.finance.TaxCodeRefs(ctx, ids.taxCodes); err != nil {
		return refs, fmt.Errorf("resolve tax codes: %w", err)
	}
	if refs.accounts, err = s.finance.PostingAccountRefs(ctx, ids.accounts); err != nil {
		return refs, fmt.Errorf("resolve revenue accounts: %w", err)
	}
	if refs.costCenters, err = s.core.CostCenterRefs(ctx, ids.costCenters); err != nil {
		return refs, fmt.Errorf("resolve cost centers: %w", err)
	}
	return refs, nil
}

// taxCode is the Tax Code a line names, none when it names none.
func (r resolvedLineRefs) taxCode(id *uuid.UUID) *finance.TaxCodeRef {
	if id == nil {
		return nil
	}
	taxCode := r.taxCodes[*id]
	return &taxCode
}

// costCenter is the Cost Center a line names, none when it names none.
func (r resolvedLineRefs) costCenter(id *uuid.UUID) *core.CostCenterRef {
	if id == nil {
		return nil
	}
	costCenter := r.costCenters[*id]
	return &costCenter
}
