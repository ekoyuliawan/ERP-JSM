// A Cash Account's balance may not be taken below zero by a cash document, on the document's date
// or on any date after it (GLOSSARY, Cash Account), unless the Cash Account may overdraw. Kas
// Keluar is held to it when it is posted, Kas Masuk when it is voided; a Manual Journal is not.
package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// fund puts amount into the Account a by a Manual Journal on date, the balance of the Cash
// Account over it that every Kas Keluar draws on; fundCash does so for the Account Kas.
func (w world) fund(t *testing.T, a account, date, amount string) {
	t.Helper()
	draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody(date, "Saldo awal",
		line(a, "DEBIT", amount), line(w.openingEquity, "CREDIT", amount))))
	manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)
}

func (w world) fundCash(t *testing.T, date, amount string) { w.fund(t, w.cash, date, amount) }

// enough is a balance that no Kas Keluar of a test about something else comes near.
const enough = "1000000000"

// spend is a Kas Keluar draft of amount from c on date, submitted: submit does not look at the balance.
func (w world) spend(t *testing.T, c cashAccount, date, amount string) cashMovement {
	t.Helper()
	draft := decodeInto[cashMovement](t, kasKeluar.client.mustCreate(t, w.srv.URL, w.admin,
		kasKeluar.body(c, date, "PT Sewa Gedung", withCostCenter(kasKeluar.line(w.rent, amount, "Sewa"), w.bpo))))
	return decodeInto[cashMovement](t, kasKeluar.client.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
}

func TestPostingAKasKeluarThatTakesTheBalanceBelowZeroIsRefusedNamingTheCashAccountDateAndShortfall(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-03-10", "1000000")
	submitted := w.spend(t, bank, "2026-03-15", "1500000")

	res := kasKeluar.client.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	problem := res.postingProblem(t)
	if want := []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(problem.fields, want) {
		t.Fatalf("fields = %v, want %v; body %s", problem.fields, want, res.body)
	}
	message := res.postingMessage(t, "cash_account_id")
	for _, part := range []string{"BCA", "15 Mar 2026", "500.000,00"} {
		if !strings.Contains(message, part) {
			t.Errorf("message = %q, want it to name %q", message, part)
		}
	}
	if after := decodeInto[cashMovement](t, kasKeluar.client.mustGet(t, w.srv.URL, w.admin, submitted.ID)); after.Status != "SUBMITTED" || after.Number != nil {
		t.Errorf("after the refused post: %s %v, want SUBMITTED without a number", after.Status, after.Number)
	}
	if res.status != http.StatusUnprocessableEntity {
		t.Errorf("status = %d, want 422", res.status)
	}
}

// spendAndPost posts a Kas Keluar of amount from c on date, which must leave the balance enough.
func (w world) spendAndPost(t *testing.T, c cashAccount, date, amount string) cashMovement {
	t.Helper()
	submitted := w.spend(t, c, date, amount)
	return decodeInto[cashMovement](t, kasKeluar.client.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
}

// receive posts a Kas Masuk into c; its Revenue line is of amount.
func (w world) receive(t *testing.T, c cashAccount, date, amount string) cashMovement {
	t.Helper()
	draft := decodeInto[cashMovement](t, kasMasuk.client.mustCreate(t, w.srv.URL, w.admin,
		kasMasuk.body(c, date, "PT Pelanggan", kasMasuk.line(w.revenue, amount, "Jasa"))))
	return decodeInto[cashMovement](t, kasMasuk.client.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

// A Kas Keluar dated back is held to the balance of every later date the Account moves on, not
// only to today's: here 600.000 out on 5 March leaves 5 March itself with 400.000, but takes
// 20 March, after another Kas Keluar of 900.000, 500.000 below zero, though the 1.000.000 that
// comes in on 30 March makes today's balance enough.
func TestPostingABackdatedKasKeluarIsRefusedForTheFirstLaterDateItTakesBelowZero(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-03-01", "1000000")
	w.spendAndPost(t, bank, "2026-03-20", "900000")
	w.fundCash(t, "2026-03-30", "1000000")
	backdated := w.spend(t, bank, "2026-03-05", "600000")

	res := kasKeluar.client.transition(t, w.srv.URL, w.admin, "post", backdated.ID, backdated.Version)

	if got, want := res.postingProblem(t).fields, []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(got, want) {
		t.Fatalf("fields = %v, want %v; body %s", got, want, res.body)
	}
	message := res.postingMessage(t, "cash_account_id")
	for _, part := range []string{"BCA", "20 Mar 2026", "500.000,00"} {
		if !strings.Contains(message, part) {
			t.Errorf("message = %q, want it to name %q", message, part)
		}
	}
}

// Voiding a Kas Masuk takes its money out again on the void date, so it is held to the same rule
// from that date on: here the Kas Keluar of 12 March spent from what the Kas Masuk brought in.
func TestVoidingAKasMasukThatTakesTheBalanceBelowZeroIsRefusedNamingTheFirstDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	received := w.receive(t, bank, "2026-03-10", "1000000")
	w.spendAndPost(t, bank, "2026-03-12", "600000")

	// On its own date the void leaves nothing before the Kas Keluar, which then takes 12 March below zero.
	res := kasMasuk.client.void(t, w.srv.URL, w.admin, received.ID, received.Version, "2026-03-10", "Salah input")

	if got, want := res.postingProblem(t).fields, []string{"cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(got, want) {
		t.Fatalf("fields = %v, want %v; body %s", got, want, res.body)
	}
	message := res.postingMessage(t, "cash_account_id")
	for _, part := range []string{"BCA", "12 Mar 2026", "600.000,00"} {
		if !strings.Contains(message, part) {
			t.Errorf("message = %q, want it to name %q", message, part)
		}
	}
	if after := decodeInto[cashMovement](t, kasMasuk.client.mustGet(t, w.srv.URL, w.admin, received.ID)); after.Status != "POSTED" {
		t.Errorf("after the refused void: %s, want POSTED", after.Status)
	}
}

// A balance of exactly zero is no overdraft, and a Kas Keluar voided leaves the Account richer.
func TestVoidingAKasMasukThatLeavesTheBalanceAtZeroIsAccepted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	received := w.receive(t, bank, "2026-03-10", "1000000")

	voided := decodeInto[cashMovement](t, kasMasuk.client.mustVoid(t, w.srv.URL, w.admin, received.ID, received.Version, "2026-03-15", "Salah input"))

	if voided.Status != "VOIDED" {
		t.Errorf("status = %s, want VOIDED", voided.Status)
	}
}

// A Cash Account that may overdraw is left out of the rule, and a Manual Journal never meets it.
func TestACashAccountThatMayOverdrawAndAManualJournalAreNotHeldToTheRule(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	submitted := w.spend(t, bank, "2026-03-15", "1500000")

	// A Manual Journal takes the Account below zero on 16 March, and is accepted.
	spendAll := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody("2026-03-16", "Koreksi",
		line(w.openingEquity, "DEBIT", "200"), line(w.cash, "CREDIT", "200"))))
	manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, spendAll.ID, spendAll.Version)

	if res := kasKeluar.client.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version); res.status != http.StatusUnprocessableEntity {
		t.Fatalf("post without overdraft: status %d, want 422; body %s", res.status, res.body)
	}
	overdrawing := updateCashAccount(t, w.served, w.admin, bank.ID, map[string]any{
		"name": bank.Name, "kind": bank.Kind, "account_id": bank.Account.ID, "allow_overdraft": true, "is_active": true,
		"bank_name": bank.BankName, "account_number": bank.AccountNumber, "account_holder": bank.AccountHolder, "version": bank.Version,
	})
	if overdrawing.status != http.StatusOK {
		t.Fatalf("allow overdraft: status %d body %s", overdrawing.status, overdrawing.body)
	}

	posted := decodeInto[cashMovement](t, kasKeluar.client.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))

	if posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED on a Cash Account that may overdraw", posted.Status)
	}
}

