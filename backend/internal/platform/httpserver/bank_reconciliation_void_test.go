package httpserver_test

import (
	"encoding/json"
	"testing"
)

// tickedMarch is the reconciliation of March of bankWorld with the deposit and the first rent
// line ticked, the rent being the Jurnal Umum these tests try to void.
func tickedMarch(t *testing.T, w bankWorld) bankReconciliation {
	t.Helper()
	march := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	return mustChangeReconciliation(t, w.served, march, "2026-03-31", marchStatement,
		[]string{lineIDOf(t, march, "2026-03-02", "DEBIT", "2000000"), lineIDOf(t, march, "2026-03-31", "CREDIT", "1000000")})
}

func TestAJournalMatchedInACompletedReconciliationCannotBeVoidedUntilItIsReopened(t *testing.T) {
	w := newBankWorld(t)
	march := mustReconciliationAction(t, w.served, "complete", tickedMarch(t, w))

	manualJournals.mustRefuseVoid(t, w.srv.URL, w.admin, w.rent.ID, w.rent.Version,
		voidRefusal{"2026-04-02", "Salah Akun", "DOCUMENT_RECONCILED", []string{"bank_reconciliation DOCUMENT_RECONCILED"}})

	res := manualJournals.void(t, w.srv.URL, w.admin, w.rent.ID, w.rent.Version, "2026-04-02", "Salah Akun")
	var problem struct {
		Errors []struct {
			Message          string `json:"message"`
			ReconciliationID string `json:"reconciliation_id"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil || len(problem.Errors) != 1 {
		t.Fatalf("refusal %s (%v), want one field error", res.body, err)
	}
	refusal := problem.Errors[0]
	if refusal.ReconciliationID != march.ID {
		t.Errorf("reconciliation_id = %q, want %q to link to", refusal.ReconciliationID, march.ID)
	}
	want := "Dokumen ini sudah tercocokkan di rekonsiliasi rekening " + w.kas.Name +
		" per 31 Mar 2026. Buka kembali rekonsiliasi itu lebih dulu."
	if refusal.Message != want {
		t.Errorf("message = %q, want %q", refusal.Message, want)
	}

	mustReconciliationAction(t, w.served, "reopen", march)

	manualJournals.mustVoid(t, w.srv.URL, w.admin, w.rent.ID, w.rent.Version, "2026-04-02", "Salah Akun")
}

func TestATickInADraftReconciliationDoesNotHoldTheJournalsVoid(t *testing.T) {
	w := newBankWorld(t)
	tickedMarch(t, w)

	manualJournals.mustVoid(t, w.srv.URL, w.admin, w.rent.ID, w.rent.Version, "2026-04-02", "Salah Akun")
}
