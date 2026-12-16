package sales

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

func (s *service) Items(ctx context.Context, filter core.ItemFilter, page core.Page) (ItemPage, error) {
	listed, err := s.core.Items(ctx, filter, page)
	if err != nil {
		return ItemPage{}, fmt.Errorf("list items: %w", err)
	}
	items, err := s.withSalesSettings(ctx, listed.Items)
	if err != nil {
		return ItemPage{}, err
	}
	return ItemPage{Items: items, Total: listed.Total}, nil
}

func (s *service) CreateItem(ctx context.Context, by uuid.UUID, in NewItem) (Item, error) {
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// The settings are checked first, before a taken code can abort tx, and the Item
		// inserted anyway, so one answer lists every mistake; a rejected setting then rolls
		// the inserted Item back with tx.
		violations, err := s.checkItemSalesSettings(ctx, tx, in.ItemSalesSettingsInput)
		if err != nil {
			return err
		}
		created, err := s.core.CreateItem(ctx, tx, by, core.NewItem{Code: in.Code, Name: in.Name, Type: core.ItemTypeService, Unit: in.Unit})
		violations, err = mergeViolations(err, violations)
		if err != nil {
			return err
		}
		if len(violations) > 0 {
			return &core.ValidationError{Fields: violations}
		}
		id = created
		return s.saveItemSalesSettings(ctx, tx, id, in.ItemSalesSettingsInput)
	})
	if err != nil {
		return Item{}, fmt.Errorf("create item: %w", err)
	}
	return s.item(ctx, id)
}

func (s *service) UpdateItem(ctx context.Context, by uuid.UUID, id uuid.UUID, change ItemChange) (Item, error) {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		violations, err := s.checkItemSalesSettings(ctx, tx, change.ItemSalesSettingsInput)
		if err != nil {
			return err
		}
		err = s.core.UpdateItem(ctx, tx, by, id, core.ItemChange{
			Name: change.Name, Unit: change.Unit, IsActive: change.IsActive, Version: change.Version,
		})
		violations, err = mergeViolations(err, violations)
		if err != nil {
			return err
		}
		if len(violations) > 0 {
			return &core.ValidationError{Fields: violations}
		}
		return s.saveItemSalesSettings(ctx, tx, id, change.ItemSalesSettingsInput)
	})
	if err != nil {
		return Item{}, fmt.Errorf("save item: %w", err)
	}
	return s.item(ctx, id)
}

func (s *service) ItemFormOptions(ctx context.Context) (ItemFormOptions, error) {
	accounts, err := s.finance.ActiveLeafAccounts(ctx, finance.AccountTypeRevenue)
	if err != nil {
		return ItemFormOptions{}, fmt.Errorf("list revenue accounts: %w", err)
	}
	taxCodes, err := s.finance.ActiveTaxCodes(ctx)
	if err != nil {
		return ItemFormOptions{}, fmt.Errorf("list tax codes: %w", err)
	}
	return ItemFormOptions{RevenueAccounts: accounts, TaxCodes: taxCodes}, nil
}

// mergeViolations adds the field errors of a *core.ValidationError from core to the sales
// ones; any other error is returned as is.
func mergeViolations(err error, violations []core.FieldError) ([]core.FieldError, error) {
	if err == nil {
		return violations, nil
	}
	if invalid, ok := errors.AsType[*core.ValidationError](err); ok {
		return append(invalid.Fields, violations...), nil
	}
	return nil, err
}

// checkItemSalesSettings locks the chosen Revenue Account and Tax Code FOR SHARE, so they stay
// as checked until tx commits, and lists what is wrong with them.
func (s *service) checkItemSalesSettings(ctx context.Context, tx pgx.Tx, in ItemSalesSettingsInput) ([]core.FieldError, error) {
	var violations []core.FieldError
	accounts, err := s.finance.LockPostingAccountRefs(ctx, tx, []uuid.UUID{in.RevenueAccountID})
	if err != nil {
		return nil, fmt.Errorf("check revenue account: %w", err)
	}
	account, found := accounts[in.RevenueAccountID]
	if !found || !account.IsActiveLeafOf(finance.AccountTypeRevenue) {
		violations = append(violations, core.FieldError{Field: "revenue_account_id", Message: "harus Akun Detail aktif bertipe Pendapatan"})
	}
	if in.DefaultTaxCodeID != nil {
		taxCodes, err := s.finance.LockTaxCodeRefs(ctx, tx, []uuid.UUID{*in.DefaultTaxCodeID})
		if err != nil {
			return nil, fmt.Errorf("check default tax code: %w", err)
		}
		if taxCode, found := taxCodes[*in.DefaultTaxCodeID]; !found || !taxCode.IsActive {
			violations = append(violations, core.FieldError{Field: "default_tax_code_id", Message: "harus Kode Pajak aktif"})
		}
	}
	return violations, nil
}

func (s *service) saveItemSalesSettings(ctx context.Context, tx pgx.Tx, id uuid.UUID, in ItemSalesSettingsInput) error {
	err := s.q.WithTx(tx).SaveItemSalesSettings(ctx, store.SaveItemSalesSettingsParams{
		ItemID: id, RevenueAccountID: in.RevenueAccountID, DefaultTaxCodeID: in.DefaultTaxCodeID,
	})
	if err != nil {
		return fmt.Errorf("save item sales settings: %w", err)
	}
	return nil
}

func (s *service) item(ctx context.Context, id uuid.UUID) (Item, error) {
	identity, err := s.core.Item(ctx, id)
	if err != nil {
		return Item{}, fmt.Errorf("read item: %w", err)
	}
	items, err := s.withSalesSettings(ctx, []core.Item{identity})
	if err != nil {
		return Item{}, err
	}
	return items[0], nil
}

// withSalesSettings adds to each Item what sales keeps for it, resolving the Accounts and Tax
// Codes through finance in one call each.
func (s *service) withSalesSettings(ctx context.Context, identities []core.Item) ([]Item, error) {
	ids := make([]uuid.UUID, 0, len(identities))
	for _, identity := range identities {
		ids = append(ids, identity.ID)
	}
	rows, err := s.q.ListItemSalesSettings(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("read item sales settings: %w", err)
	}
	settings := make(map[uuid.UUID]store.SlsItemSalesSetting, len(rows))
	var accountIDs, taxCodeIDs []uuid.UUID
	for _, row := range rows {
		settings[row.ItemID] = row
		accountIDs = append(accountIDs, row.RevenueAccountID)
		if row.DefaultTaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *row.DefaultTaxCodeID)
		}
	}
	accounts, err := s.finance.PostingAccountRefs(ctx, accountIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve revenue accounts: %w", err)
	}
	taxCodes, err := s.finance.TaxCodeRefs(ctx, taxCodeIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve default tax codes: %w", err)
	}
	items := make([]Item, 0, len(identities))
	for _, identity := range identities {
		item := Item{Item: identity}
		if row, ok := settings[identity.ID]; ok {
			account := accounts[row.RevenueAccountID].AccountRef
			item.RevenueAccount = &account
			if row.DefaultTaxCodeID != nil {
				taxCode := taxCodes[*row.DefaultTaxCodeID]
				item.DefaultTaxCode = &taxCode
			}
		}
		items = append(items, item)
	}
	return items, nil
}
