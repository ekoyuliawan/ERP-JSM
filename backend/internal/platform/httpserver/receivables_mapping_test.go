package httpserver_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

// receivablesWorld is the Manual Journal world plus the Accounts Piutang Usaha and PPN
// Keluaran may and may not be mapped to.
type receivablesWorld struct {
	journalWorld
	// receivables is 1201 Piutang Usaha; branchReceivables (1202) requires a Cost Center.
	receivables, otherReceivables, branchReceivables account
	// outputVAT is 2101 PPN Keluaran; otherOutputVAT (2102) a second one.
	outputVAT, otherOutputVAT account
}

func newReceivablesWorld(t *testing.T, baseURL string, cookie *http.Cookie) receivablesWorld {
	t.Helper()
	w := newJournalWorld(t, baseURL, cookie)
	leaf := func(code, name, accountType, line string, costCenterRequired bool) account {
		return createAccount(t, baseURL, cookie, map[string]any{
			"code": code, "name": name, "account_type": accountType, "is_postable": true,
			"report_line": line, "is_cost_center_required": costCenterRequired,
		})
	}
	return receivablesWorld{
		journalWorld:      w,
		receivables:       leaf("1201", "Piutang Usaha", "ASSET", "TRADE_RECEIVABLES", false),
		otherReceivables:  leaf("1203", "Piutang Usaha Ekspor", "ASSET", "TRADE_RECEIVABLES", false),
		branchReceivables: leaf("1202", "Piutang Cabang", "ASSET", "TRADE_RECEIVABLES", true),
		outputVAT:         leaf("2101", "PPN Keluaran", "LIABILITY", "TAXES_PAYABLE", false),
		otherOutputVAT:    leaf("2102", "PPN Keluaran Lain", "LIABILITY", "TAXES_PAYABLE", false),
	}
}

// postSalesInvoiceEntry writes a Journal Entry the way a posted Sales Invoice will: Piutang
// Usaha debited, revenue credited.
func postSalesInvoiceEntry(t *testing.T, pool *pgxpool.Pool, w receivablesWorld) {
	t.Helper()
	ctx := context.Background()
	var by uuid.UUID
	if err := pool.QueryRow(ctx, "SELECT id FROM core_users WHERE email = $1", adminEmail).Scan(&by); err != nil {
		t.Fatalf("find the administrator: %v", err)
	}
	modules, err := app.New(pool, time.Now)
	if err != nil {
		t.Fatalf("assemble modules: %v", err)
	}
	ledger := modules.Finance
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		_, err := ledger.PostJournal(ctx, tx, finance.PostJournalRequest{
			JournalRequest: finance.JournalRequest{
				Date: time.Date(2026, time.March, 10, 0, 0, 0, 0, time.UTC), CurrencyCode: "IDR", ExchangeRate: decimal.NewFromInt(1),
				Lines: []finance.JournalRequestLine{
					{AccountID: uuid.MustParse(w.receivables.ID), Side: finance.JournalSideDebit, AmountTx: decimal.NewFromInt(1000)},
					{AccountID: uuid.MustParse(w.revenue.ID), Side: finance.JournalSideCredit, AmountTx: decimal.NewFromInt(1000)},
				},
			},
			SourceType: sales.JournalSourceSalesInvoice, SourceID: uuid.New(), SourceNumber: "INV/2026/03/0001",
			Description: "Faktur Penjualan", By: by,
		})
		return err
	})
	if err != nil {
		t.Fatalf("post a sales invoice entry: %v", err)
	}
}

