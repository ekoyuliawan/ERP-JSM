// These tests exercise Kas Keluar's own business rules (what a line, a Cash Account or a period
// demands of it) with literal, document-specific amounts and Indonesian wording; that is what
// makes them readable as a spec. documents_test.go's documentKinds table already shares the
// generic, domain-free shape every Source Document has (trail fields, create/submit/post/void);
// that is the level at which this codebase shares document tests (see also Kas Masuk's own
// cash_receipt_test.go, which mirrors this file for the same reason, one rule at a time).
//
//nolint:dupl // mirrors cash_receipt_test.go structurally; see the comment above for why.
package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

const cashDisbursements documentClient = "/api/v1/cash-disbursements"

type cashDisbursementLine struct {
	LineNo      int         `json:"line_no"`
	Account     ref         `json:"account"`
	Description string      `json:"description"`
	Side        string      `json:"side"`
	Amount      string      `json:"amount"`
	CostCenter  *costCenter `json:"cost_center"`
}

type cashDisbursement struct {
	ID           string                 `json:"id"`
	DraftCode    string                 `json:"draft_code"`
	Number       *string                `json:"number"`
	Status       string                 `json:"status"`
	CashAccount  ref                    `json:"cash_account"`
	DocumentDate string                 `json:"document_date"`
	Payee        string                 `json:"payee"`
	Reference    string                 `json:"reference"`
	Notes        string                 `json:"notes"`
	Currency     currency               `json:"currency"`
	ExchangeRate string                 `json:"exchange_rate"`
	Lines        []cashDisbursementLine `json:"lines"`
	NetTotal     string                 `json:"net_total"`
	Version      int                    `json:"version"`
	Trail        documentTrail          `json:"trail"`
}

// disbursementBody is a Kas Keluar from the Cash Account c paid to payee.
func disbursementBody(c cashAccount, date, payee string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"cash_account_id": c.ID, "document_date": date, "payee": payee, "lines": lines}
}

// disbursementLine is a row of a Kas Keluar on a, on side, with its description.
func disbursementLine(a account, side, amount, description string) map[string]any {
	return map[string]any{"account_id": a.ID, "side": side, "amount": amount, "description": description}
}

