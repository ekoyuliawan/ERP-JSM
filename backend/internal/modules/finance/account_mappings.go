package finance

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// AccountMappingCode is an event code the application posts to a client-chosen Account.
type AccountMappingCode string

const AccountMappingRetainedEarnings AccountMappingCode = "RETAINED_EARNINGS"

// mappableAccount is what an event code demands of the Account mapped to it: an active
// Akun Detail of one type on one Report Line.
type mappableAccount struct {
	accountType AccountType
	reportLine  ReportLineCode
	// requirement says the same in the UI's words, for the field error of a refused target.
	requirement string
}

// accountMappingCodes is the catalog in display order, each with what it demands.
var accountMappingCodes = []struct {
	code   AccountMappingCode
	demand mappableAccount
}{
	{AccountMappingRetainedEarnings, mappableAccount{
		AccountTypeEquity, "RETAINED_EARNINGS",
		`harus Akun Detail aktif bertipe Ekuitas dengan Pos Laporan "Saldo laba"`,
	}},
}

func demandOf(code AccountMappingCode) (mappableAccount, bool) {
	for _, c := range accountMappingCodes {
		if c.code == code {
			return c.demand, true
		}
	}
	return mappableAccount{}, false
}

func (d mappableAccount) accepts(accountType AccountType, isPostable, isActive bool, reportLine *ReportLineCode) bool {
	return isPostable && isActive && accountType == d.accountType && reportLine != nil && *reportLine == d.reportLine
}

// AccountMapping is one event code with the Account it is mapped to, if any.
type AccountMapping struct {
	Code AccountMappingCode
	// Account is nil until the code is first mapped.
	Account *AccountRef
	// Candidates are the Accounts the code may be mapped to now.
	Candidates []AccountRef
	// Version is 0 until the code is first mapped.
	Version int
}

var (
	ErrAccountMappingNotFound = errors.New("kode Pemetaan Akun tidak dikenal")
	// ErrAccountMapped refuses a change that would leave a mapped Account unfit for its
	// event code, e.g. deactivating the Retained Earnings Account.
	ErrAccountMapped = errors.New("akun ini sedang dipakai di Pemetaan Akun; pindahkan pemetaannya ke Akun lain lebih dulu")
)

func (s *service) AccountMappings(ctx context.Context) ([]AccountMapping, error) {
	return readAccountMappings(ctx, s.q)
}

func readAccountMappings(ctx context.Context, q *store.Queries) ([]AccountMapping, error) {
	rows, err := q.ListAccountMappings(ctx)
	if err != nil {
		return nil, fmt.Errorf("list account mappings: %w", err)
	}
	out := make([]AccountMapping, 0, len(accountMappingCodes))
	for _, c := range accountMappingCodes {
		line := string(c.demand.reportLine)
		candidates, err := q.ListMappableAccounts(ctx, store.ListMappableAccountsParams{
			AccountType: string(c.demand.accountType), ReportLine: &line,
		})
		if err != nil {
			return nil, fmt.Errorf("list accounts mappable to %s: %w", c.code, err)
		}
		m := AccountMapping{Code: c.code, Candidates: make([]AccountRef, 0, len(candidates))}
		for _, a := range candidates {
			m.Candidates = append(m.Candidates, AccountRef(a))
		}
		for _, row := range rows {
			if AccountMappingCode(row.Code) == c.code {
				m.Account = &AccountRef{ID: row.AccountID, Code: row.AccountCode, Name: row.AccountName}
				m.Version = int(row.Version)
			}
		}
		out = append(out, m)
	}
	return out, nil
}

func (s *service) MapAccount(ctx context.Context, by uuid.UUID, code AccountMappingCode, accountID uuid.UUID, version int) (AccountMapping, error) {
	demand, ok := demandOf(code)
	if !ok {
		return AccountMapping{}, ErrAccountMappingNotFound
	}
	// No stored version lies outside 0..int32, so such a version can only be stale.
	if version < 0 || version > math.MaxInt32 {
		return AccountMapping{}, ErrVersionConflict
	}
	var saved AccountMapping
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		// Locking the target serialises this against a concurrent change that would make it
		// unfit, such as deactivating it (see guardMappedAccount).
		target, err := q.LockAccount(ctx, accountID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("lock account: %w", err)
		}
		if errors.Is(err, pgx.ErrNoRows) || !demand.accepts(AccountType(target.AccountType), target.IsPostable,
			target.IsActive, (*ReportLineCode)(target.ReportLine)) {
			return &core.ValidationError{Fields: []core.FieldError{{
				Field:   "account_id",
				Message: demand.requirement,
			}}}
		}
		var rows int64
		if version == 0 {
			rows, err = q.InsertAccountMapping(ctx, store.InsertAccountMappingParams{
				Code: string(code), AccountID: accountID, Now: s.now(), By: by,
			})
		} else {
			rows, err = q.UpdateAccountMapping(ctx, store.UpdateAccountMappingParams{
				Code: string(code), AccountID: accountID, Now: s.now(), By: by, Version: int32(version),
			})
		}
		if err != nil {
			return fmt.Errorf("save account mapping: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		all, err := readAccountMappings(ctx, q)
		if err != nil {
			return err
		}
		idx := slices.IndexFunc(all, func(m AccountMapping) bool { return m.Code == code })
		saved = all[idx]
		return nil
	})
	if err != nil {
		return AccountMapping{}, fmt.Errorf("map account: %w", err)
	}
	return saved, nil
}

// guardMappedAccount refuses change when the locked Account id is mapped to an event code
// and change would no longer fit what that code demands.
func guardMappedAccount(ctx context.Context, q *store.Queries, id uuid.UUID, change AccountChange) error {
	codes, err := q.MappingCodesOfAccount(ctx, id)
	if err != nil {
		return fmt.Errorf("mapping codes of account: %w", err)
	}
	for _, code := range codes {
		demand, ok := demandOf(AccountMappingCode(code))
		if ok && !demand.accepts(change.Type, change.IsPostable, change.IsActive, change.ReportLine) {
			return ErrAccountMapped
		}
	}
	return nil
}
