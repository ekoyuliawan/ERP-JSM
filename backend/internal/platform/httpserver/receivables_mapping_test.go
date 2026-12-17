package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// unmappedReceivables leaves AR_TRADE and PPN_OUT to be mapped by the test.
var unmappedReceivables = apptest.Unmapped(finance.AccountMappingARTrade, finance.AccountMappingPPNOut)

// postSalesInvoiceEntry writes a Journal Entry the way a posted Sales Invoice will: Piutang
// Usaha debited, revenue credited.
func postSalesInvoiceEntry(t *testing.T, w world) {
	t.Helper()
	ctx := context.Background()
	ledger := w.Finance
	err := pgx.BeginFunc(ctx, w.Pool, func(tx pgx.Tx) error {
		_, err := ledger.PostJournal(ctx, tx, finance.PostJournalRequest{
			JournalRequest: finance.JournalRequest{
				Date: time.Date(2026, time.March, 10, 0, 0, 0, 0, time.UTC), CurrencyCode: "IDR", ExchangeRate: decimal.NewFromInt(1),
				Lines: []finance.JournalRequestLine{
					{AccountID: uuid.MustParse(w.receivables.ID), Side: finance.JournalSideDebit, AmountTx: decimal.NewFromInt(1000)},
					{AccountID: uuid.MustParse(w.revenue.ID), Side: finance.JournalSideCredit, AmountTx: decimal.NewFromInt(1000)},
				},
			},
			SourceType: sales.JournalSourceSalesInvoice, SourceID: uuid.New(), SourceNumber: "INV/2026/03/0001",
			Description: "Faktur Penjualan", By: w.By(),
		})
		return err
	})
	if err != nil {
		t.Fatalf("post a sales invoice entry: %v", err)
	}
}

func TestReceivablesAndOutputVATMapOnlyToCostCenterFreeAkunDetailOfTheirType(t *testing.T) {
	w := newWorld(t, unmappedReceivables)
	srv := w.srv
	admin := w.admin
	branchReceivables := createAccount(t, srv.URL, admin, map[string]any{"code": "1202", "name": "Piutang Cabang", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES", "is_cost_center_required": true})
	assets := createAccount(t, srv.URL, admin, map[string]any{"code": "1000", "name": "Aset", "account_type": "ASSET", "is_postable": false})
	createAccount(t, srv.URL, admin, map[string]any{"code": "1203", "name": "Piutang Usaha Ekspor", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES"})
	createAccount(t, srv.URL, admin, map[string]any{"code": "2102", "name": "PPN Keluaran Lain", "account_type": "LIABILITY", "is_postable": true, "report_line": "TAXES_PAYABLE"})

	mappings := listAccountMappings(t, srv.URL, admin)
	if got := refCodes(mappingOf(t, mappings, "AR_TRADE").Candidates); got != "1101 1201 1203 " {
		t.Errorf("AR_TRADE candidates = %q, want active Aset leaves without a required Cost Center", got)
	}
	if got := refCodes(mappingOf(t, mappings, "PPN_OUT").Candidates); got != "2101 2102 " {
		t.Errorf("PPN_OUT candidates = %q, want 2101 2102", got)
	}

	refused := []struct{ name, code, id string }{
		{"AR_TRADE to a Liabilitas", "AR_TRADE", w.outputVAT.ID},
		{"AR_TRADE to an Account requiring a Cost Center", "AR_TRADE", branchReceivables.ID},
		{"AR_TRADE to an Akun Header", "AR_TRADE", assets.ID},
		{"PPN_OUT to an Aset", "PPN_OUT", w.receivables.ID},
	}
	for _, tc := range refused {
		t.Run(tc.name, func(t *testing.T) {
			if got := mapAccount(t, srv.URL, admin, tc.code, tc.id, 0).invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
				t.Errorf("invalid fields = %v, want [account_id]", got)
			}
		})
	}

	for code, target := range map[string]account{"AR_TRADE": w.receivables, "PPN_OUT": w.outputVAT} {
		res := mapAccount(t, srv.URL, admin, code, target.ID, 0)
		if got := res.accountMapping(t); res.status != http.StatusOK || got.Account == nil || got.Account.ID != target.ID || got.Locked {
			t.Errorf("map %s: status %d body %s, want %s, unlocked", code, res.status, res.body, target.Code)
		}
	}
}

func TestPiutangUsahaStartsOnAnAccountWithoutLinesAndLocksOnceItHasSome(t *testing.T) {
	w := newWorld(t, unmappedReceivables)
	srv := w.srv
	admin := w.admin
	otherReceivables := createAccount(t, srv.URL, admin, map[string]any{"code": "1203", "name": "Piutang Usaha Ekspor", "account_type": "ASSET", "is_postable": true, "report_line": "TRADE_RECEIVABLES"})
	otherOutputVAT := createAccount(t, srv.URL, admin, map[string]any{"code": "2102", "name": "PPN Keluaran Lain", "account_type": "LIABILITY", "is_postable": true, "report_line": "TAXES_PAYABLE"})
	submitted := submittedDraft(t, srv.URL, admin, w, "2026-03-05")
	manualJournals.mustTransition(t, srv.URL, admin, "post", submitted.ID, submitted.Version)

	// 1101 Kas already has lines from a Manual Journal, so it cannot become the control account.
	first := mapAccount(t, srv.URL, admin, "AR_TRADE", w.cash.ID, 0)
	if got := first.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Fatalf("map AR_TRADE to an Account with lines: invalid fields %v, want [account_id]; body %s", got, first.body)
	}
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map AR_TRADE to 1201: status %d body %s", res.status, res.body)
	}
	// While 1201 has no lines the mapping still moves.
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", otherReceivables.ID, 1); res.status != http.StatusOK {
		t.Fatalf("move AR_TRADE to 1203: status %d body %s", res.status, res.body)
	}
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 2); res.status != http.StatusOK {
		t.Fatalf("move AR_TRADE back to 1201: status %d body %s", res.status, res.body)
	}

	postSalesInvoiceEntry(t, w)
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); !got.Locked {
		t.Errorf("AR_TRADE after a sales invoice = %+v, want locked", got)
	}
	locked := mapAccount(t, srv.URL, admin, "AR_TRADE", otherReceivables.ID, 3)
	if locked.status != http.StatusConflict || locked.problemCode(t) != "ACCOUNT_MAPPING_LOCKED" {
		t.Errorf("move a locked AR_TRADE: status %d body %s, want 409 ACCOUNT_MAPPING_LOCKED", locked.status, locked.body)
	}

	// PPN Keluaran is settled by Manual Journal, so its mapping moves even after lines.
	if res := mapAccount(t, srv.URL, admin, "PPN_OUT", w.outputVAT.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map PPN_OUT: status %d body %s", res.status, res.body)
	}
	settlement := decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-20", "Setor PPN",
		line(w.outputVAT, "DEBIT", "10"), line(w.cash, "CREDIT", "10"))))
	manualJournals.mustSubmitAndPost(t, srv.URL, admin, settlement.ID, settlement.Version)
	if res := mapAccount(t, srv.URL, admin, "PPN_OUT", otherOutputVAT.ID, 1); res.status != http.StatusOK {
		t.Errorf("move PPN_OUT after lines: status %d body %s, want 200", res.status, res.body)
	}
}