func TestReceivablesAndOutputVATMapOnlyToCostCenterFreeAkunDetailOfTheirType(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newReceivablesWorld(t, srv.URL, admin)

	mappings := listAccountMappings(t, srv.URL, admin)
	if got := refCodes(mappingOf(t, mappings, "AR_TRADE").Candidates); got != "1101 1201 1203 " {
		t.Errorf("AR_TRADE candidates = %q, want active Aset leaves without a required Cost Center", got)
	}
	if got := refCodes(mappingOf(t, mappings, "PPN_OUT").Candidates); got != "2101 2102 " {
		t.Errorf("PPN_OUT candidates = %q, want 2101 2102", got)
	}

	refused := []struct{ name, code, id string }{
		{"AR_TRADE to a Liabilitas", "AR_TRADE", w.outputVAT.ID},
		{"AR_TRADE to an Account requiring a Cost Center", "AR_TRADE", w.branchReceivables.ID},
		{"AR_TRADE to an Akun Header", "AR_TRADE", w.assets.ID},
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
	pool := provisionedInstance(t)
	srv := newServer(t, pool)
	admin := login(t, srv.URL)
	w := newReceivablesWorld(t, srv.URL, admin)
	mustPostJournal(t, srv.URL, admin, submittedDraft(t, srv.URL, admin, w.journalWorld, "2026-03-05"))

	// 1101 Kas already has lines from a Manual Journal, so it cannot become the control account.
	first := mapAccount(t, srv.URL, admin, "AR_TRADE", w.cash.ID, 0)
	if got := first.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Fatalf("map AR_TRADE to an Account with lines: invalid fields %v, want [account_id]; body %s", got, first.body)
	}
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map AR_TRADE to 1201: status %d body %s", res.status, res.body)
	}
	// While 1201 has no lines the mapping still moves.
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.otherReceivables.ID, 1); res.status != http.StatusOK {
		t.Fatalf("move AR_TRADE to 1203: status %d body %s", res.status, res.body)
	}
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 2); res.status != http.StatusOK {
		t.Fatalf("move AR_TRADE back to 1201: status %d body %s", res.status, res.body)
	}

	postSalesInvoiceEntry(t, pool, w)
	if got := mappingOf(t, listAccountMappings(t, srv.URL, admin), "AR_TRADE"); !got.Locked {
		t.Errorf("AR_TRADE after a sales invoice = %+v, want locked", got)
	}
	locked := mapAccount(t, srv.URL, admin, "AR_TRADE", w.otherReceivables.ID, 3)
	if locked.status != http.StatusConflict || locked.problemCode(t) != "ACCOUNT_MAPPING_LOCKED" {
		t.Errorf("move a locked AR_TRADE: status %d body %s, want 409 ACCOUNT_MAPPING_LOCKED", locked.status, locked.body)
	}

	// PPN Keluaran is settled by Manual Journal, so its mapping moves even after lines.
	if res := mapAccount(t, srv.URL, admin, "PPN_OUT", w.outputVAT.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map PPN_OUT: status %d body %s", res.status, res.body)
	}
	settlement := createManualJournal(t, srv.URL, admin, journalBody("2026-03-20", "Setor PPN",
		line(w.outputVAT, "DEBIT", "10"), line(w.cash, "CREDIT", "10")))
	mustPostJournal(t, srv.URL, admin, mustTransitionJournal(t, srv.URL, admin, "submit", settlement).manualJournal)
	if res := mapAccount(t, srv.URL, admin, "PPN_OUT", w.otherOutputVAT.ID, 1); res.status != http.StatusOK {
		t.Errorf("move PPN_OUT after lines: status %d body %s, want 200", res.status, res.body)
	}
}

func TestAManualJournalCannotTouchPiutangUsaha(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newReceivablesWorld(t, srv.URL, admin)
	collection := func() manualJournal {
		return createManualJournal(t, srv.URL, admin, journalBody("2026-03-15", "Pelunasan",
			line(w.cash, "DEBIT", "10"), line(w.receivables, "CREDIT", "10")))
	}
	// Submitted while 1201 was still an ordinary Account.
	early := mustTransitionJournal(t, srv.URL, admin, "submit", collection()).manualJournal
	if res := mapAccount(t, srv.URL, admin, "AR_TRADE", w.receivables.ID, 0); res.status != http.StatusOK {
		t.Fatalf("map AR_TRADE: status %d body %s", res.status, res.body)
	}

	submit := transitionJournal(t, srv.URL, admin, "submit", collection()).postingProblem(t)
	if submit.code != "CONTROL_ACCOUNT" || !slices.Equal(submit.fields, []string{"lines.1.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("submit = %+v, want CONTROL_ACCOUNT on lines.1.account_id", submit)
	}
	post := transitionJournal(t, srv.URL, admin, "post", early).postingProblem(t)
	if post.code != "CONTROL_ACCOUNT" || !slices.Equal(post.fields, []string{"lines.1.account_id CONTROL_ACCOUNT"}) {
		t.Errorf("post = %+v, want CONTROL_ACCOUNT on lines.1.account_id", post)
	}
}

func TestTheMappedReceivablesAndOutputVATAccountsCannotBecomeUnfit(t *testing.T) {
	srv := newServer(t, provisionedInstance(t))
	admin := login(t, srv.URL)
	w := newReceivablesWorld(t, srv.URL, admin)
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
