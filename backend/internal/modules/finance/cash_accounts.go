package finance

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

const (
	cashAccountCodeKey    = "fin_cash_accounts_code_key"
	cashAccountAccountKey = "fin_cash_accounts_account_key"
	// maxAccountNumber is the longest digit string a bank account number may be; fin_cash_accounts
	// checks the same limit. Indonesian bank account numbers run to 16 digits; 30 leaves room.
	maxAccountNumber = 30
)

// ErrCashAccountNotFound is returned when no Cash Account has the given id.
var ErrCashAccountNotFound = core.NotFound("rekening kas/bank tidak ditemukan")

// CashAccountKind says whether a Cash Account is cash on hand or an account at a bank.
type CashAccountKind string

const (
	CashAccountKindCash CashAccountKind = "CASH"
	CashAccountKindBank CashAccountKind = "BANK"
)

// CashAccountRef identifies a Cash Account where a cash document names it.
type CashAccountRef struct {
	ID   uuid.UUID
	Code string
	Name string
	Kind CashAccountKind
	// Account is the Akun Detail Aset whose balance is the Cash Account's.
	Account AccountRef
	// AllowOverdraft lets cash documents take the balance below zero.
	AllowOverdraft bool
	// IsActive is whether a new cash document may still choose this Cash Account.
	IsActive bool
}

// BankDetails are what a Bank Cash Account says about the physical account; all empty on Cash.
type BankDetails struct {
	BankName      string
	AccountNumber string
	AccountHolder string
}

// CashAccount is a Cash Account (GLOSSARY: Cash Account) as the master shows it.
type CashAccount struct {
	CashAccountRef
	BankDetails
	// Balance is the Account's balance today in the Base Currency, Debit positive.
	Balance   decimal.Decimal
	Version   int32
	UpdatedAt time.Time
	UpdatedBy core.UserRef
}

type CashAccountFilter struct {
	// IsActive, when set, keeps only Cash Accounts with that status.
	IsActive *bool
}

// Total counts every match of the filter, not just this page.
type CashAccountPage struct {
	Items []CashAccount
	Total int64
	// Currency is the Base Currency, the unit of every Balance.
	Currency Currency
}

// NewCashAccount starts a Cash Account without overdraft: that flag changes only through
// UpdateCashAccount, under its own Permission.
type NewCashAccount struct {
	Code      string
	Name      string
	Kind      CashAccountKind
	AccountID uuid.UUID
	BankDetails
}

// CashAccountChange replaces everything on a Cash Account but its code.
type CashAccountChange struct {
	Name           string
	Kind           CashAccountKind
	AccountID      uuid.UUID
	AllowOverdraft bool
	IsActive       bool
	Version        int
	BankDetails
	// CodeSent is whether the caller sent a code, which is refused: document numbers carry it.
	CodeSent bool
}

// wib is the calendar the company's books are read in: "today" is the date in Jakarta.
var wib = time.FixedZone("WIB", 7*60*60)

// today is the current calendar date in the company's time zone, at midnight UTC like every date.
func (s *service) today() time.Time {
	now := s.now().In(wib)
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}

func (s *service) CashAccounts(ctx context.Context, filter CashAccountFilter, page core.Page) (CashAccountPage, error) {
	var rows []store.GetCashAccountRow
	var balances map[uuid.UUID]decimal.Decimal
	var total int64
	currency, err := s.baseCurrency(ctx)
	if err != nil {
		return CashAccountPage{}, err
	}
	err = db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		listed, err := q.ListCashAccounts(ctx, store.ListCashAccountsParams{
			IsActive:   filter.IsActive,
			PageOffset: page.Offset(),
			PageSize:   int32(page.Size), //nolint:gosec // callers bound the page size far below int32.
		})
		if err != nil {
			return fmt.Errorf("list cash accounts: %w", err)
		}
		for _, row := range listed {
			rows = append(rows, store.GetCashAccountRow(row))
		}
		if total, err = q.CountCashAccounts(ctx, filter.IsActive); err != nil {
			return fmt.Errorf("count cash accounts: %w", err)
		}
		balances, err = s.accountBalances(ctx, q, rows)
		return err
	})
	if err != nil {
		return CashAccountPage{}, fmt.Errorf("read cash account page: %w", err)
	}
	items, err := s.toCashAccounts(ctx, rows, balances)
	if err != nil {
		return CashAccountPage{}, err
	}
	return CashAccountPage{Items: items, Total: total, Currency: currency}, nil
}

