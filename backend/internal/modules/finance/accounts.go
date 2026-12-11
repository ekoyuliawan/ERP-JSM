package finance

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

const (
	uniqueViolation    = "23505"
	accountCodeKey     = "fin_accounts_code_key"
	msgProjectNotReady = "dimensi Project belum tersedia sampai master Project dibuat"
)

var accountTypes = []AccountType{
	AccountTypeAsset, AccountTypeLiability, AccountTypeEquity, AccountTypeRevenue, AccountTypeExpense,
}

func (s *service) Accounts(ctx context.Context, filter AccountFilter) ([]AccountNode, error) {
	rows, err := s.q.ListAccounts(ctx)
	if err != nil {
		return nil, fmt.Errorf("list accounts: %w", err)
	}
	accounts, err := s.toAccounts(ctx, rows)
	if err != nil {
		return nil, err
	}
	// Rows come ordered by code, so appending keeps every level ordered by code too.
	children := map[uuid.UUID][]Account{}
	var roots []Account
	for _, a := range accounts {
		if a.ParentID == nil {
			roots = append(roots, a)
			continue
		}
		children[*a.ParentID] = append(children[*a.ParentID], a)
	}
	nodes := buildNodes(roots, children)
	if filter.Unmapped {
		return unmappedOnly(nodes), nil
	}
	return nodes, nil
}

func buildNodes(accounts []Account, children map[uuid.UUID][]Account) []AccountNode {
	nodes := make([]AccountNode, 0, len(accounts))
	for _, a := range accounts {
		nodes = append(nodes, AccountNode{Account: a, Children: buildNodes(children[a.ID], children)})
	}
	return nodes
}

// accountShape is what both a new Account and a change to one must satisfy.
type accountShape struct {
	code, name        string
	typ               AccountType
	parentID          *uuid.UUID
	isActive          bool
	isProjectRequired bool
	isPostable        bool
	reportLine        *ReportLineCode
	// mayStayUnmapped lets an Akun Detail that predates Report Lines keep having none.
	mayStayUnmapped bool
}

func (s *service) CreateAccount(ctx context.Context, by uuid.UUID, in NewAccount) (Account, error) {
	in.Code, in.Name = strings.TrimSpace(in.Code), strings.TrimSpace(in.Name)
	shape := accountShape{
		code: in.Code, name: in.Name, typ: in.Type, parentID: in.ParentID,
		isActive: true, isProjectRequired: in.IsProjectRequired,
		isPostable: in.IsPostable, reportLine: in.ReportLine,
	}
	var created store.ListAccountsRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		fields, err := shapeErrors(ctx, q, shape, nil)
		if err != nil {
			return err
		}
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		now := s.now()
		id, err := q.InsertAccount(ctx, store.InsertAccountParams{
			Code:                 in.Code,
			Name:                 in.Name,
			AccountType:          string(in.Type),
			ParentID:             in.ParentID,
			IsPostable:           in.IsPostable,
			IsCostCenterRequired: in.IsCostCenterRequired,
			IsProjectRequired:    in.IsProjectRequired,
			ReportLine:           (*string)(in.ReportLine),
			Now:                  now,
			By:                   by,
		})
		if isDuplicateCode(err) {
			return duplicateCodeError()
		}
		if err != nil {
			return fmt.Errorf("insert account: %w", err)
		}
		created, err = readAccount(ctx, q, id)
		return err
	})
	if err != nil {
		return Account{}, fmt.Errorf("create account: %w", err)
	}
	return s.toAccount(ctx, created)
}

func (s *service) UpdateAccount(ctx context.Context, by uuid.UUID, id uuid.UUID, change AccountChange) (Account, error) {
	change.Code, change.Name = strings.TrimSpace(change.Code), strings.TrimSpace(change.Name)
	// Versions start at 1, so 0 means the client did not send the version it edited.
	if change.Version < 1 {
		return Account{}, &core.ValidationError{Fields: []core.FieldError{
			{Field: "version", Message: "wajib diisi dengan version yang sedang diubah"},
		}}
	}
	// No stored version lies beyond int32, so such a version can only be stale.
	if change.Version > math.MaxInt32 {
		return Account{}, ErrVersionConflict
	}
	var updated store.ListAccountsRow
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.LockAccount(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrAccountNotFound
		}
		if err != nil {
			return fmt.Errorf("lock account: %w", err)
		}
		if current.Version != int32(change.Version) {
			return ErrVersionConflict
		}
		fields, err := s.changeErrors(ctx, q, current, change)
		if err != nil {
			return err
		}
		if len(fields) > 0 {
			return &core.ValidationError{Fields: fields}
		}
		if err := guardMappedAccount(ctx, q, id, change); err != nil {
			return err
		}
		rows, err := q.UpdateAccount(ctx, store.UpdateAccountParams{
			ID:                   id,
			Code:                 change.Code,
			Name:                 change.Name,
			AccountType:          string(change.Type),
			ParentID:             change.ParentID,
			IsPostable:           change.IsPostable,
			IsActive:             change.IsActive,
			IsCostCenterRequired: change.IsCostCenterRequired,
			IsProjectRequired:    change.IsProjectRequired,
			ReportLine:           (*string)(change.ReportLine),
			Now:                  s.now(),
			By:                   by,
			Version:              int32(change.Version),
		})
		if isDuplicateCode(err) {
			return duplicateCodeError()
		}
		if err != nil {
			return fmt.Errorf("update account: %w", err)
		}
		if rows == 0 {
			return ErrVersionConflict
		}
		updated, err = readAccount(ctx, q, id)
		return err
	})
	if err != nil {
		return Account{}, fmt.Errorf("save account: %w", err)
	}
	return s.toAccount(ctx, updated)
}

