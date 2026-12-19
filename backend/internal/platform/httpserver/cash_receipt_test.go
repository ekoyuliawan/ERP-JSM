// These tests exercise Kas Masuk's own business rules (what a line, a Cash Account or a period
// demands of it) with literal, document-specific amounts and Indonesian wording; that is what
// makes them readable as a spec. documents_test.go's documentKinds table already shares the
// generic, domain-free shape every Source Document has (trail fields, create/submit/post/void);
// that is the level at which this codebase shares document tests (see also Kas Keluar's own
// cash_disbursement_test.go, which this file mirrors for the same reason, one rule at a time).
//
//nolint:dupl // mirrors cash_disbursement_test.go structurally; see the comment above for why.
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

const cashReceipts documentClient = "/api/v1/cash-receipts"

type cashReceiptLine struct {
	LineNo      int         `json:"line_no"`
	Account     ref         `json:"account"`
	Description string      `json:"description"`
	Side        string      `json:"side"`
	Amount      string      `json:"amount"`
	CostCenter  *costCenter `json:"cost_center"`
}

type cashReceipt struct {
	ID           string            `json:"id"`
	DraftCode    string            `json:"draft_code"`
	Number       *string           `json:"number"`
	Status       string            `json:"status"`
	CashAccount  ref               `json:"cash_account"`
	DocumentDate string            `json:"document_date"`
	Payer        string            `json:"payer"`
	Reference    string            `json:"reference"`
	Notes        string            `json:"notes"`
	Currency     currency          `json:"currency"`
	ExchangeRate string            `json:"exchange_rate"`
	Lines        []cashReceiptLine `json:"lines"`
	NetTotal     string            `json:"net_total"`
	Version      int               `json:"version"`
	Trail        documentTrail     `json:"trail"`
}

// receiptBody is a Kas Masuk into the Cash Account c from payer.
func receiptBody(c cashAccount, date, payer string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"cash_account_id": c.ID, "document_date": date, "payer": payer, "lines": lines}
}

// receiptLine is a row of a Kas Masuk on a, on side, with its description.
func receiptLine(a account, side, amount, description string) map[string]any {
	return map[string]any{"account_id": a.ID, "side": side, "amount": amount, "description": description}
}

// revenueLine is a line that passes every rule of a Cash Receipt.
func revenueLine(w world) map[string]any {
	return receiptLine(w.revenue, "CREDIT", "10", "Jasa")
}

// A Cash Account counts its Kas Masuk vouchers apart from its Kas Keluar ones: each document type
// has its own sequence on the account, so both start at 0001 in the same month.
func TestAKasMasukAndAKasKeluarOnTheSameCashAccountAreNumberedApart(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))

	disbursement := decodeInto[cashDisbursement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		disbursementBody(bank, "2026-03-10", "", withCostCenter(salariesLine(w), w.bpo))))
	receipt := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(bank, "2026-03-10", "", withCostCenter(revenueLine(w), w.bpo))))

	paidOut := decodeInto[cashDisbursement](t, cashDisbursements.mustSubmitAndPost(t, w.srv.URL, w.admin, disbursement.ID, disbursement.Version))
	paidIn := decodeInto[cashReceipt](t, cashReceipts.mustSubmitAndPost(t, w.srv.URL, w.admin, receipt.ID, receipt.Version))
	if valueOf(paidOut.Number) != "BKK/BCA/2026/03/0001" || valueOf(paidIn.Number) != "BKM/BCA/2026/03/0001" {
		t.Errorf("numbers = %s and %s, want BKK/BCA/2026/03/0001 beside BKM/BCA/2026/03/0001",
			valueOf(paidOut.Number), valueOf(paidIn.Number))
	}
}

