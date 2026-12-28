package finance

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// AccountHolding says what an Account is already set aside for, so that another module can refuse
// to post a document line to it (spec #436: an AP Bill line names no control account, no Account
// of a Cash Account, nor the Account of a tax it works out).
type AccountHolding struct {
	// CashAccountCode is the Cash Account that owns the Account, empty when none does.
	CashAccountCode string
	// Mappings are the Account Mappings that point at the Account, in code order.
	Mappings []HeldMapping
}

// HeldMapping is one Account Mapping of an Account.
type HeldMapping struct {
	Code AccountMappingCode
	// Label is the mapped Account as the User reads it, e.g. "PPN Masukan".
	Label string
	// ControlAccount marks a mapping only its own documents may post to (ADR 0013).
	ControlAccount bool
}

// MappedTo says the Account Mapping code points at the Account.
func (h AccountHolding) MappedTo(code AccountMappingCode) bool {
	return slices.ContainsFunc(h.Mappings, func(m HeldMapping) bool { return m.Code == code })
}

type accountMappingRow struct {
	code    string
	account uuid.UUID
}

func (s *service) AccountHoldings(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]AccountHolding, error) {
	if len(ids) == 0 {
		return map[uuid.UUID]AccountHolding{}, nil
	}
	rows, err := s.q.MappingsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("read the mappings of the accounts: %w", err)
	}
	mapped := make([]accountMappingRow, 0, len(rows))
	for _, row := range rows {
		mapped = append(mapped, accountMappingRow{code: row.Code, account: row.AccountID})
	}
	owners, err := s.q.CashAccountsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("find the cash accounts of the accounts: %w", err)
	}
	holdings := holdingsOf(mapped)
	for _, o := range owners {
		h := holdings[o.AccountID]
		h.CashAccountCode = o.Code
		holdings[o.AccountID] = h
	}
	return holdings, nil
}

func (s *service) LockAccountHoldings(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]AccountHolding, error) {
	if len(ids) == 0 {
		return map[uuid.UUID]AccountHolding{}, nil
	}
	q := s.q.WithTx(tx)
	rows, err := q.LockMappingsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock the mappings of the accounts: %w", err)
	}
	mapped := make([]accountMappingRow, 0, len(rows))
	for _, row := range rows {
		mapped = append(mapped, accountMappingRow{code: row.Code, account: row.AccountID})
	}
	owners, err := s.cashAccountOwners(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	holdings := holdingsOf(mapped)
	for id, code := range owners {
		h := holdings[id]
		h.CashAccountCode = code
		holdings[id] = h
	}
	return holdings, nil
}

func holdingsOf(rows []accountMappingRow) map[uuid.UUID]AccountHolding {
	holdings := map[uuid.UUID]AccountHolding{}
	for _, row := range rows {
		code := AccountMappingCode(row.code)
		h := holdings[row.account]
		demand, _ := demandOf(code)
		h.Mappings = append(h.Mappings, HeldMapping{Code: code, Label: labelOf(code), ControlAccount: demand.isControlAccount()})
		holdings[row.account] = h
	}
	return holdings
}
