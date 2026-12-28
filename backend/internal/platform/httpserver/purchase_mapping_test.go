package httpserver_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// unmappedDeposit leaves PURCHASE_DEPOSIT unmapped.
var unmappedDeposit = apptest.Unmapped(finance.AccountMappingPurchaseDeposit)

// unmappedPurchases leaves AP_TRADE, PPN_IN and PPH23_PAYABLE to be mapped by the test.
var unmappedPurchases = apptest.Unmapped(finance.AccountMappingAPTrade, finance.AccountMappingPPNIn, finance.AccountMappingPPh23Payable)

func TestAPTradePPNInAndPPh23PayableMappingsTakeCostCenterFreeAkunDetailOfTheirType(t *testing.T) {
	w := newWorld(t, unmappedPurchases)
	srv := w.srv
	admin := w.admin
	branchPayables := createAccount(t, srv.URL, admin, map[string]any{"code": "2002", "name": "Utang Cabang", "account_type": "LIABILITY", "is_postable": true, "report_line": "TRADE_PAYABLES", "is_cost_center_required": true})

	refused := []struct{ name, code, id string }{
		{"AP_TRADE to an Aset", "AP_TRADE", w.inputVAT.ID},
		{"AP_TRADE to an Account requiring a Cost Center", "AP_TRADE", branchPayables.ID},
		{"PPN_IN to a Liabilitas", "PPN_IN", w.payables.ID},
		{"PPH23_PAYABLE to an Aset", "PPH23_PAYABLE", w.inputVAT.ID},
		{"PPH23_PAYABLE to an Account requiring a Cost Center", "PPH23_PAYABLE", branchPayables.ID},
	}
	for _, tc := range refused {
		t.Run(tc.name, func(t *testing.T) {
			if got := mapAccount(t, srv.URL, admin, tc.code, tc.id, 0).invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
				t.Errorf("invalid fields = %v, want [account_id]", got)
			}
		})
	}

	for code, target := range map[string]account{"AP_TRADE": w.payables, "PPN_IN": w.inputVAT, "PPH23_PAYABLE": w.pph23Payable} {
		res := mapAccount(t, srv.URL, admin, code, target.ID, 0)
		if got := res.accountMapping(t); res.status != http.StatusOK || got.Account == nil || got.Account.ID != target.ID || got.Locked {
			t.Errorf("map %s: status %d body %s, want %s, unlocked", code, res.status, res.body, target.Code)
		}
	}
}

func TestAPTradeMappingStartsOnAnAccountWithoutJournalEntryLines(t *testing.T) {
	w := newWorld(t, unmappedPurchases)
	srv := w.srv
	admin := w.admin
	used := createAccount(t, srv.URL, admin, map[string]any{"code": "2003", "name": "Utang Lama", "account_type": "LIABILITY", "is_postable": true, "report_line": "TRADE_PAYABLES"})
	journal := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-10", "Utang lama",
		line(w.salaries, "DEBIT", "10"), line(used, "CREDIT", "10"))))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, journal.ID, journal.Version)

	res := mapAccount(t, srv.URL, admin, "AP_TRADE", used.ID, 0)

	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Fatalf("map AP_TRADE to an Account with lines: invalid fields %v, want [account_id]; body %s", got, res.body)
	}
	if !strings.Contains(string(res.body), "Utang Usaha harus Akun tanpa transaksi") {
		t.Errorf("body %s, want it to name Utang Usaha", res.body)
	}
	// PPN Masukan and Utang PPh 23 are no control accounts, so lines do not bar them.
	if res := mapAccount(t, srv.URL, admin, "PPH23_PAYABLE", used.ID, 0); res.status != http.StatusOK {
		t.Errorf("map PPH23_PAYABLE to an Account with lines: status %d body %s, want 200", res.status, res.body)
	}
}

