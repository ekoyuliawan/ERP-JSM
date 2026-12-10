// Package finance is the module for the General Ledger: Chart of Accounts, Fiscal Periods,
// Manual Journals and the Posting Engine. Other modules may import only this root package;
// its sub-packages (store) are private to the module.
package finance

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

type Service interface {
	// Accounts returns the whole Chart of Accounts as a tree, ordered by code at each level.
	Accounts(ctx context.Context) ([]AccountNode, error)
	// CreateAccount adds an active Account on behalf of the User by.
	CreateAccount(ctx context.Context, by uuid.UUID, in NewAccount) (Account, error)
	// UpdateAccount replaces the editable fields of an Account, provided change.Version is
	// still its current version; otherwise it fails with ErrVersionConflict.
	UpdateAccount(ctx context.Context, by uuid.UUID, id uuid.UUID, change AccountChange) (Account, error)
}

// AccountType decides an Account's normal balance. A child always has its parent's type.
type AccountType string

const (
	AccountTypeAsset     AccountType = "ASSET"
	AccountTypeLiability AccountType = "LIABILITY"
	AccountTypeEquity    AccountType = "EQUITY"
	AccountTypeRevenue   AccountType = "REVENUE"
	AccountTypeExpense   AccountType = "EXPENSE"
)

type Account struct {
	ID   uuid.UUID
	Code string
	Name string
	Type AccountType
	// ParentID is nil for a root Account.
	ParentID *uuid.UUID
	// IsPostable marks a leaf, the only kind of Account a journal may post to; a header
	// (false) only groups its children.
	IsPostable           bool
	IsActive             bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
	// Version is the optimistic-locking token a change must send back.
	Version   int32
	UpdatedAt time.Time
	UpdatedBy core.UserRef
}

type AccountNode struct {
	Account  Account
	Children []AccountNode
}

type NewAccount struct {
	Code                 string
	Name                 string
	Type                 AccountType
	ParentID             *uuid.UUID
	IsPostable           bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
}

// AccountChange is every editable field of an Account; the change replaces all of them.
type AccountChange struct {
	Code                 string
	Name                 string
	Type                 AccountType
	ParentID             *uuid.UUID
	IsPostable           bool
	IsActive             bool
	IsCostCenterRequired bool
	IsProjectRequired    bool
	Version              int
}

var (
	ErrAccountNotFound = errors.New("akun tidak ditemukan")
	// ErrVersionConflict means someone else saved the record after the version the change
	// was based on.
	ErrVersionConflict = errors.New("data sudah diubah orang lain")
)