func TestACashReceiptRunsItsCycleAndPostsItsNetTotalIntoTheCashAccountNumberedPerCashAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAccount := w.createBankAsset(t, "1102", "Bank Mandiri")
	mandiri := createCashAccount(t, w.served, bca("MDR", mandiriAccount))

	jasaGiro := withCostCenter(receiptLine(w.revenue, "CREDIT", "250000", "Jasa giro"), w.bpo)
	// The bank's own withholding on a jasa giro is a line against the grain: Debit on a Kas Masuk.
	tax := receiptLine(w.salaries, "DEBIT", "50000", "Pajak jasa giro")
	body := receiptBody(bank, "2026-03-31", "Bank BCA", jasaGiro, tax)
	body["reference"] = "REK-0042"
	body["notes"] = "Jasa giro Maret"
	draft := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin, body))

	if draft.Status != "DRAFT" || draft.Number != nil || draft.NetTotal != "200000" || draft.CashAccount.Code != "BCA" ||
		draft.Payer != "Bank BCA" || draft.Reference != "REK-0042" || draft.Currency.Code != "IDR" || draft.ExchangeRate != "1" {
		t.Errorf("draft = %+v, want a DRAFT without a number, net total 200000 on BCA, in IDR at 1", draft)
	}

	posted := decodeInto[cashReceipt](t, cashReceipts.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != "BKM/BCA/2026/03/0001" || posted.NetTotal != "200000" {
		t.Errorf("posted = %s %s net %s, want POSTED as BKM/BCA/2026/03/0001 net 200000", posted.Status, valueOf(posted.Number), posted.NetTotal)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted Kas Masuk has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "CASH_RECEIPT" || entry.SourceNumber != "BKM/BCA/2026/03/0001" || entry.EntryDate != "2026-03-31" {
		t.Errorf("entry = %s %s on %s, want CASH_RECEIPT BKM/BCA/2026/03/0001 on 2026-03-31", entry.SourceType, entry.SourceNumber, entry.EntryDate)
	}
	wantLines := "4101 CREDIT IDR@1 250000=250000 BPO Jasa giro; " +
		"6101 DEBIT IDR@1 50000=50000 - Pajak jasa giro; " +
		"1101 DEBIT IDR@1 200000=200000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, wantLines)
	}

	// Each Cash Account counts its vouchers by itself, and a month starts again from 1.
	second := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(bank, "2026-03-31", "", withCostCenter(receiptLine(w.revenue, "CREDIT", "10", "Jasa"), w.bpo))))
	other := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(mandiri, "2026-03-31", "", withCostCenter(receiptLine(w.revenue, "CREDIT", "10", "Jasa"), w.bpo))))
	april := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(bank, "2026-04-01", "", withCostCenter(receiptLine(w.revenue, "CREDIT", "10", "Jasa"), w.bpo))))
	for _, c := range []struct {
		draft cashReceipt
		want  string
	}{
		{second, "BKM/BCA/2026/03/0002"}, {other, "BKM/MDR/2026/03/0001"}, {april, "BKM/BCA/2026/04/0001"},
	} {
		got := decodeInto[cashReceipt](t, cashReceipts.mustSubmitAndPost(t, w.srv.URL, w.admin, c.draft.ID, c.draft.Version))
		if valueOf(got.Number) != c.want {
			t.Errorf("number of %s = %s, want %s", c.draft.CashAccount.Code, valueOf(got.Number), c.want)
		}
	}

	voided := decodeInto[cashReceipt](t, cashReceipts.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah input"))
	if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil || voided.Trail.ReversalJournalEntry.EntryDate != "2026-04-02" {
		t.Fatalf("voided = %s with reversal %+v, want VOIDED with a Jurnal Pembalik on 2026-04-02", voided.Status, voided.Trail.ReversalJournalEntry)
	}
	wantReversal := "4101 DEBIT IDR@1 250000=250000 BPO Jasa giro; " +
		"6101 CREDIT IDR@1 50000=50000 - Pajak jasa giro; " +
		"1101 CREDIT IDR@1 200000=200000 - -; "
	if got := entryLineSummary(voided.Trail.ReversalJournalEntry.Lines); got != wantReversal {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantReversal)
	}
	if res := cashReceipts.get(t, w.srv.URL, w.admin, draft.ID); res.status != http.StatusOK {
		t.Errorf("get after void: status %d, want 200", res.status)
	}
}