// The refusal is one of the violations of the post, not a verdict of its own: a Kas Keluar that
// also breaks another rule is told of both at once.
func TestTheNegativeBalanceIsRefusedTogetherWithTheOtherViolationsOfThePost(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	submitted := w.spend(t, bank, "2026-03-15", "100")
	setCashAccountActive(t, w.served, bank, false)
	// The Account of the line goes inactive while the document waits.
	res := kasKeluar.client.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	got := res.postingProblem(t).fields
	slices.Sort(got)
	if want := []string{"cash_account_id ", "cash_account_id CASH_BALANCE_NEGATIVE"}; !slices.Equal(got, want) {
		t.Errorf("fields = %v, want %v; body %s", got, want, res.body)
	}
}

// A balance a Manual Journal already took below zero before the document's date is that journal's
// doing, not the document's: only the dates from the document's own on are held to the rule.
func TestAKasKeluarIsNotRefusedForANegativeBalanceBeforeItsDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	correction := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody("2026-03-01", "Koreksi",
		line(w.openingEquity, "DEBIT", "200"), line(w.cash, "CREDIT", "200"))))
	manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, correction.ID, correction.Version)
	w.fundCash(t, "2026-03-05", "1000000")

	posted := w.spendAndPost(t, bank, "2026-03-10", "100")

	if posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED", posted.Status)
	}
}