func TestACashDisbursementRunsItsCycleAndPostsItsNetTotalOutOfTheCashAccountNumberedPerCashAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAccount := w.createBankAsset(t, "1102", "Bank Mandiri")
	mandiri := createCashAccount(t, w.served, bca("MDR", mandiriAccount))

	rent := withCostCenter(disbursementLine(w.rent, "DEBIT", "1500000", "Sewa Maret"), w.bpo)
	// A refund the landlord gives back is a line against the grain: Kredit on a Kas Keluar.
	refund := disbursementLine(w.salaries, "CREDIT", "200000", "Potongan sewa")
	body := disbursementBody(bank, "2026-03-31", "PT Sewa Gedung", rent, refund)
	body["reference"] = "CEK-0042"
	body["notes"] = "Sewa kantor Maret"
	draft := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin, body))

	if draft.Status != "DRAFT" || draft.Number != nil || draft.NetTotal != "1300000" || draft.CashAccount.Code != "BCA" ||
		draft.Payee != "PT Sewa Gedung" || draft.Reference != "CEK-0042" || draft.Currency.Code != "IDR" || draft.ExchangeRate != "1" {
		t.Errorf("draft = %+v, want a DRAFT without a number, net total 1300000 on BCA, in IDR at 1", draft)
	}

	posted := decodeInto[cashDisbursement](t, cashDisbursements.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != "BKK/BCA/2026/03/0001" || posted.NetTotal != "1300000" {
		t.Errorf("posted = %s %s net %s, want POSTED as BKK/BCA/2026/03/0001 net 1300000", posted.Status, valueOf(posted.Number), posted.NetTotal)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted Kas Keluar has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "CASH_DISBURSEMENT" || entry.SourceNumber != "BKK/BCA/2026/03/0001" || entry.EntryDate != "2026-03-31" {
		t.Errorf("entry = %s %s on %s, want CASH_DISBURSEMENT BKK/BCA/2026/03/0001 on 2026-03-31", entry.SourceType, entry.SourceNumber, entry.EntryDate)
	}
	wantLines := "6201 DEBIT IDR@1 1500000=1500000 BPO Sewa Maret; " +
		"6101 CREDIT IDR@1 200000=200000 - Potongan sewa; " +
		"1101 CREDIT IDR@1 1300000=1300000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, wantLines)
	}

	// Each Cash Account counts its vouchers by itself, and a month starts again from 1.
	second := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(bank, "2026-03-31", "", withCostCenter(disbursementLine(w.rent, "DEBIT", "10", "Parkir"), w.bpo))))
	other := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(mandiri, "2026-03-31", "", withCostCenter(disbursementLine(w.rent, "DEBIT", "10", "Parkir"), w.bpo))))
	april := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(bank, "2026-04-01", "", withCostCenter(disbursementLine(w.rent, "DEBIT", "10", "Parkir"), w.bpo))))
	for _, c := range []struct {
		draft cashDisbursement
		want  string
	}{
		{second, "BKK/BCA/2026/03/0002"}, {other, "BKK/MDR/2026/03/0001"}, {april, "BKK/BCA/2026/04/0001"},
	} {
		got := decodeInto[cashDisbursement](t, cashDisbursements.mustSubmitAndPost(t, w.srv.URL, w.admin, c.draft.ID, c.draft.Version))
		if valueOf(got.Number) != c.want {
			t.Errorf("number of %s = %s, want %s", c.draft.CashAccount.Code, valueOf(got.Number), c.want)
		}
	}

	voided := decodeInto[cashDisbursement](t, cashDisbursements.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah input"))
	if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil || voided.Trail.ReversalJournalEntry.EntryDate != "2026-04-02" {
		t.Fatalf("voided = %s with reversal %+v, want VOIDED with a Jurnal Pembalik on 2026-04-02", voided.Status, voided.Trail.ReversalJournalEntry)
	}
	wantReversal := "6201 CREDIT IDR@1 1500000=1500000 BPO Sewa Maret; " +
		"6101 DEBIT IDR@1 200000=200000 - Potongan sewa; " +
		"1101 DEBIT IDR@1 1300000=1300000 - -; "
	if got := entryLineSummary(voided.Trail.ReversalJournalEntry.Lines); got != wantReversal {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantReversal)
	}
	if res := cashDisbursements.get(t, w.srv.URL, w.admin, draft.ID); res.status != http.StatusOK {
		t.Errorf("get after void: status %d, want 200", res.status)
	}
}

// postingMessage is what a 422 says of field, whatever code the problem carries, or "".
func (r response) postingMessage(t *testing.T, field string) string {
	t.Helper()
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(r.body, &problem); err != nil {
		t.Fatal(err)
	}
	for _, e := range problem.Errors {
		if e.Field == field {
			return e.Message
		}
	}
	return ""
}