// changeErrors adds the rules that only apply to an existing Account: its structure is
// fixed once it has children, and a header cannot go inactive above active children.
func (s *service) changeErrors(ctx context.Context, q *store.Queries, current store.LockAccountRow, change AccountChange) ([]core.FieldError, error) {
	fields, err := shapeErrors(ctx, q, accountShape{
		code: change.Code, name: change.Name, typ: change.Type, parentID: change.ParentID,
		isActive: change.IsActive, isProjectRequired: change.IsProjectRequired,
		isPostable: change.IsPostable, reportLine: change.ReportLine,
		mayStayUnmapped: current.IsPostable && current.ReportLine == nil,
	}, &current.ID)
	if err != nil {
		return nil, err
	}
	children, err := q.CountChildren(ctx, &current.ID)
	if err != nil {
		return nil, fmt.Errorf("count child accounts: %w", err)
	}
	posted, err := q.AccountHasJournalEntryLines(ctx, current.ID)
	if err != nil {
		return nil, fmt.Errorf("look for journal entry lines of the account: %w", err)
	}
	// What an Account means is fixed once it has children or anything posted to it.
	if locked := structureLock(children.Total > 0, posted); locked != "" {
		if string(change.Type) != current.AccountType {
			fields = append(fields, core.FieldError{Field: "account_type", Message: locked})
		}
		if !sameParent(change.ParentID, current.ParentID) {
			fields = append(fields, core.FieldError{Field: "parent_id", Message: locked})
		}
		if change.IsPostable != current.IsPostable {
			fields = append(fields, core.FieldError{Field: "is_postable", Message: locked})
		}
	}
	if !change.IsActive && children.Active > 0 {
		fields = append(fields, core.FieldError{
			Field: "is_active", Message: "nonaktifkan dulu seluruh Akun anak yang masih aktif",
		})
	}
	return fields, nil
}

// structureLock is why an Account's type, parent and kind may no longer change, if they may not.
func structureLock(hasChildren, hasJournalEntryLines bool) string {
	switch {
	case hasChildren:
		return "tidak dapat diubah karena Akun sudah punya anak"
	case hasJournalEntryLines:
		return "tidak dapat diubah karena Akun sudah punya baris Entri Jurnal"
	}
	return ""
}

// shapeErrors checks an Account against the hierarchy. self is the Account being changed,
// or nil for a new one.
func shapeErrors(ctx context.Context, q *store.Queries, shape accountShape, self *uuid.UUID) ([]core.FieldError, error) {
	var fields []core.FieldError
	if shape.code == "" {
		fields = append(fields, core.FieldError{Field: "code", Message: "wajib diisi"})
	}
	if shape.name == "" {
		fields = append(fields, core.FieldError{Field: "name", Message: "wajib diisi"})
	}
	validType := isAccountType(shape.typ)
	if !validType {
		fields = append(fields, core.FieldError{Field: "account_type", Message: "harus salah satu dari ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE"})
	}
	if shape.isProjectRequired {
		fields = append(fields, core.FieldError{Field: "is_project_required", Message: msgProjectNotReady})
	}
	if message := reportLineError(shape, validType); message != "" {
		fields = append(fields, core.FieldError{Field: "report_line", Message: message})
	}
	if shape.parentID == nil {
		return fields, nil
	}
	parent, parentField, err := lockParent(ctx, q, *shape.parentID, self, shape.isActive)
	if err != nil {
		return nil, err
	}
	if parentField != nil {
		return append(fields, *parentField), nil
	}
	if validType && string(shape.typ) != parent.AccountType {
		fields = append(fields, core.FieldError{Field: "account_type", Message: "harus sama dengan tipe Akun Induk-nya"})
	}
	return fields, nil
}

