package app_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// A cash document names a Cash Account through finance.Service: it resolves the accounts it is
// given, and while it checks them in its own tx they stay as checked (FOR SHARE), so a Cash
// Account deactivated meanwhile cannot slip under a document being posted.

func newCashAccount(t *testing.T, in instance, code string, account finance.Account) finance.CashAccount {
	t.Helper()
	created, err := in.Finance.CreateCashAccount(context.Background(), in.By(), finance.NewCashAccount{
		Code: code, Name: "Kas " + code, Kind: finance.CashAccountKindCash, AccountID: account.ID,
	})
	if err != nil {
		t.Fatalf("create cash account %s: %v", code, err)
	}
	return created
}

func deactivate(in instance, c finance.CashAccount) error {
	_, err := in.Finance.UpdateCashAccount(context.Background(), in.By(), c.ID, finance.CashAccountChange{
		Name: c.Name, Kind: c.Kind, AccountID: c.Account.ID, IsActive: false, Version: int(c.Version),
	})
	return err
}

func TestCashAccountRefsResolveActiveAndInactiveAndOfferOnlyTheActive(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	bank := in.Leaf(t, "1102", "Bank BCA", finance.AccountTypeAsset, "CASH_AND_CASH_EQUIVALENTS")
	kas := newCashAccount(t, in, "KAS", in.Cash)
	bca := newCashAccount(t, in, "BCA", bank)
	if err := deactivate(in, bca); err != nil {
		t.Fatalf("deactivate BCA: %v", err)
	}

	refs, err := in.Finance.CashAccountRefs(ctx, []uuid.UUID{kas.ID, bca.ID, uuid.New()})
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if len(refs) != 2 || refs[kas.ID].Account.Code != "1101" || !refs[kas.ID].IsActive || refs[bca.ID].IsActive {
		t.Errorf("refs = %+v, want KAS (active, on 1101) and BCA (inactive), the unknown id absent", refs)
	}
	active, err := in.Finance.ActiveCashAccounts(ctx)
	if err != nil {
		t.Fatalf("active: %v", err)
	}
	if len(active) != 1 || active[0].Code != "KAS" {
		t.Errorf("active = %+v, want only KAS", active)
	}
	candidates, err := in.Finance.CashAccountCandidates(ctx)
	if err != nil {
		t.Fatalf("candidates: %v", err)
	}
	var codes []string
	for _, c := range candidates {
		codes = append(codes, c.Code)
	}
	// 1101 and 1102 belong to a Cash Account each, even the inactive one; 1201 is mapped.
	if len(codes) != 0 {
		t.Errorf("candidates = %s, want none", strings.Join(codes, ","))
	}
}

func TestACashAccountCheckedInATxCannotBeDeactivatedUntilItEnds(t *testing.T) {
	in := newInstance(t)
	ctx := context.Background()
	kas := newCashAccount(t, in, "KAS", in.Cash)

	tx, err := in.Pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if refs, err := in.Finance.LockCashAccountRefs(ctx, tx, []uuid.UUID{kas.ID}); err != nil || !refs[kas.ID].IsActive {
		t.Fatalf("lock = %+v, %v; want KAS active", refs, err)
	}

	done := make(chan error, 1)
	go func() { done <- deactivate(in, kas) }()
	select {
	case err := <-done:
		t.Fatalf("deactivation finished while the check held the Cash Account: %v", err)
	case <-time.After(500 * time.Millisecond):
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit: %v", err)
	}
	if err := <-done; err != nil {
		t.Errorf("deactivation after the check's tx ended: %v", err)
	}
}