func (s *service) CreateCashAccount(ctx context.Context, by uuid.UUID, in NewCashAccount) (CashAccount, error) {
	in.Code, in.Name, in.BankDetails = strings.TrimSpace(in.Code), strings.TrimSpace(in.Name), in.trimmed()
	fields := append(codeViolations(in.Code), cashAccountViolations(in.Name, in.Kind, in.BankDetails)...)
	if len(fields) > 0 {
		return CashAccount{}, &core.ValidationError{Fields: fields}
	}
	var id uuid.UUID
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if fields, err := s.cashAccountOwnership(ctx, tx, in.AccountID); err != nil || len(fields) > 0 {
			if err != nil {
				return err
			}
			return &core.ValidationError{Fields: fields}
		}
		var err error
		id, err = q.InsertCashAccount(ctx, store.InsertCashAccountParams{
			Code:          in.Code,
			Name:          in.Name,
			Kind:          string(in.Kind),
			BankName:      optionalText(in.BankName),
			AccountNumber: optionalText(in.AccountNumber),
			AccountHolder: optionalText(in.AccountHolder),
			AccountID:     in.AccountID,
			Now:           s.now(),
			By:            by,
		})
		if violation := cashAccountUniqueViolation(err); violation != nil {
			return violation
		}
		if err != nil {
			return fmt.Errorf("insert cash account: %w", err)
		}
		return nil
	})
	if err != nil {
		return CashAccount{}, fmt.Errorf("create cash account: %w", err)
	}
	return s.readCashAccount(ctx, id)
}

func (s *service) UpdateCashAccount(ctx context.Context, by uuid.UUID, id uuid.UUID, change CashAccountChange) (CashAccount, error) {
	change.Name, change.BankDetails = strings.TrimSpace(change.Name), change.trimmed()
	fields := append(cashAccountViolations(change.Name, change.Kind, change.BankDetails), core.VersionViolations(change.Version)...)
	if change.CodeSent {
		fields = append(fields, core.FieldError{Field: "code", Message: "tidak dapat diubah; nomor dokumen kas memuat kode ini"})
	}
	if len(fields) > 0 {
		return CashAccount{}, &core.ValidationError{Fields: fields}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockCashAccount(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrCashAccountNotFound
		}
		if err != nil {
			return fmt.Errorf("lock cash account: %w", err)
		}
		if !core.IsCurrentVersion(change.Version, current.Version) {
			return ErrVersionConflict
		}
		if change.AccountID != current.AccountID {
			if fields, err := s.cashAccountChangeErrors(ctx, tx, id, change.AccountID); err != nil || len(fields) > 0 {
				if err != nil {
					return err
				}
				return &core.ValidationError{Fields: fields}
			}
		}
		rows, err := q.UpdateCashAccount(ctx, store.UpdateCashAccountParams{
			ID:             id,
			Name:           change.Name,
			Kind:           string(change.Kind),
			BankName:       optionalText(change.BankName),
			AccountNumber:  optionalText(change.AccountNumber),
			AccountHolder:  optionalText(change.AccountHolder),
			AccountID:      change.AccountID,
			AllowOverdraft: change.AllowOverdraft,
			IsActive:       change.IsActive,
			Now:            s.now(),
			By:             by,
			Version:        current.Version,
		})
		if violation := cashAccountUniqueViolation(err); violation != nil {
			return violation
		}
		if err != nil {
			return fmt.Errorf("update cash account: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		return nil
	})
	if err != nil {
		return CashAccount{}, fmt.Errorf("save cash account: %w", err)
	}
	return s.readCashAccount(ctx, id)
}

// CashAccountRefs resolves Cash Account ids, active or not. Ids of no Cash Account are absent.
func (s *service) CashAccountRefs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error) {
	refs := map[uuid.UUID]CashAccountRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	rows, err := s.q.ListCashAccountRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve cash accounts: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toCashAccountRef(row)
	}
	return refs, nil
}