// setCashAccountActive saves c as it is but for its status.
func setCashAccountActive(t *testing.T, s served, c cashAccount, active bool) cashAccount {
	t.Helper()
	res := updateCashAccount(t, s, s.admin, c.ID, map[string]any{
		"name": c.Name, "kind": c.Kind, "account_id": c.Account.ID, "allow_overdraft": c.AllowOverdraft, "is_active": active,
		"bank_name": c.BankName, "account_number": c.AccountNumber, "account_holder": c.AccountHolder, "version": c.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("set cash account %s active=%v: status %d body %s", c.Code, active, res.status, res.body)
	}
	return res.cashAccount(t)
}

func TestACashDisbursementIsRefusedAtSubmitForWhatItsRulesDemandAllAtOnce(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	createCashAccount(t, w.served, bca("MDR", mandiriAsset))
	closed := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
	setCashAccountActive(t, w.served, closed, false)
	rent := func() map[string]any { return withCostCenter(disbursementLine(w.rent, "DEBIT", "100", "Sewa"), w.bpo) }

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
		message    [2]string // field, text its message must hold
	}{
		{"no lines", disbursementBody(bank, "2026-03-15", ""), []string{"net_total "}, [2]string{"net_total", "lebih dari 0"}},
		{
			"lines netting to zero", disbursementBody(bank, "2026-03-15", "", rent(), disbursementLine(w.salaries, "CREDIT", "100", "")),
			[]string{"net_total "},
			[2]string{"net_total", "lebih dari 0"},
		},
		{
			"lines netting below zero", disbursementBody(bank, "2026-03-15", "", rent(), disbursementLine(w.salaries, "CREDIT", "150", "")),
			[]string{"net_total "},
			[2]string{"net_total", "lebih dari 0"},
		},
		{
			"a control account", disbursementBody(bank, "2026-03-15", "", rent(), disbursementLine(w.receivables, "DEBIT", "5", "")),
			[]string{"lines.1.account_id CONTROL_ACCOUNT"},
			[2]string{"lines.1.account_id", "1201"},
		},
		{
			"the Account of the Cash Account itself", disbursementBody(bank, "2026-03-15", "", rent(), disbursementLine(w.cash, "DEBIT", "5", "")),
			[]string{"lines.1.account_id "},
			[2]string{"lines.1.account_id", "Transfer Kas/Bank"},
		},
		{
			"the Account of another Cash Account", disbursementBody(bank, "2026-03-15", "", rent(), disbursementLine(mandiriAsset, "DEBIT", "5", "")),
			[]string{"lines.1.account_id "},
			[2]string{"lines.1.account_id", "MDR"},
		},
		{
			"a Cost Center left out where the Account requires one", disbursementBody(bank, "2026-03-15", "", disbursementLine(w.rent, "DEBIT", "100", "")),
			[]string{"lines.0.cost_center_id DIMENSION_REQUIRED"},
			[2]string{"lines.0.cost_center_id", "Pusat Biaya"},
		},
		{
			"an inactive Cash Account", disbursementBody(closed, "2026-03-15", "", rent()),
			[]string{"cash_account_id "},
			[2]string{"cash_account_id", "KAS"},
		},
		{
			"every rule at once", disbursementBody(closed, "2026-03-15", "", disbursementLine(w.rent, "DEBIT", "100", ""), disbursementLine(w.receivables, "CREDIT", "200", "")),
			[]string{"cash_account_id ", "net_total ", "lines.1.account_id CONTROL_ACCOUNT", "lines.0.cost_center_id DIMENSION_REQUIRED"},
			[2]string{"net_total", "lebih dari 0"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin, tc.body))
			res := cashDisbursements.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

			got := res.postingProblem(t).fields
			slices.Sort(got)
			want := slices.Clone(tc.wantFields)
			slices.Sort(want)
			if !slices.Equal(got, want) {
				t.Errorf("fields = %v, want %v; body %s", got, want, res.body)
			}
			if message := res.postingMessage(t, tc.message[0]); !strings.Contains(message, tc.message[1]) {
				t.Errorf("message of %s = %q, want it to name %q", tc.message[0], message, tc.message[1])
			}
			if after := decodeInto[cashDisbursement](t, cashDisbursements.mustGet(t, w.srv.URL, w.admin, draft.ID)); after.Status != "DRAFT" || after.Version != draft.Version {
				t.Errorf("after the refused submit: %s v%d, want the DRAFT unchanged at v%d", after.Status, after.Version, draft.Version)
			}
		})
	}
}

func TestPostingARefusedCashDisbursementChecksEverythingAgainAndKeepsItSubmitted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(bank, "2026-03-15", "", withCostCenter(disbursementLine(w.rent, "DEBIT", "100", "Sewa"), w.bpo))))
	submitted := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	// What the master says changes while the document waits.
	inactive := setCashAccountActive(t, w.served, bank, false)
	res := cashDisbursements.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	if got := res.postingProblem(t).fields; !slices.Equal(got, []string{"cash_account_id "}) {
		t.Errorf("fields = %v, want [cash_account_id ]; body %s", got, res.body)
	}
	after := decodeInto[cashDisbursement](t, cashDisbursements.mustGet(t, w.srv.URL, w.admin, draft.ID))
	if after.Status != "SUBMITTED" || after.Number != nil || after.Version != submitted.Version {
		t.Errorf("after the refused post: %s %v v%d, want SUBMITTED without a number at v%d", after.Status, after.Number, after.Version, submitted.Version)
	}

	// The refusal took no number from the sequence: the post that follows is the first.
	setCashAccountActive(t, w.served, inactive, true)
	posted := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if posted.Number == nil || *posted.Number != "BKK/BCA/2026/03/0001" {
		t.Errorf("number after the refused post = %v, want BKK/BCA/2026/03/0001", posted.Number)
	}
}