func TestACashReceiptIsRefusedAtSubmitForWhatItsRulesDemandAllAtOnce(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	createCashAccount(t, w.served, bca("MDR", mandiriAsset))
	closed := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
	setCashAccountActive(t, w.served, closed, false)
	jasa := func() map[string]any { return withCostCenter(receiptLine(w.rent, "CREDIT", "100", "Jasa"), w.bpo) }

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
		message    [2]string // field, text its message must hold
	}{
		{"no lines", receiptBody(bank, "2026-03-15", ""), []string{"net_total "}, [2]string{"net_total", "lebih dari 0"}},
		{
			"lines netting to zero", receiptBody(bank, "2026-03-15", "", jasa(), receiptLine(w.salaries, "DEBIT", "100", "")),
			[]string{"net_total "},
			[2]string{"net_total", "lebih dari 0"},
		},
		{
			"lines netting below zero", receiptBody(bank, "2026-03-15", "", jasa(), receiptLine(w.salaries, "DEBIT", "150", "")),
			[]string{"net_total "},
			[2]string{"net_total", "lebih dari 0"},
		},
		{
			"a control account", receiptBody(bank, "2026-03-15", "", jasa(), receiptLine(w.receivables, "CREDIT", "5", "")),
			[]string{"lines.1.account_id CONTROL_ACCOUNT"},
			[2]string{"lines.1.account_id", "1201"},
		},
		{
			"the Account of the Cash Account itself", receiptBody(bank, "2026-03-15", "", jasa(), receiptLine(w.cash, "CREDIT", "5", "")),
			[]string{"lines.1.account_id "},
			[2]string{"lines.1.account_id", "Transfer Kas/Bank"},
		},
		{
			"the Account of another Cash Account", receiptBody(bank, "2026-03-15", "", jasa(), receiptLine(mandiriAsset, "CREDIT", "5", "")),
			[]string{"lines.1.account_id "},
			[2]string{"lines.1.account_id", "MDR"},
		},
		{
			"a Cost Center left out where the Account requires one", receiptBody(bank, "2026-03-15", "", receiptLine(w.rent, "CREDIT", "100", "")),
			[]string{"lines.0.cost_center_id DIMENSION_REQUIRED"},
			[2]string{"lines.0.cost_center_id", "Pusat Biaya"},
		},
		{
			"an inactive Cash Account", receiptBody(closed, "2026-03-15", "", jasa()),
			[]string{"cash_account_id "},
			[2]string{"cash_account_id", "KAS"},
		},
		{
			"every rule at once", receiptBody(closed, "2026-03-15", "", receiptLine(w.rent, "CREDIT", "100", ""), receiptLine(w.receivables, "DEBIT", "200", "")),
			[]string{"cash_account_id ", "net_total ", "lines.1.account_id CONTROL_ACCOUNT", "lines.0.cost_center_id DIMENSION_REQUIRED"},
			[2]string{"net_total", "lebih dari 0"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin, tc.body))
			res := cashReceipts.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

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
			if after := decodeInto[cashReceipt](t, cashReceipts.mustGet(t, w.srv.URL, w.admin, draft.ID)); after.Status != "DRAFT" || after.Version != draft.Version {
				t.Errorf("after the refused submit: %s v%d, want the DRAFT unchanged at v%d", after.Status, after.Version, draft.Version)
			}
		})
	}
}

func TestPostingARefusedCashReceiptChecksEverythingAgainAndKeepsItSubmitted(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(bank, "2026-03-15", "", withCostCenter(receiptLine(w.rent, "CREDIT", "100", "Jasa"), w.bpo))))
	submitted := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	// What the master says changes while the document waits.
	inactive := setCashAccountActive(t, w.served, bank, false)
	res := cashReceipts.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	if got := res.postingProblem(t).fields; !slices.Equal(got, []string{"cash_account_id "}) {
		t.Errorf("fields = %v, want [cash_account_id ]; body %s", got, res.body)
	}
	after := decodeInto[cashReceipt](t, cashReceipts.mustGet(t, w.srv.URL, w.admin, draft.ID))
	if after.Status != "SUBMITTED" || after.Number != nil || after.Version != submitted.Version {
		t.Errorf("after the refused post: %s %v v%d, want SUBMITTED without a number at v%d", after.Status, after.Number, after.Version, submitted.Version)
	}

	// The refusal took no number from the sequence: the post that follows is the first.
	setCashAccountActive(t, w.served, inactive, true)
	posted := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if posted.Number == nil || *posted.Number != "BKM/BCA/2026/03/0001" {
		t.Errorf("number after the refused post = %v, want BKM/BCA/2026/03/0001", posted.Number)
	}
}

