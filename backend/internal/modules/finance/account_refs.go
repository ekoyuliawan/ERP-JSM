package finance

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// PostingAccountRef identifies an Account another module names, with what decides whether
// it may post there now.
type PostingAccountRef struct {
	AccountRef
	Type AccountType
	// IsPostable is false for an Akun Header.
	IsPostable           bool
	IsActive             bool
	IsCostCenterRequired bool
	ReportLine           *ReportLineCode
}

// IsActiveLeafOf reports whether the Account is an active Akun Detail of accountType, the
// least any record that posts to it demands.
func (r PostingAccountRef) IsActiveLeafOf(accountType AccountType) bool {
	return r.IsActiveLeafOfAny(accountType)
}

// IsActiveLeafOfAny is IsActiveLeafOf for a code that accepts Accounts of any of accountTypes.
func (r PostingAccountRef) IsActiveLeafOfAny(accountTypes ...AccountType) bool {
	return r.IsPostable && r.IsActive && slices.Contains(accountTypes, r.Type)
}

func (s *service) PostingAccountRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]PostingAccountRef, error) {
	refs := map[uuid.UUID]PostingAccountRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.ListPostingAccountRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve accounts: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toPostingAccountRef(row)
	}
	return refs, nil
}

func (s *service) LockPostingAccountRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]PostingAccountRef, error) {
	refs := map[uuid.UUID]PostingAccountRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.WithTx(tx).LockPostingAccountRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock accounts: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toPostingAccountRef(store.ListPostingAccountRefsRow(row))
	}
	return refs, nil
}

func (s *service) ActiveLeafAccounts(ctx context.Context, accountType AccountType) ([]AccountRef, error) {
	rows, err := s.q.ListActiveLeafAccountRefs(ctx, string(accountType))
	if err != nil {
		return nil, fmt.Errorf("list active %s accounts: %w", accountType, err)
	}
	refs := make([]AccountRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, AccountRef(row))
	}
	return refs, nil
}

func toPostingAccountRef(row store.ListPostingAccountRefsRow) PostingAccountRef {
	return PostingAccountRef{
		AccountRef:           AccountRef{ID: row.ID, Code: row.Code, Name: row.Name},
		Type:                 AccountType(row.AccountType),
		IsPostable:           row.IsPostable,
		IsActive:             row.IsActive,
		IsCostCenterRequired: row.IsCostCenterRequired,
		ReportLine:           (*ReportLineCode)(row.ReportLine),
	}
}
