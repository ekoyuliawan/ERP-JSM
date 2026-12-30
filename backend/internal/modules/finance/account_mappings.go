package finance

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// MapAccount tries again this often, this far apart, while the mapping is held.
const (
	mappingRetries    = 20
	mappingRetryPause = 50 * time.Millisecond
)

// AccountMappingCode is an event code the application posts to a client-chosen Account.
type AccountMappingCode string

const (
	AccountMappingRetainedEarnings AccountMappingCode = "RETAINED_EARNINGS"
	// AccountMappingARTrade is Piutang Usaha, a control account (ADR 0013): no Manual Journal
	// line may touch it, and its mapping locks once the Account has a Journal Entry line.
	AccountMappingARTrade AccountMappingCode = "AR_TRADE"
	// AccountMappingPPNOut is PPN Keluaran. Unlike AR_TRADE it stays open to Manual Journals,
	// which book the monthly PPN settlement.
	AccountMappingPPNOut AccountMappingCode = "PPN_OUT"
	// AccountMappingOpeningBalanceEquity is Ekuitas Saldo Awal, the Account an Opening
	// Receivable credits against the receivables it brings in at Go-Live.
	AccountMappingOpeningBalanceEquity AccountMappingCode = "OPENING_BALANCE_EQUITY"
	// AccountMappingPPh23Prepaid is PPh 23 Dibayar Dimuka, the Account a Customer Payment
	// debits with the PPh 23 the Customer withheld, and a Credit Note credits with what it corrects of it.
	AccountMappingPPh23Prepaid AccountMappingCode = "PPH23_PREPAID"
	// AccountMappingSalesDiscount is Diskon Penjualan, the Account a Customer Payment debits with the
	// early payment discount it grants.
	AccountMappingSalesDiscount AccountMappingCode = "SALES_DISCOUNT"
	// AccountMappingAPTrade is Utang Usaha, a control account like AR_TRADE (ADR 0021): only the
	// documents of payables may post to it.
	AccountMappingAPTrade AccountMappingCode = "AP_TRADE"
	// AccountMappingPPNIn is PPN Masukan. It and PPH23_PAYABLE stay open to Manual Journals and
	// Kas Keluar, which book the tax settlements (ADR 0021).
	AccountMappingPPNIn AccountMappingCode = "PPN_IN"
	// AccountMappingPPh23Payable is Utang PPh 23, the PPh 23 withheld from Vendors and not yet paid.
	AccountMappingPPh23Payable AccountMappingCode = "PPH23_PAYABLE"
	// AccountMappingPurchaseDiscount is Potongan Pembelian, the Account a Vendor Payment credits with the
	// Potongan it takes off what it pays.
	AccountMappingPurchaseDiscount AccountMappingCode = "PURCHASE_DISCOUNT"
	// AccountMappingPurchaseDeposit is Uang Muka Pembelian, the Account a Uang Muka Vendor debits with
	// what it pays ahead.
	AccountMappingPurchaseDeposit AccountMappingCode = "PURCHASE_DEPOSIT"
	// AccountMappingSalesDeposit is Uang Muka Penjualan, the Account a Uang Muka Pelanggan credits with
	// what is billed ahead.
	AccountMappingSalesDeposit AccountMappingCode = "SALES_DEPOSIT"
)

// mappableAccount is what an event code demands of the Account mapped to it: an active
// Akun Detail of one type, possibly on one Report Line or free of a Cost Center.
type mappableAccount struct {
	// accountTypes are the types an Account may have, mostly one.
	accountTypes []AccountType
	// reportLine, when set, is the only Report Line the Account may sit on.
	reportLine *ReportLineCode
	// costCenterFree refuses an Account that requires a Cost Center: the application posts to
	// it with none.
	costCenterFree bool
	// balanceSource, set for a control account only, names in the UI's words what alone writes
	// its balance. Its mapping locks once the mapped Account has a Journal Entry line (ADR
	// 0013) and shares that Account with no other code.
	balanceSource string
	// requirement says the same in the UI's words, for the field error of a refused target.
	requirement string
}