func TestACashReceiptDraftIsRefusedForWhatNoDraftMayHold(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	good := func() map[string]any { return receiptLine(w.revenue, "CREDIT", "100", "Jasa") }
	missing := "00000000-0000-7000-8000-000000000000"

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{"nothing filled in", map[string]any{"lines": []map[string]any{}}, []string{"cash_account_id", "document_date"}},
		{"an unknown Cash Account", func() map[string]any {
			b := receiptBody(bank, "2026-03-15", "", good())
			b["cash_account_id"] = missing
			return b
		}(), []string{"cash_account_id"}},
		{"more lines than a document may hold", receiptBody(bank, "2026-03-15", "", slices.Repeat([]map[string]any{good()}, core.MaxDocumentLines+1)...), []string{"lines"}},
		{"too long a payer", receiptBody(bank, "2026-03-15", strings.Repeat("a", 101), good()), []string{"payer"}},
		{
			"a line without Account, Side or amount above zero", receiptBody(bank, "2026-03-15", "", map[string]any{"amount": "0", "side": "SIDEWAYS"}),
			[]string{"lines.0.account_id", "lines.0.amount", "lines.0.side"},
		},
		{"a negative amount", receiptBody(bank, "2026-03-15", "", receiptLine(w.revenue, "CREDIT", "-5", "")), []string{"lines.0.amount"}},
		{"too many decimals for the currency", receiptBody(bank, "2026-03-15", "", receiptLine(w.revenue, "CREDIT", "1.234567", "")), []string{"lines.0.amount"}},
		{"an unknown Account", receiptBody(bank, "2026-03-15", "", map[string]any{"account_id": missing, "side": "CREDIT", "amount": "5"}), []string{"lines.0.account_id"}},
		{"an unknown Cost Center", receiptBody(bank, "2026-03-15", "", map[string]any{"account_id": w.revenue.ID, "side": "CREDIT", "amount": "5", "cost_center_id": missing}), []string{"lines.0.cost_center_id"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := cashReceipts.create(t, w.srv.URL, w.admin, tc.body)
			if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if total := decodeInto[struct {
		Total int `json:"total"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(cashReceipts), nil, w.admin)).Total; total != 0 {
		t.Errorf("total after the refused drafts = %d, want 0", total)
	}
}

func TestACashReceiptDraftIsEditedAndDeletedOnlyAtItsCurrentVersionWhileDraft(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	draft := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		receiptBody(bank, "2026-03-15", "Toko A", receiptLine(w.revenue, "CREDIT", "100", "Jasa"))))

	replacement := receiptBody(kas, "2026-03-16", " Toko B ", receiptLine(w.revenue, "CREDIT", "300", "Bonus"), receiptLine(w.salaries, "DEBIT", "50.5", "Potongan"))
	edited := decodeInto[cashReceipt](t, cashReceipts.must(t, http.StatusOK, "update", cashReceipts.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replacement)))
	if edited.CashAccount.Code != "KAS" || edited.DocumentDate != "2026-03-16" || edited.Payer != "Toko B" || len(edited.Lines) != 2 ||
		edited.NetTotal != "249.5" || edited.Version != draft.Version+1 || edited.Trail.UpdatedBy.Email != adminEmail {
		t.Errorf("edited = %+v, want everything replaced, net total 249.5 and the version moved on", edited)
	}

	// The version the editor read is stale now: nothing of the stale edit may land.
	if res := cashReceipts.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, receiptBody(bank, "2026-03-20", "", revenueLine(w))); res.status != http.StatusConflict || res.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", res.status, res.body)
	}
	if res := cashReceipts.remove(t, w.srv.URL, w.admin, draft.ID, draft.Version); res.status != http.StatusConflict {
		t.Errorf("stale delete: status %d, want 409", res.status)
	}
	if got := decodeInto[cashReceipt](t, cashReceipts.mustGet(t, w.srv.URL, w.admin, draft.ID)); got.DocumentDate != "2026-03-16" {
		t.Errorf("after the stale writes the date = %s, want 2026-03-16", got.DocumentDate)
	}

	submitted := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, w.admin, "submit", edited.ID, edited.Version))
	if res := cashReceipts.update(t, w.srv.URL, w.admin, submitted.ID, submitted.Version, replacement); res.status != http.StatusConflict {
		t.Errorf("update of a SUBMITTED: status %d, want 409", res.status)
	}
	if res := cashReceipts.remove(t, w.srv.URL, w.admin, submitted.ID, submitted.Version); res.status != http.StatusConflict {
		t.Errorf("delete of a SUBMITTED: status %d, want 409", res.status)
	}

	back := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))
	if res := cashReceipts.remove(t, w.srv.URL, w.admin, back.ID, back.Version); res.status != http.StatusNoContent {
		t.Fatalf("delete of a DRAFT: status %d body %s, want 204", res.status, res.body)
	}
	if res := cashReceipts.get(t, w.srv.URL, w.admin, back.ID); res.status != http.StatusNotFound {
		t.Errorf("get after delete: status %d, want 404", res.status)
	}
}

func TestACashAccountKeepsItsAccountOnceAKasMasukNamesIt(t *testing.T) {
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

	cashReceipts.mustCreate(t, w.srv.URL, w.admin, receiptBody(bank, "2026-03-15", "", revenueLine(w)))

	// A free Account that fits: only the Kas Masuk stops the move.
	res := move(bank, w.createBankAsset(t, "1104", "Bank Cadangan"))
	if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
		t.Errorf("move the Account of a Cash Account a Kas Masuk names: invalid fields = %v, want [account_id]; body %s", got, res.body)
	}
	if got := listCashAccounts(t, w.served, w.admin, "?is_active=true").Items; len(got) == 0 || got[0].Code != "BCA" || got[0].Account.ID != w.cash.ID {
		t.Errorf("Cash Accounts after the refused move = %+v, want BCA still on 1101", got)
	}
}

func TestAPeriodHeldOpenBySubmittedKasMasukIsRefusedNamingIt(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	draft := decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin, receiptBody(bank, "2026-01-20", "", revenueLine(w))))
	cashReceipts.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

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
	if !slices.Equal(problem.PendingDocuments, []pendingDocument{{"CASH_RECEIPT", 1}}) || !strings.Contains(problem.Detail, "1 Kas Masuk") {
		t.Errorf("pending = %+v detail %q, want the Kas Masuk counted", problem.PendingDocuments, problem.Detail)
	}
}

func TestCashReceiptsNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_receipt.read"}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {"cash_receipt.read", "cash_receipt.create", "cash_receipt.submit"}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"cash_receipt.read", "cash_receipt.post"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
	reviewer, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	body := receiptBody(bank, "2026-03-15", "", revenueLine(w))

	if res := cashReceipts.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
		t.Errorf("create with only cash_receipt.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts), nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without cash_receipt.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts)+"/form-options", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("form options with only cash_receipt.read: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts), nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
	draft := decodeInto[cashReceipt](t, cashReceipts.must(t, http.StatusCreated, "create", cashReceipts.create(t, w.srv.URL, cashier, body)))
	if res := cashReceipts.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
		t.Errorf("submit with only cash_receipt.post: status %d, want 403", res.status)
	}
	submitted := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
	if res := cashReceipts.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only cash_receipt.submit: status %d, want 403", res.status)
	}
	posted := decodeInto[cashReceipt](t, cashReceipts.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
	if posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.SubmittedBy == nil || posted.Trail.SubmittedBy.Email != "kasir@jsm.co.id" {
		t.Errorf("posted trail = submitted by %v, posted by %v, want the cashier then the reviewer", posted.Trail.SubmittedBy, posted.Trail.PostedBy)
	}
	if res := cashReceipts.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusForbidden {
		t.Errorf("void with only cash_receipt.post: status %d, want 403", res.status)
	}
	if res := cashReceipts.void(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusOK {
		t.Errorf("void by the administrator: status %d body %s, want 200", res.status, res.body)
	}
}

func TestCashReceiptsAreListedPerStatusDateAndCashAccount(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	mk := func(c cashAccount, date, payer string) cashReceipt {
		return decodeInto[cashReceipt](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin, receiptBody(c, date, payer, revenueLine(w))))
	}
	march := mk(bank, "2026-03-05", "Maret")
	mk(bank, "2026-04-05", "April")
	mk(kas, "2026-03-20", "Kas")
	cashReceipts.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)
	names := func(query string) string {
		res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts)+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []struct {
				Payer       string `json:"payer"`
				Number      string `json:"number"`
				CashAccount ref    `json:"cash_account"`
			} `json:"items"`
			Total int `json:"total"`
		}](t, res)
		out := ""
		for _, i := range page.Items {
			out += i.Payer + "@" + i.CashAccount.Code + ","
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

func TestCashReceiptFilterOptionsOfferEveryCashAccountToAReaderOnly(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_receipt.read"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
	setCashAccountActive(t, w.served, bank, false)

	res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts)+"/filter-options", nil, loginAs(t, w.srv.URL, "pembaca@jsm.co.id"))
	if res.status != http.StatusOK {
		t.Fatalf("filter options with cash_receipt.read: status %d body %s, want 200", res.status, res.body)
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
	if res := call(t, http.MethodGet, w.srv.URL+string(cashReceipts)+"/filter-options", nil, loginAs(t, w.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("filter options without cash_receipt.read: status %d, want 403", res.status)
	}
}