// LockCashAccountRefs is CashAccountRefs inside the caller's tx, keeping each Cash Account as it
// is (FOR SHARE) until tx ends, so a check made on it cannot be undone meanwhile.
func (s *service) LockCashAccountRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error) {
	return s.lockCashAccountRefs(ctx, tx, ids, false)
}

// LockCashAccountRefsForUpdate is LockCashAccountRefs holding the Cash Accounts FOR UPDATE.
func (s *service) LockCashAccountRefsForUpdate(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]CashAccountRef, error) {
	return s.lockCashAccountRefs(ctx, tx, ids, true)
}

// lockCashAccountRefs is LockCashAccountRefs, FOR UPDATE instead of FOR SHARE when forUpdate: no
// other action on the Cash Accounts' balances runs until tx ends. A caller that may need it
// takes it at once, never after a FOR SHARE of its own, which two such callers would deadlock on.
func (s *service) lockCashAccountRefs(ctx context.Context, tx pgx.Tx, ids []uuid.UUID, forUpdate bool) (map[uuid.UUID]CashAccountRef, error) {
	refs := map[uuid.UUID]CashAccountRef{}
	if len(ids) == 0 {
		return refs, nil
	}
	q := s.q.WithTx(tx)
	lock := q.LockCashAccountRefs
	if forUpdate {
		lock = func(ctx context.Context, ids []uuid.UUID) ([]store.LockCashAccountRefsRow, error) {
			rows, err := q.LockCashAccountRefsForUpdate(ctx, ids)
			converted := make([]store.LockCashAccountRefsRow, len(rows))
			for i, row := range rows {
				converted[i] = store.LockCashAccountRefsRow(row)
			}
			return converted, err
		}
	}
	rows, err := lock(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock cash accounts: %w", err)
	}
	for _, row := range rows {
		refs[row.ID] = toCashAccountRef(store.ListCashAccountRefsRow(row))
	}
	return refs, nil
}

func (s *service) ActiveCashAccounts(ctx context.Context) ([]CashAccountRef, error) {
	return s.cashAccountRefsByCode(ctx, true)
}

func (s *service) AllCashAccounts(ctx context.Context) ([]CashAccountRef, error) {
	return s.cashAccountRefsByCode(ctx, false)
}

func (s *service) cashAccountRefsByCode(ctx context.Context, activeOnly bool) ([]CashAccountRef, error) {
	rows, err := s.q.ListCashAccountRefsByCode(ctx, activeOnly)
	if err != nil {
		return nil, fmt.Errorf("list cash accounts: %w", err)
	}
	refs := make([]CashAccountRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, toCashAccountRef(store.ListCashAccountRefsRow(row)))
	}
	return refs, nil
}

func (s *service) CashAccountCandidates(ctx context.Context) ([]AccountRef, error) {
	rows, err := s.q.ListCashAccountCandidates(ctx)
	if err != nil {
		return nil, fmt.Errorf("list cash account candidates: %w", err)
	}
	refs := make([]AccountRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, AccountRef(row))
	}
	return refs, nil
}

func (d BankDetails) trimmed() BankDetails {
	return BankDetails{
		BankName:      strings.TrimSpace(d.BankName),
		AccountNumber: strings.TrimSpace(d.AccountNumber),
		AccountHolder: strings.TrimSpace(d.AccountHolder),
	}
}

func codeViolations(code string) []core.FieldError {
	if code == "" {
		return []core.FieldError{{Field: "code", Message: "wajib diisi"}}
	}
	return core.AppendTooLong(nil, "code", code, core.MaxShortText)
}