func TestACashDisbursementDraftIsRefusedForWhatNoDraftMayHold(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	good := func() map[string]any { return disbursementLine(w.salaries, "DEBIT", "100", "Gaji") }
	missing := "00000000-0000-7000-8000-000000000000"

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{"nothing filled in", map[string]any{"lines": []map[string]any{}}, []string{"cash_account_id", "document_date"}},
		{"an unknown Cash Account", func() map[string]any {
			b := disbursementBody(bank, "2026-03-15", "", good())
			b["cash_account_id"] = missing
			return b
		}(), []string{"cash_account_id"}},
		{"more lines than a document may hold", disbursementBody(bank, "2026-03-15", "", slices.Repeat([]map[string]any{good()}, core.MaxDocumentLines+1)...), []string{"lines"}},
		{"too long a payee", disbursementBody(bank, "2026-03-15", strings.Repeat("a", 101), good()), []string{"payee"}},
		{
			"a line without Account, Side or amount above zero", disbursementBody(bank, "2026-03-15", "", map[string]any{"amount": "0", "side": "SIDEWAYS"}),
			[]string{"lines.0.account_id", "lines.0.amount", "lines.0.side"},
		},
		{"a negative amount", disbursementBody(bank, "2026-03-15", "", disbursementLine(w.salaries, "DEBIT", "-5", "")), []string{"lines.0.amount"}},
		{"too many decimals for the currency", disbursementBody(bank, "2026-03-15", "", disbursementLine(w.salaries, "DEBIT", "1.234567", "")), []string{"lines.0.amount"}},
		{"an unknown Account", disbursementBody(bank, "2026-03-15", "", map[string]any{"account_id": missing, "side": "DEBIT", "amount": "5"}), []string{"lines.0.account_id"}},
		{"an unknown Cost Center", disbursementBody(bank, "2026-03-15", "", map[string]any{"account_id": w.salaries.ID, "side": "DEBIT", "amount": "5", "cost_center_id": missing}), []string{"lines.0.cost_center_id"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := cashDisbursements.create(t, w.srv.URL, w.admin, tc.body)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if total := decodeInto[struct {
		Total int `json:"total"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(cashDisbursements), nil, w.admin)).Total; total != 0 {
		t.Errorf("total after the refused drafts = %d, want 0", total)
	}
}

func TestACashDisbursementDraftIsEditedAndDeletedOnlyAtItsCurrentVersionWhileDraft(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	draft := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(bank, "2026-03-15", "Toko A", disbursementLine(w.salaries, "DEBIT", "100", "Gaji"))))

	replacement := disbursementBody(kas, "2026-03-16", " Toko B ", disbursementLine(w.salaries, "DEBIT", "300", "Bonus"), disbursementLine(w.revenue, "CREDIT", "50.5", "Potongan"))
	edited := decodeInto[cashDisbursement](t, cashDisbursements.must(t, http.StatusOK, "update", cashDisbursements.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replacement)))
	if edited.CashAccount.Code != "KAS" || edited.DocumentDate != "2026-03-16" || edited.Payee != "Toko B" || len(edited.Lines) != 2 ||
		edited.NetTotal != "249.5" || edited.Version != draft.Version+1 || edited.Trail.UpdatedBy.Email != adminEmail {
		t.Errorf("edited = %+v, want everything replaced, net total 249.5 and the version moved on", edited)
	}

	// The version the editor read is stale now: nothing of the stale edit may land.
	if res := cashDisbursements.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, disbursementBody(bank, "2026-03-20", "", salariesLine(w))); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	if res := cashDisbursements.remove(t, w.srv.URL, w.admin, draft.ID, draft.Version); res.status != http.StatusConflict {
		t.Errorf("stale delete: status %d, want 409", res.status)
	}
	if got := decodeInto[cashDisbursement](t, cashDisbursements.mustGet(t, w.srv.URL, w.admin, draft.ID)); got.DocumentDate != "2026-03-16" {
		t.Errorf("after the stale writes the date = %s, want 2026-03-16", got.DocumentDate)
	}

	submitted := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, w.admin, "submit", edited.ID, edited.Version))
	if res := cashDisbursements.update(t, w.srv.URL, w.admin, submitted.ID, submitted.Version, replacement); res.status != http.StatusConflict {
		t.Errorf("update of a SUBMITTED: status %d, want 409", res.status)
	}
	if res := cashDisbursements.remove(t, w.srv.URL, w.admin, submitted.ID, submitted.Version); res.status != http.StatusConflict {
		t.Errorf("delete of a SUBMITTED: status %d, want 409", res.status)
	}

	back := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))
	if res := cashDisbursements.remove(t, w.srv.URL, w.admin, back.ID, back.Version); res.status != http.StatusNoContent {
		t.Fatalf("delete of a DRAFT: status %d body %s, want 204", res.status, res.body)
	}
	if res := cashDisbursements.get(t, w.srv.URL, w.admin, back.ID); res.status != http.StatusNotFound {
		t.Errorf("get after delete: status %d, want 404", res.status)
	}
}

// salariesLine is a line that passes every rule of a Cash Disbursement.
func salariesLine(w world) map[string]any {
	return disbursementLine(w.salaries, "DEBIT", "10", "Gaji")
}

func TestACashAccountKeepsItsAccountOnceAKasKeluarNamesIt(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	move := func(c cashAccount, to account) response {
		return updateCashAccount(t, w.served, w.admin, c.ID, map[string]any{
			"name": c.Name, "kind": c.Kind, "account_id": to.ID, "allow_overdraft": false, "is_active": true,
			"bank_name": c.BankName, "account_number": c.AccountNumber, "account_holder": c.AccountHolder, "version": c.Version,
		})
	}
	other := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1103", "Bank Lain")))
	if res := move(other, w.createBankAsset(t, "1102", "Bank Mandiri")); res.status != http.StatusOK {
		t.Fatalf("move the Account of a Cash Account no document names: status %d body %s, want 200", res.status, res.body)
	}

	cashDisbursements.mustCreate(t, w.srv.URL, w.admin, disbursementBody(bank, "2026-03-15", "", salariesLine(w)))

	// A free Account that fits: only the Kas Keluar stops the move.
	res := move(bank, w.createBankAsset(t, "1104", "Bank Cadangan"))
	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Errorf("move the Account of a Cash Account a Kas Keluar names: invalid fields = %v, want [account_id]; body %s", got, res.body)
	}
	if got := listCashAccounts(t, w.served, w.admin, "?is_active=true").Items; len(got) == 0 || got[0].Code != "BCA" || got[0].Account.ID != w.cash.ID {
		t.Errorf("Cash Accounts after the refused move = %+v, want BCA still on 1101", got)
	}
}

func TestAPeriodHeldOpenBySubmittedKasKeluarIsRefusedNamingIt(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin, disbursementBody(bank, "2026-01-20", "", salariesLine(w))))
	cashDisbursements.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	res := transitionPeriod(t, w.srv.URL, w.admin, "close", w.year.Periods[0])

	if res.status != http.StatusConflict || res.problemCode(t) != "FISCAL_PERIOD_HAS_PENDING_DOCUMENTS" {
		t.Fatalf("close January: status %d body %s, want 409 FISCAL_PERIOD_HAS_PENDING_DOCUMENTS", res.status, res.body)
	}
	var problem struct {
		Detail           string            `json:"detail"`
		PendingDocuments []pendingDocument `json:"pending_documents"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(problem.PendingDocuments, []pendingDocument{{"CASH_DISBURSEMENT", 1}}) || !strings.Contains(problem.Detail, "1 Kas Keluar") {
		t.Errorf("pending = %+v detail %q, want the Kas Keluar counted", problem.PendingDocuments, problem.Detail)
	}
}

func TestCashDisbursementsNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_disbursement.read"}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {"cash_disbursement.read", "cash_disbursement.create", "cash_disbursement.submit"}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"cash_disbursement.read", "cash_disbursement.post"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
	reviewer, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	body := disbursementBody(bank, "2026-03-15", "", salariesLine(w))

	if res := cashDisbursements.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
		t.Errorf("create with only cash_disbursement.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements), nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without cash_disbursement.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements)+"/form-options", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("form options with only cash_disbursement.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements), nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
	draft := decodeInto[cashDisbursement](t, cashDisbursements.must(t, http.StatusCreated, "create", cashDisbursements.create(t, w.srv.URL, cashier, body)))
	if res := cashDisbursements.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
		t.Errorf("submit with only cash_disbursement.post: status %d, want 403", res.status)
	}
	submitted := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
	if res := cashDisbursements.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only cash_disbursement.submit: status %d, want 403", res.status)
	}
	posted := decodeInto[cashDisbursement](t, cashDisbursements.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
	if posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.SubmittedBy == nil || posted.Trail.SubmittedBy.Email != "kasir@jsm.co.id" {
		t.Errorf("posted trail = submitted by %v, posted by %v, want the cashier then the reviewer", posted.Trail.SubmittedBy, posted.Trail.PostedBy)
	}
	if res := cashDisbursements.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusForbidden {
		t.Errorf("void with only cash_disbursement.post: status %d, want 403", res.status)
	}
	if res := cashDisbursements.void(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusOK {
		t.Errorf("void by the administrator: status %d body %s, want 200", res.status, res.body)
	}
}

func TestCashDisbursementsAreListedPerStatusDateAndCashAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	mk := func(c cashAccount, date, payee string) cashDisbursement {
		return decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin, disbursementBody(c, date, payee, salariesLine(w))))
	}
	march := mk(bank, "2026-03-05", "Maret")
	mk(bank, "2026-04-05", "April")
	mk(kas, "2026-03-20", "Kas")
	cashDisbursements.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)
	names := func(query string) string {
		res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements)+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []struct {
				Payee       string `json:"payee"`
				Number      string `json:"number"`
				CashAccount ref    `json:"cash_account"`
			} `json:"items"`
			Total int `json:"total"`
		}](t, res)
		out := ""
		for _, i := range page.Items {
			out += i.Payee + "@" + i.CashAccount.Code + ","
		}
		return out + "=" + strconv.Itoa(page.Total)
	}
	for query, want := range map[string]string{
		"":                            "April@BCA,Kas@KAS,Maret@BCA,=3",
		"?cash_account_id=" + bank.ID: "April@BCA,Maret@BCA,=2",
		"?cash_account_id=" + kas.ID:  "Kas@KAS,=1",
		"?status=POSTED":              "Maret@BCA,=1",
		"?status=DRAFT&cash_account_id=" + bank.ID: "April@BCA,=1",
		"?date_from=2026-03-10&date_to=2026-04-30": "April@BCA,Kas@KAS,=2",
	} {
		if got := names(query); got != want {
			t.Errorf("list%s = %s, want %s", query, got, want)
		}
	}
}

func TestCashDisbursementFilterOptionsOfferEveryCashAccountToAReaderOnly(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_disbursement.read"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	setCashAccountActive(t, w.served, bank, false)

	res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements)+"/filter-options", nil, loginAs(t, w.srv.URL, "pembaca@jsm.co.id"))
	if res.status != http.StatusOK {
		t.Fatalf("filter options with cash_disbursement.read: status %d body %s, want 200", res.status, res.body)
	}
	options := decodeInto[struct {
		CashAccounts []struct {
			Code     string `json:"code"`
			IsActive bool   `json:"is_active"`
		} `json:"cash_accounts"`
	}](t, res)
	got := ""
	for _, c := range options.CashAccounts {
		got += c.Code + strconv.FormatBool(c.IsActive) + ","
	}
	if got != "BCAfalse,KAStrue," {
		t.Errorf("cash accounts = %s, want the inactive BCA and the active KAS, by code", got)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashDisbursements)+"/filter-options", nil, loginAs(t, w.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("filter options without cash_disbursement.read: status %d, want 403", res.status)
	}
}