func TestAManualJournalCannotTouchPiutangUsaha(t *testing.T) {
	w := newWorld(t, unmappedReceivables)
	srv := w.srv
	admin := w.admin
	collection := func() manualJournal {
		return decodeInto[manualJournal](t, manualJournals.mustCreate(t, srv.URL, admin, journalBody("2026-03-15", "Pelunasan",
			line(w.cash, "DEBIT", "10"), line(w.receivables, "CREDIT", "10"))))
	}
	// Submitted while 1201 was still an ordinary Account.
	first := collection()
	early := decodeInto[submittedJournal](t, manualJournals.mustTransition(t, srv.URL, admin, "submit", first.ID, first.Version)).manualJournal
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map AR_TRADE: status %d body %s", res.status, res.body)
	}

	second := collection()
	submit := manualJournals.transition(t, srv.URL, admin, "submit", second.ID, second.Version).postingProblem(t)
	if submit.code != "CONTROL_ACCOUNT" || !slices.Equal(submit.fields, []string{"lines.1.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("submit = %+v, want CONTROL_ACCOUNT on lines.1.account_id", submit)
	}
	post := manualJournals.transition(t, srv.URL, admin, "post", early.ID, early.Version).postingProblem(t)
	if post.code != "CONTROL_ACCOUNT" || !slices.Equal(post.fields, []string{"lines.1.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("post = %+v, want CONTROL_ACCOUNT on lines.1.account_id", post)
	}
}

func TestTheMappedReceivablesAndOutputVATAccountsCannotBecomeUnfit(t *testing.T) {
	w := newWorld(t, unmappedReceivables)
	srv := w.srv
	admin := w.admin
	for code, target := range map[string]account{"AR_TRADE": w.receivables, "PPN_OUT": w.outputVAT} {
		if res := mapAccount(t, srv.URL, admin, code, target.ID, 0); res.status != http.StatusOK {
			t.Fatalf("map %s: status %d body %s", code, res.status, res.body)
		}
	}

	cases := []struct {
		name   string
		target account
		change func(map[string]any)
	}{
		{"Piutang Usaha deactivated", w.receivables, func(b map[string]any) { b["is_active"] = false }},
		{"Piutang Usaha needing a Cost Center", w.receivables, func(b map[string]any) { b["is_cost_center_required"] = true }},
		{"Piutang Usaha turned Liabilitas", w.receivables, func(b map[string]any) {
			b["account_type"], b["report_line"] = "LIABILITY", "OTHER_PAYABLES"
		}},
		{"PPN Keluaran needing a Cost Center", w.outputVAT, func(b map[string]any) { b["is_cost_center_required"] = true }},
		{"PPN Keluaran deactivated", w.outputVAT, func(b map[string]any) { b["is_active"] = false }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			body := changeOf(tc.target)
			tc.change(body)
			res := updateAccount(t, srv.URL, admin, tc.target.ID, body)
			if res.status != http.StatusConflict || res.problemCode(t) != "ACCOUNT_MAPPED" {
				t.Errorf("status %d body %s, want 409 ACCOUNT_MAPPED", res.status, res.body)
			}
		})
	}
}