// cashAccountViolations is what a Cash Account's own fields must satisfy. A Bank has all three
// bank details, a Cash none: details sent for Cash are a mistake to report, not to drop quietly.
func cashAccountViolations(name string, kind CashAccountKind, bank BankDetails) []core.FieldError {
	var fields []core.FieldError
	if name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	fields = core.AppendTooLong(fields, "name", name, core.MaxShortText)
	switch kind {
	case CashAccountKindBank:
		fields = append(fields, bankDetailViolations(bank)...)
	case CashAccountKindCash:
		for _, f := range []struct{ field, value string }{
			{"bank_name", bank.BankName}, {"account_number", bank.AccountNumber}, {"account_holder", bank.AccountHolder},
		} {
			if f.value != "" {
				fields = append(fields, core.FieldError{Field: f.field, Message: "hanya untuk rekening berjenis Bank"})
			}
		}
	default:
		fields = append(fields, core.FieldError{Field: "kind", Message: "harus Kas atau Bank"})
	}
	return fields
}

func bankDetailViolations(bank BankDetails) []core.FieldError {
	var fields []core.FieldError
	if bank.BankName == "" {
		fields = append(fields, core.FieldError{Field: "bank_name", Message: "wajib diisi untuk rekening Bank"})
	}
	fields = core.AppendTooLong(fields, "bank_name", bank.BankName, core.MaxShortText)
	switch {
	case bank.AccountNumber == "":
		fields = append(fields, core.FieldError{Field: "account_number", Message: "wajib diisi untuk rekening Bank"})
	case !isDigits(bank.AccountNumber):
		fields = append(fields, core.FieldError{Field: "account_number", Message: "hanya boleh berisi angka"})
	}
	fields = core.AppendTooLong(fields, "account_number", bank.AccountNumber, maxAccountNumber)
	if bank.AccountHolder == "" {
		fields = append(fields, core.FieldError{Field: "account_holder", Message: "wajib diisi untuk rekening Bank"})
	}
	return core.AppendTooLong(fields, "account_holder", bank.AccountHolder, core.MaxShortText)
}

func isDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

// cashAccountOwnership checks a Cash Account may take accountID as its Account: an active Akun
// Detail Aset that no Account Mapping uses. That no other Cash Account owns it is the unique
// index's to say (see cashAccountUniqueViolation). The Account is held FOR SHARE, so it cannot be
// mapped or deactivated until tx ends.
func (s *service) cashAccountOwnership(ctx context.Context, tx pgx.Tx, accountID uuid.UUID) ([]core.FieldError, error) {
	refs, err := s.LockPostingAccountRefs(ctx, tx, []uuid.UUID{accountID})
	if err != nil {
		return nil, err
	}
	account, ok := refs[accountID]
	if !ok || !account.IsActiveLeafOf(AccountTypeAsset) {
		return accountFieldError("harus Akun Detail aktif bertipe Aset"), nil
	}
	codes, err := s.q.WithTx(tx).MappingCodesOfAccount(ctx, accountID)
	if err != nil {
		return nil, fmt.Errorf("mapping codes of account: %w", err)
	}
	if len(codes) > 0 {
		labels := make([]string, 0, len(codes))
		for _, code := range codes {
			labels = append(labels, labelOf(AccountMappingCode(code)))
		}
		return accountFieldError("sedang dipetakan di Pemetaan Akun (" + joinIndonesian(labels) + "); pilih Akun lain"), nil
	}
	return nil, nil
}

// cashAccountChangeErrors checks moving Cash Account id to accountID: the new Account must fit,
// and the Cash Account must not be in use, for its history would split over two Accounts.
func (s *service) cashAccountChangeErrors(ctx context.Context, tx pgx.Tx, id, accountID uuid.UUID) ([]core.FieldError, error) {
	inUse, err := cashAccountInUse(ctx, s.q.WithTx(tx), id)
	if err != nil {
		return nil, err
	}
	if inUse {
		return accountFieldError("tidak dapat diganti karena rekening sudah dipakai dokumen kas"), nil
	}
	return s.cashAccountOwnership(ctx, tx, accountID)
}