// lockParent locks the would-be parent, so it cannot become a leaf or go inactive while
// this Account is being placed under it, and says why it cannot be the parent, if so.
func lockParent(ctx context.Context, q *store.Queries, parentID uuid.UUID, self *uuid.UUID, active bool) (store.LockAccountRow, *core.FieldError, error) {
	invalid := func(message string) (store.LockAccountRow, *core.FieldError, error) {
		return store.LockAccountRow{}, &core.FieldError{Field: "parent_id", Message: message}, nil
	}
	// An Account with descendants has children, and those lock its parent (changeErrors),
	// so placing an Account under itself is the only cycle that can still be attempted.
	if self != nil && parentID == *self {
		return invalid("Akun tidak dapat menjadi induk dirinya sendiri")
	}
	parent, err := q.LockAccount(ctx, parentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return invalid("Akun Induk tidak ditemukan")
	}
	if err != nil {
		return store.LockAccountRow{}, nil, fmt.Errorf("lock parent account: %w", err)
	}
	if parent.IsPostable {
		return invalid("Akun Induk harus Akun Header, bukan Akun Detail")
	}
	if active && !parent.IsActive {
		return invalid("Akun Induk nonaktif")
	}
	return parent, nil, nil
}

// reportLineError says why an Account cannot have the Report Line it was given, if so:
// only an Akun Detail has one, it must fit the Account's type, and a new Akun Detail (or a
// header turned into one) must have one.
func reportLineError(shape accountShape, validType bool) string {
	if shape.reportLine == nil {
		if shape.isPostable && !shape.mayStayUnmapped {
			return "wajib diisi untuk Akun Detail"
		}
		return ""
	}
	if !shape.isPostable {
		return "Akun Header tidak memiliki Pos Laporan"
	}
	line, ok := reportLineOf(*shape.reportLine)
	if !ok {
		return "bukan Pos Laporan yang dikenal"
	}
	if validType && line.AccountType != shape.typ {
		return "tidak sesuai tipe Akun"
	}
	return ""
}

func isAccountType(t AccountType) bool {
	for _, known := range accountTypes {
		if t == known {
			return true
		}
	}
	return false
}

func sameParent(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func isDuplicateCode(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == uniqueViolation && pgErr.ConstraintName == accountCodeKey
}

func duplicateCodeError() error {
	return &core.ValidationError{Fields: []core.FieldError{{Field: "code", Message: "sudah dipakai Akun lain"}}}
}

func readAccount(ctx context.Context, q *store.Queries, id uuid.UUID) (store.ListAccountsRow, error) {
	row, err := q.GetAccount(ctx, id)
	if err != nil {
		return store.ListAccountsRow{}, fmt.Errorf("read account: %w", err)
	}
	return store.ListAccountsRow(row), nil
}

func (s *service) toAccount(ctx context.Context, row store.ListAccountsRow) (Account, error) {
	accounts, err := s.toAccounts(ctx, []store.ListAccountsRow{row})
	if err != nil {
		return Account{}, err
	}
	return accounts[0], nil
}

// toAccounts resolves who last changed each Account through core, in one call.
func (s *service) toAccounts(ctx context.Context, rows []store.ListAccountsRow) ([]Account, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UpdatedByUserID)
	}
	refs, err := s.core.UserRefs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("resolve account editors: %w", err)
	}
	accounts := make([]Account, 0, len(rows))
	for _, row := range rows {
		by, ok := refs[row.UpdatedByUserID]
		if !ok {
			return nil, fmt.Errorf("account %s: editor %s is not a User", row.ID, row.UpdatedByUserID)
		}
		accounts = append(accounts, Account{
			ID:                   row.ID,
			Code:                 row.Code,
			Name:                 row.Name,
			Type:                 AccountType(row.AccountType),
			ParentID:             row.ParentID,
			IsPostable:           row.IsPostable,
			IsActive:             row.IsActive,
			IsCostCenterRequired: row.IsCostCenterRequired,
			IsProjectRequired:    row.IsProjectRequired,
			ReportLine:           (*ReportLineCode)(row.ReportLine),
			Version:              row.Version,
			UpdatedAt:            row.UpdatedAt,
			UpdatedBy:            by,
		})
	}
	return accounts, nil
}

// unmappedOnly prunes a tree to the Akun Detail without a Report Line, keeping the headers
// above them so the tree still reads as the Chart of Accounts.
func unmappedOnly(nodes []AccountNode) []AccountNode {
	var kept []AccountNode
	for _, node := range nodes {
		if node.Account.IsPostable {
			if node.Account.ReportLine == nil {
				kept = append(kept, node)
			}
			continue
		}
		if children := unmappedOnly(node.Children); len(children) > 0 {
			node.Children = children
			kept = append(kept, node)
		}
	}
	return kept
}