func (d mappableAccount) isControlAccount() bool { return d.balanceSource != "" }

var retainedEarningsReportLine ReportLineCode = "RETAINED_EARNINGS"

// accountMappingCodes is the catalog in display order, each with the mapped Account as the User
// reads it and what it demands.
var accountMappingCodes = []struct {
	code   AccountMappingCode
	label  string
	demand mappableAccount
}{
	{AccountMappingRetainedEarnings, "Laba Ditahan", mappableAccount{
		accountTypes: []AccountType{AccountTypeEquity}, reportLine: &retainedEarningsReportLine,
		requirement: `harus Akun Detail aktif bertipe Ekuitas dengan Pos Laporan "Saldo laba"`,
	}},
	{AccountMappingARTrade, "Piutang Usaha", mappableAccount{
		accountTypes: []AccountType{AccountTypeAsset}, costCenterFree: true, balanceSource: "faktur",
		requirement: "harus Akun Detail aktif bertipe Aset yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingPPNOut, "PPN Keluaran", mappableAccount{
		accountTypes: []AccountType{AccountTypeLiability}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Liabilitas yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingOpeningBalanceEquity, "Ekuitas Saldo Awal", mappableAccount{
		accountTypes: []AccountType{AccountTypeEquity}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Ekuitas yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingPPh23Prepaid, "PPh 23 Dibayar Dimuka", mappableAccount{
		accountTypes: []AccountType{AccountTypeAsset}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Aset yang tidak mewajibkan Pusat Biaya",
	}},
	// A cash discount reads as less revenue or as an expense, by the Report Line of the Account the client picks.
	{AccountMappingSalesDiscount, "Diskon Penjualan", mappableAccount{
		accountTypes: []AccountType{AccountTypeRevenue, AccountTypeExpense}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Pendapatan atau Beban yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingAPTrade, "Utang Usaha", mappableAccount{
		accountTypes: []AccountType{AccountTypeLiability}, costCenterFree: true, balanceSource: "tagihan",
		requirement: "harus Akun Detail aktif bertipe Liabilitas yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingPPNIn, "PPN Masukan", mappableAccount{
		accountTypes: []AccountType{AccountTypeAsset}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Aset yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingPPh23Payable, "Utang PPh 23", mappableAccount{
		accountTypes: []AccountType{AccountTypeLiability}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Liabilitas yang tidak mewajibkan Pusat Biaya",
	}},
	// Like Diskon Penjualan, the client picks whether it reads as other income or as less expense.
	{AccountMappingPurchaseDiscount, "Potongan Pembelian", mappableAccount{
		accountTypes: []AccountType{AccountTypeRevenue, AccountTypeExpense}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Pendapatan atau Beban yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingPurchaseDeposit, "Uang Muka Pembelian", mappableAccount{
		accountTypes: []AccountType{AccountTypeAsset}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Aset yang tidak mewajibkan Pusat Biaya",
	}},
	{AccountMappingSalesDeposit, "Uang Muka Penjualan", mappableAccount{
		accountTypes: []AccountType{AccountTypeLiability}, costCenterFree: true,
		requirement: "harus Akun Detail aktif bertipe Liabilitas yang tidak mewajibkan Pusat Biaya",
	}},
}

// labelOf is the Account code is mapped to as the User reads it, e.g. "Piutang Usaha".
func labelOf(code AccountMappingCode) string {
	for _, c := range accountMappingCodes {
		if c.code == code {
			return c.label
		}
	}
	return string(code)
}

// controlAccountCodes are the codes of every control account in the catalog.
var controlAccountCodes = func() []string {
	var codes []string
	for _, c := range accountMappingCodes {
		if c.demand.isControlAccount() {
			codes = append(codes, string(c.code))
		}
	}
	return codes
}()

func accountTypeNames(types []AccountType) []string {
	names := make([]string, len(types))
	for i, t := range types {
		names[i] = string(t)
	}
	return names
}

func demandOf(code AccountMappingCode) (mappableAccount, bool) {
	for _, c := range accountMappingCodes {
		if c.code == code {
			return c.demand, true
		}
	}
	return mappableAccount{}, false
}

func (d mappableAccount) accepts(a PostingAccountRef) bool {
	if !a.IsActiveLeafOfAny(d.accountTypes...) {
		return false
	}
	if d.reportLine != nil && (a.ReportLine == nil || *a.ReportLine != *d.reportLine) {
		return false
	}
	return !d.costCenterFree || !a.IsCostCenterRequired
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
	// Locked says the mapping can no longer change: a control account (AR_TRADE, AP_TRADE)
	// whose Account already has Journal Entry lines.
	Locked bool
}

var (
	ErrAccountMappingNotFound = core.NotFound("kode Pemetaan Akun tidak dikenal")
	// ErrAccountMapped refuses a change that would leave a mapped Account unfit for its
	// event code, e.g. deactivating the Retained Earnings Account.
	ErrAccountMapped = errors.New("akun ini sedang dipakai di Pemetaan Akun; pindahkan pemetaannya ke Akun lain lebih dulu")
)

// AccountMappingLockedError refuses moving a control account's mapping once its Account has
// Journal Entry lines: the receivables or payables would split over two Accounts (ADR 0013).
type AccountMappingLockedError struct{ Code AccountMappingCode }

func (e *AccountMappingLockedError) Error() string {
	return "pemetaan " + labelOf(e.Code) + " terkunci karena Akunnya sudah memiliki transaksi"
}

func (s *service) AccountMappings(ctx context.Context) ([]AccountMapping, error) {
	return readAccountMappings(ctx, s.q)
}

func readAccountMappings(ctx context.Context, q *store.Queries) ([]AccountMapping, error) {
	rows, err := q.ListAccountMappings(ctx)
	if err != nil {
		return nil, fmt.Errorf("list account mappings: %w", err)
	}
	var controlled []uuid.UUID
	for _, row := range rows {
		if demand, ok := demandOf(AccountMappingCode(row.Code)); ok && demand.isControlAccount() {
			controlled = append(controlled, row.AccountID)
		}
	}
	withLines, err := q.AccountsWithJournalEntryLines(ctx, controlled)
	if err != nil {
		return nil, fmt.Errorf("find control accounts with journal lines: %w", err)
	}
	out := make([]AccountMapping, 0, len(accountMappingCodes))
	for _, c := range accountMappingCodes {
		candidates, err := q.ListMappableAccounts(ctx, store.ListMappableAccountsParams{
			AccountTypes:   accountTypeNames(c.demand.accountTypes),
			ReportLine:     (*string)(c.demand.reportLine),
			CostCenterFree: c.demand.costCenterFree,
		})
		if err != nil {
			return nil, fmt.Errorf("list accounts mappable to %s: %w", c.code, err)
		}
		m := AccountMapping{Code: c.code, Candidates: make([]AccountRef, 0, len(candidates))}
		for _, a := range candidates {
			// What guardControlSharing would refuse is not offered. The mapping's own Account
			// stays, also one shared before that guard.
			own, barred := false, false
			for _, row := range rows {
				if row.AccountID != a.ID {
					continue
				}
				other := AccountMappingCode(row.Code)
				own = own || other == c.code
				barred = barred || barsSharing(c.code, other)
			}
			if own || !barred {
				m.Candidates = append(m.Candidates, AccountRef(a))
			}
		}
		for _, row := range rows {
			if AccountMappingCode(row.Code) == c.code {
				m.Account = &AccountRef{ID: row.AccountID, Code: row.AccountCode, Name: row.AccountName}
				m.Version = int(row.Version)
				m.Locked = c.demand.isControlAccount() && slices.Contains(withLines, row.AccountID)
			}
		}
		out = append(out, m)
	}
	return out, nil
}

// MapAccount does not wait for the mapping while it holds the target Account. A Posting locks the Account Mappings
// its lines name, then the Accounts, then the control account mappings, so no order of locking the
// target Account and the mapping is safe against every journal. The Account is locked first and may
// be waited for; a held mapping rolls the change back to start over, and the Posting wins.
func (s *service) MapAccount(ctx context.Context, by uuid.UUID, code AccountMappingCode, accountID uuid.UUID, version int) (AccountMapping, error) {
	demand, ok := demandOf(code)
	if !ok {
		return AccountMapping{}, ErrAccountMappingNotFound
	}
	// No stored version lies outside 0..int32, so such a version can only be stale.
	if version < 0 || version > math.MaxInt32 {
		return AccountMapping{}, ErrVersionConflict
	}
	for retry := 0; ; retry++ {
		saved, err := s.tryMapAccount(ctx, by, code, demand, accountID, version)
		if err != nil && retry < mappingRetries && db.IsLockNotAvailable(err) {
			select {
			case <-time.After(mappingRetryPause):
				continue
			case <-ctx.Done():
				err = ctx.Err()
			}
		}
		if err != nil {
			return AccountMapping{}, fmt.Errorf("map account: %w", err)
		}
		return saved, nil
	}
}

// tryMapAccount is one attempt of MapAccount, in its own tx.
func (s *service) tryMapAccount(ctx context.Context, by uuid.UUID, code AccountMappingCode, demand mappableAccount, accountID uuid.UUID, version int) (AccountMapping, error) {
	var saved AccountMapping
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		// Locking the target serialises this against a concurrent change that would make it
		// unfit, such as deactivating it (see guardMappedAccount), and against a journal being
		// checked against it.
		target, err := q.LockAccount(ctx, accountID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("lock account: %w", err)
		}
		targetMissing := errors.Is(err, pgx.ErrNoRows)
		current, err := q.LockAccountMapping(ctx, string(code))
		mapped := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("lock account mapping: %w", err)
		}
		if mapped != (version != 0) || (mapped && current.Version != int32(version)) {
			return ErrVersionConflict
		}
		if targetMissing || !demand.accepts(PostingAccountRef{
			Type: AccountType(target.AccountType), IsPostable: target.IsPostable, IsActive: target.IsActive,
			IsCostCenterRequired: target.IsCostCenterRequired, ReportLine: (*ReportLineCode)(target.ReportLine),
		}) {
			return &core.ValidationError{Fields: []core.FieldError{{Field: "account_id", Message: demand.requirement}}}
		}
		// A Cash Account's Account is no event code's: the balance of a Cash Account is the
		// balance of its Account alone (GLOSSARY: Cash Account).
		if _, err := q.CashAccountOfAccount(ctx, accountID); err == nil {
			return &core.ValidationError{Fields: accountFieldError("dimiliki Rekening Kas/Bank; pilih Akun lain")}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("find cash account of account: %w", err)
		}
		if !mapped || current.AccountID != accountID {
			if err := guardControlSharing(ctx, q, code, accountID); err != nil {
				return err
			}
			if demand.isControlAccount() {
				if err := guardControlAccount(ctx, q, code, mapped, current.AccountID, accountID); err != nil {
					return err
				}
			}
		}
		var rows int64
		if mapped {
			rows, err = q.UpdateAccountMapping(ctx, store.UpdateAccountMappingParams{
				Code: string(code), AccountID: accountID, Now: s.now(), By: by, Version: current.Version,
			})
		} else {
			rows, err = q.InsertAccountMapping(ctx, store.InsertAccountMappingParams{
				Code: string(code), AccountID: accountID, Now: s.now(), By: by,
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
	return saved, err
}

// guardControlAccount keeps a control account's ledger whole (ADR 0013). Its mapping cannot
// move off an Account that has Journal Entry lines, which could only come from its own source
// documents; nor onto one that has any, which Manual Journals may have written.
func guardControlAccount(ctx context.Context, q *store.Queries, code AccountMappingCode, mapped bool, currentID, targetID uuid.UUID) error {
	ids := []uuid.UUID{targetID}
	if mapped {
		ids = append(ids, currentID)
	}
	withLines, err := q.AccountsWithJournalEntryLines(ctx, ids)
	if err != nil {
		return fmt.Errorf("find accounts with journal lines: %w", err)
	}
	if mapped && slices.Contains(withLines, currentID) {
		return &AccountMappingLockedError{Code: code}
	}
	if slices.Contains(withLines, targetID) {
		demand, _ := demandOf(code)
		return &core.ValidationError{Fields: accountFieldError(fmt.Sprintf(
			"sudah memiliki transaksi; %s harus Akun tanpa transaksi agar saldonya hanya dari %s", labelOf(code), demand.balanceSource))}
	}
	return nil
}

// barsSharing says codes a and b may not have the same Account: one of them is a control account.
func barsSharing(a, b AccountMappingCode) bool {
	first, _ := demandOf(a)
	second, _ := demandOf(b)
	return a != b && (first.isControlAccount() || second.isControlAccount())
}

// guardControlSharing keeps a control account's Account to itself: what another code posted there
// would be in the ledger's balance and in no subledger. targetID is locked by the caller, so two
// codes cannot take it at once.
func guardControlSharing(ctx context.Context, q *store.Queries, code AccountMappingCode, targetID uuid.UUID) error {
	others, err := q.MappingCodesOfAccount(ctx, targetID)
	if err != nil {
		return fmt.Errorf("mapping codes of account: %w", err)
	}
	own, _ := demandOf(code)
	for _, name := range others {
		other := AccountMappingCode(name)
		if !barsSharing(code, other) {
			continue
		}
		control := code
		if !own.isControlAccount() {
			control = other
		}
		return &core.ValidationError{Fields: accountFieldError(fmt.Sprintf(
			"sudah dipakai di Pemetaan Akun %s; Akun kontrol %s tidak dapat berbagi Akun dengan pemetaan lain",
			labelOf(other), labelOf(control)))}
	}
	return nil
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
		if ok && !demand.accepts(PostingAccountRef{
			Type: change.Type, IsPostable: change.IsPostable, IsActive: change.IsActive,
			IsCostCenterRequired: change.IsCostCenterRequired, ReportLine: change.ReportLine,
		}) {
			return ErrAccountMapped
		}
	}
	return nil
}

// LockMappedAccount is the Account code is mapped to, inside the caller's tx and held FOR SHARE
// until tx ends; false while nothing is mapped to it.
func (s *service) LockMappedAccount(ctx context.Context, tx pgx.Tx, code AccountMappingCode) (uuid.UUID, bool, error) {
	mapped, err := s.lockMappedAccounts(ctx, tx, code)
	if err != nil {
		return uuid.Nil, false, err
	}
	id, ok := mapped[code]
	return id, ok, nil
}

// lockMappedAccounts is the Account each of codes is mapped to, inside the caller's tx and held FOR
// SHARE until tx ends, so none is remapped under a journal checked against it. Codes not mapped
// yet are absent from the result.
func (s *service) lockMappedAccounts(ctx context.Context, tx pgx.Tx, codes ...AccountMappingCode) (map[AccountMappingCode]uuid.UUID, error) {
	names := make([]string, 0, len(codes))
	for _, code := range codes {
		names = append(names, string(code))
	}
	rows, err := s.q.WithTx(tx).LockMappedAccounts(ctx, names)
	if err != nil {
		return nil, fmt.Errorf("lock mapped accounts: %w", err)
	}
	mapped := make(map[AccountMappingCode]uuid.UUID, len(rows))
	for _, row := range rows {
		mapped[AccountMappingCode(row.Code)] = row.AccountID
	}
	return mapped, nil
}
