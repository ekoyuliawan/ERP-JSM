package httpapi

import (
	"context"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// toCashMovementCashAccount is a Cash Account as a Kas Keluar or Kas Masuk names it; their wire
// schemas share CashMovementCashAccount, so one conversion answers for both.
func toCashMovementCashAccount(c finance.CashAccountRef) gen.CashMovementCashAccount {
	return gen.CashMovementCashAccount{
		Id: c.ID, Code: c.Code, Name: c.Name, Kind: gen.CashAccountKind(c.Kind), Account: toAccountRef(c.Account),
		AllowOverdraft: c.AllowOverdraft, IsActive: c.IsActive,
	}
}

// toCashMovementLine is one line of a Kas Keluar or Kas Masuk; their wire schemas share
// CashMovementLine, so one conversion answers for both.
func toCashMovementLine(i int, l finance.CashMovementLine) gen.CashMovementLine {
	line := gen.CashMovementLine{
		LineNo: i + 1, Account: toAccountRef(l.Account), Description: optionalString(l.Description),
		Side: gen.JournalSide(l.Side), Amount: l.Amount,
	}
	if l.CostCenter != nil {
		ref := toCostCenterRef(*l.CostCenter)
		line.CostCenter = &ref
	}
	return line
}

// cashMovementFormOptions is Kas Keluar's or Kas Masuk's own form options: a snapshot of what a
// draft may name, built once since their wire schemas share CashMovementFormOptions.
func cashMovementFormOptions(currency finance.Currency, cashAccounts []finance.CashAccountRef, accounts []finance.AccountRef, costCenters []core.CostCenterRef) gen.CashMovementFormOptions {
	return gen.CashMovementFormOptions{
		Currency: toCurrency(currency), CashAccounts: mapSlice(cashAccounts, toCashMovementCashAccount),
		Accounts: mapSlice(accounts, toAccountRef), CostCenters: mapSlice(costCenters, toCostCenterRef),
	}
}

// currentUserWithBody is what Create, Update and Void need before they touch a document: the
// acting User, and that the request carries a body at all.
func currentUserWithBody[B any](ctx context.Context, body *B) (uuid.UUID, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if body == nil {
		return uuid.Nil, errMissingBody
	}
	return user.ID, nil
}

// cashMovementAction is a Document Status action of the lifecycle (Ajukan, Kembalikan ke Draf,
// Posting) as the cash document it left behind, for transition; shared by Kas Keluar and Kas
// Masuk, whose own ref and read are what differ.
func cashMovementAction[D any](
	act func(ctx context.Context, by uuid.UUID, ref finance.DocumentRef) error,
	ref func(id uuid.UUID, version int) finance.DocumentRef,
	read func(ctx context.Context, id uuid.UUID) (D, error),
) func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
	return func(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (D, error) {
		if err := act(ctx, by, ref(id, version)); err != nil {
			var none D
			return none, err
		}
		return read(ctx, id)
	}
}

// voidCashMovement is Void answered as the cash document it left behind; shared by Kas Keluar
// and Kas Masuk, whose own ref, void details and read are what differ.
func voidCashMovement[D any](
	ctx context.Context, by uuid.UUID, ref finance.DocumentRef, void finance.DocumentVoid,
	voidDoc func(ctx context.Context, by uuid.UUID, ref finance.DocumentRef, void finance.DocumentVoid) error,
	read func(ctx context.Context, id uuid.UUID) (D, error),
) (D, error) {
	var none D
	if err := voidDoc(ctx, by, ref, void); err != nil {
		return none, err
	}
	return read(ctx, ref.ID)
}