// A control account's balance is its subledger's alone, so no other Account Mapping may post to
// the same Account.
func TestAControlAccountMappingSharesItsAccountWithNoOtherMapping(t *testing.T) {
	w := newWorld(t, unmappedPurchases)
	srv := w.srv
	admin := w.admin
	refuse := func(code, accountID string, version int, other string) {
		t.Helper()
		res := mapAccount(t, srv.URL, admin, code, accountID, version)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
			t.Fatalf("map %s: invalid fields %v, want [account_id]; body %s", code, got, res.body)
		}
		if !strings.Contains(string(res.body), other) {
			t.Errorf("map %s: body %s, want it to name %s", code, res.body, other)
		}
	}
	mapTo := func(code, accountID string, version int) {
		t.Helper()
		if res := mapAccount(t, srv.URL, admin, code, accountID, version); res.status != http.StatusOK {
			t.Fatalf("map %s: status %d body %s, want 200", code, res.status, res.body)
		}
	}

	refuse("AP_TRADE", w.outputVAT.ID, 0, "PPN Keluaran")
	mapTo("AP_TRADE", w.payables.ID, 0)
	refuse("PPH23_PAYABLE", w.payables.ID, 0, "Utang Usaha")
	// A mapping that moves is held to it too: PPN_OUT is on 2101 already.
	refuse("PPN_OUT", w.payables.ID, 1, "Utang Usaha")
	// Two mappings that are no control account may share one.
	mapTo("PPH23_PAYABLE", w.outputVAT.ID, 0)

	// What would be refused is not offered; a mapping still offers its own Account.
	mappings := listAccountMappings(t, srv.URL, admin)
	for code, want := range map[string]string{
		"AP_TRADE":      "2001 2110 ",
		"PPN_OUT":       "2101 2110 2130 ",
		"PPH23_PAYABLE": "2101 2110 2130 ",
	} {
		if got := refCodes(mappingOf(t, mappings, code).Candidates); got != want {
			t.Errorf("%s candidates = %q, want %q", code, got, want)
		}
	}
}

func TestAManualJournalAndACashMovementCannotTouchAPTrade(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	journal := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-15", "Utang vendor",
		line(w.salaries, "DEBIT", "10"), line(w.payables, "CREDIT", "10"))))

	problem := manualJournals.transition(t, srv.URL, admin, "submit", journal.ID, journal.Version).postingProblem(t)

	if problem.code != "CONTROL_ACCOUNT" || !slices.Equal(problem.fields, []string{"lines.1.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("Jurnal Umum = %+v, want CONTROL_ACCOUNT on lines.1.account_id", problem)
	}

	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	paid := decodeInto[cashMovement](t, kasKeluar.client.mustCreate(t, srv.URL, admin,
		kasKeluar.body(bank, "2026-03-15", "PT Vendor", kasKeluar.line(w.payables, "10", "Bayar vendor"))))

	problem = kasKeluar.client.transition(t, srv.URL, admin, "submit", paid.ID, paid.Version).postingProblem(t)

	if problem.code != "CONTROL_ACCOUNT" || !slices.Equal(problem.fields, []string{"lines.0.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("Kas Keluar = %+v, want CONTROL_ACCOUNT on lines.0.account_id", problem)
	}
}

func TestPPNInAndPPh23PayableStayOpenToAManualJournalAndACashMovement(t *testing.T) {
	w := newWorld(t)
	srv := w.srv
	admin := w.admin
	journal := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-15", "Koreksi pajak",
		line(w.inputVAT, "DEBIT", "10"), line(w.pph23Payable, "CREDIT", "10"))))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, journal.ID, journal.Version)

	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-03-01", "1000")
	paid := decodeInto[cashMovement](t, kasKeluar.client.mustCreate(t, srv.URL, admin,
		kasKeluar.body(bank, "2026-03-15", "Kas Negara",
			kasKeluar.line(w.pph23Payable, "10", "Setor PPh 23"), kasKeluar.line(w.inputVAT, "5", "PPN"))))
	kasKeluar.client.mustSubmitAndPost(t, srv.URL, admin, paid.ID, paid.Version)
}