// cashAccountInUse says whether any cash document names the Cash Account.
func cashAccountInUse(ctx context.Context, q *store.Queries, id uuid.UUID) (bool, error) {
	used, err := q.CashAccountHasCashMovements(ctx, id)
	if err != nil {
		return false, fmt.Errorf("find the cash documents of a cash account: %w", err)
	}
	return used, nil
}

func accountFieldError(message string) []core.FieldError {
	return []core.FieldError{{Field: "account_id", Message: message}}
}

// cashAccountUniqueViolation turns a unique index a concurrent save lost into the field error a
// sequential one gets; nil when err is not one of them.
func cashAccountUniqueViolation(err error) error {
	switch {
	case db.IsUniqueViolation(err, cashAccountCodeKey):
		return &core.ValidationError{Fields: []core.FieldError{{Field: "code", Message: "sudah dipakai Rekening Kas/Bank lain"}}}
	case db.IsUniqueViolation(err, cashAccountAccountKey):
		return &core.ValidationError{Fields: accountFieldError("sudah dimiliki Rekening Kas/Bank lain")}
	}
	return nil
}

// readCashAccount reads a saved Cash Account after its transaction ended: resolving its editor
// goes through core's own pool, which a still-open transaction could starve.
func (s *service) readCashAccount(ctx context.Context, id uuid.UUID) (CashAccount, error) {
	q := s.q
	row, err := q.GetCashAccount(ctx, id)
	if err != nil {
		return CashAccount{}, fmt.Errorf("read cash account: %w", err)
	}
	rows := []store.GetCashAccountRow{row}
	balances, err := s.accountBalances(ctx, q, rows)
	if err != nil {
		return CashAccount{}, err
	}
	items, err := s.toCashAccounts(ctx, rows, balances)
	if err != nil {
		return CashAccount{}, err
	}
	return items[0], nil
}

// accountBalances is the balance today of the Account of each row, zero for one with no lines.
func (s *service) accountBalances(ctx context.Context, q *store.Queries, rows []store.GetCashAccountRow) (map[uuid.UUID]decimal.Decimal, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.AccountID)
	}
	found, err := q.AccountBalancesAsOf(ctx, store.AccountBalancesAsOfParams{Ids: ids, AsOf: s.today()})
	if err != nil {
		return nil, fmt.Errorf("read account balances: %w", err)
	}
	balances := make(map[uuid.UUID]decimal.Decimal, len(found))
	for _, row := range found {
		balances[row.AccountID] = row.Balance
	}
	return balances, nil
}

func toCashAccountRef(row store.ListCashAccountRefsRow) CashAccountRef {
	return CashAccountRef{
		ID:             row.ID,
		Code:           row.Code,
		Name:           row.Name,
		Kind:           CashAccountKind(row.Kind),
		Account:        AccountRef{ID: row.AccountID, Code: row.AccountCode, Name: row.AccountName},
		AllowOverdraft: row.AllowOverdraft,
		IsActive:       row.IsActive,
	}
}

// toCashAccounts resolves who last changed each Cash Account through core, in one call.
func (s *service) toCashAccounts(ctx context.Context, rows []store.GetCashAccountRow, balances map[uuid.UUID]decimal.Decimal) ([]CashAccount, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
	}
	editors, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve cash account editors: %w", err)
	}
	accounts := make([]CashAccount, 0, len(rows))
	for _, row := range rows {
		by, ok := editors[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("cash account %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		accounts = append(accounts, CashAccount{
			CashAccountRef: toCashAccountRef(store.ListCashAccountRefsRow{
				ID: row.ID, Code: row.Code, Name: row.Name, Kind: row.Kind, AccountID: row.AccountID,
				AccountCode: row.AccountCode, AccountName: row.AccountName,
				AllowOverdraft: row.AllowOverdraft, IsActive: row.IsActive,
			}),
			BankDetails: BankDetails{
				BankName:      textOf(row.BankName),
				AccountNumber: textOf(row.AccountNumber),
				AccountHolder: textOf(row.AccountHolder),
			},
			Balance:   balances[row.AccountID],
			Version:   row.Version,
			UpdatedAt: row.UpdatedAt,
			UpdatedBy: by,
		})
	}
	return accounts, nil
}
