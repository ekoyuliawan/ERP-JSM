package httpserver_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
)

type reconciliationLine struct {
	ID          string `json:"id"`
	EntryDate   string `json:"entry_date"`
	SourceType  string `json:"source_type"`
	SourceNo    string `json:"source_number"`
	Description string `json:"description"`
	Memo        string `json:"memo"`
	Side        string `json:"side"`
	Amount      string `json:"amount"`
	IsTicked    bool   `json:"is_ticked"`
}

type bankReconciliation struct {
	ID               string               `json:"id"`
	CashAccount      cashAccountRef       `json:"cash_account"`
	StatementDate    string               `json:"statement_date"`
	StatementBalance string               `json:"statement_balance"`
	Status           string               `json:"status"`
	BookBalance      string               `json:"book_balance"`
	ReceiptsInTrans  string               `json:"receipts_in_transit"`
	PaymentsInTrans  string               `json:"payments_in_transit"`
	Difference       string               `json:"difference"`
	Lines            []reconciliationLine `json:"lines"`
	Version          int                  `json:"version"`
	CompletedBy      *struct {
		Email string `json:"email"`
	} `json:"completed_by"`
	CompletedAt *string `json:"completed_at"`
	ReopenedBy  *struct {
		Email string `json:"email"`
	} `json:"reopened_by"`
}

type cashAccountRef struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

const reconciliationsURL = "/api/v1/bank-reconciliations"

// reconciliationBody is the body that starts or changes a Draft of a Bank Reconciliation.
func reconciliationBody(cashAccountID, date, balance string) map[string]any {
	return map[string]any{"cash_account_id": cashAccountID, "statement_date": date, "statement_balance": balance}
}

func createReconciliation(t *testing.T, s served, cookie *http.Cookie, body map[string]any) response {
	t.Helper()
	return call(t, http.MethodPost, s.srv.URL+reconciliationsURL, body, cookie)
}

// mustCreateReconciliation starts a Draft and fails the test unless it is created.
func mustCreateReconciliation(t *testing.T, s served, cashAccountID, date, balance string) bankReconciliation {
	t.Helper()
	res := createReconciliation(t, s, s.admin, reconciliationBody(cashAccountID, date, balance))
	if res.status != http.StatusCreated {
		t.Fatalf("create reconciliation %s %s: status %d, want 201; body %s", date, balance, res.status, res.body)
	}
	return decodeInto[bankReconciliation](t, res)
}

func getReconciliation(t *testing.T, s served, cookie *http.Cookie, id string) bankReconciliation {
	t.Helper()
	res := call(t, http.MethodGet, s.srv.URL+reconciliationsURL+"/"+id, nil, cookie)
	if res.status != http.StatusOK {
		t.Fatalf("get reconciliation %s: status %d, want 200; body %s", id, res.status, res.body)
	}
	return decodeInto[bankReconciliation](t, res)
}

// changeReconciliation replaces a Draft's statement and the lines ticked on it.
func changeReconciliation(t *testing.T, s served, cookie *http.Cookie, r bankReconciliation, date, balance string, ticked []string) response {
	t.Helper()
	return call(t, http.MethodPut, s.srv.URL+reconciliationsURL+"/"+r.ID, map[string]any{
		"statement_date": date, "statement_balance": balance, "ticked_line_ids": ticked, "version": r.Version,
	}, cookie)
}

func mustChangeReconciliation(t *testing.T, s served, r bankReconciliation, date, balance string, ticked []string) bankReconciliation {
	t.Helper()
	res := changeReconciliation(t, s, s.admin, r, date, balance, ticked)
	if res.status != http.StatusOK {
		t.Fatalf("change reconciliation %s: status %d, want 200; body %s", r.ID, res.status, res.body)
	}
	return decodeInto[bankReconciliation](t, res)
}

func reconciliationAction(t *testing.T, s served, cookie *http.Cookie, action string, r bankReconciliation) response {
	t.Helper()
	return call(t, http.MethodPost, s.srv.URL+reconciliationsURL+"/"+r.ID+"/"+action, map[string]any{"version": r.Version}, cookie)
}

func mustReconciliationAction(t *testing.T, s served, action string, r bankReconciliation) bankReconciliation {
	t.Helper()
	res := reconciliationAction(t, s, s.admin, action, r)
	if res.status != http.StatusOK {
		t.Fatalf("%s reconciliation %s: status %d, want 200; body %s", action, r.ID, res.status, res.body)
	}
	return decodeInto[bankReconciliation](t, res)
}

// lineSummaries reads the lines as "date SIDE amount[*]", a star marking the ticked ones.
func lineSummaries(lines []reconciliationLine) string {
	out := make([]string, 0, len(lines))
	for _, l := range lines {
		mark := ""
		if l.IsTicked {
			mark = "*"
		}
		out = append(out, fmt.Sprintf("%s %s %s%s", l.EntryDate, l.Side, l.Amount, mark))
	}
	return strings.Join(out, "; ")
}

// bankWorld is the world with Cash Account KAS on 1101, which holds a deposit of 2.000.000 on
// 2 March, the rent of March 31 paid out in two lines (1.000.000 and 500.000,50), and a deposit
// of 750.000 on 2 April, all through Jurnal Umum: the Journal Entry lines a statement of March
// is matched against.
type bankWorld struct {
	world
	kas  cashAccount
	rent manualJournal
}

func newBankWorld(t *testing.T) bankWorld {
	t.Helper()
	w := newWorld(t)
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.cash))
	for _, deposit := range []struct{ date, amount string }{{"2026-03-02", "2000000"}, {"2026-04-02", "750000"}} {
		draft := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody(deposit.date, "Setoran "+deposit.date,
			line(w.cash, "DEBIT", deposit.amount), line(w.revenue, "CREDIT", deposit.amount))))
		manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version)
	}
	rent := postedRent(t, w.srv.URL, w.admin, w)
	return bankWorld{world: w, kas: kas, rent: rent}
}

func TestADraftReconciliationListsTheAccountsLinesUpToTheStatementDateAndWhatIsInTransit(t *testing.T) {
	w := newBankWorld(t)

	draft := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", "2000000")

	// Nothing ticked: every line up to 31 March is in transit; the 2 April deposit is not there.
	wantLines := "2026-03-02 DEBIT 2000000; 2026-03-31 CREDIT 1000000; 2026-03-31 CREDIT 500000.5"
	if got := lineSummaries(draft.Lines); got != wantLines {
		t.Errorf("lines = %q, want %q", got, wantLines)
	}
	if draft.Status != "DRAFT" || draft.Version != 1 || draft.CashAccount.Code != "KAS" || draft.StatementDate != "2026-03-31" || draft.StatementBalance != "2000000" {
		t.Errorf("draft = %s v%d of %s on %s with statement %s, want a DRAFT v1 of KAS on 2026-03-31 with 2000000",
			draft.Status, draft.Version, draft.CashAccount.Code, draft.StatementDate, draft.StatementBalance)
	}
	// Book 2.000.000 - 1.500.000,50; nothing is on the statement yet, so the bank is at 0 by the books.
	if draft.BookBalance != "499999.5" || draft.ReceiptsInTrans != "2000000" || draft.PaymentsInTrans != "1500000.5" || draft.Difference != "2000000" {
		t.Errorf("summary = book %s, receipts in transit %s, payments in transit %s, difference %s; want 499999.5, 2000000, 1500000.5, 2000000",
			draft.BookBalance, draft.ReceiptsInTrans, draft.PaymentsInTrans, draft.Difference)
	}
	if again := getReconciliation(t, w.served, w.admin, draft.ID); lineSummaries(again.Lines) != wantLines || again.Difference != draft.Difference {
		t.Errorf("read back = %q difference %s, want what the create answered", lineSummaries(again.Lines), again.Difference)
	}
}

// lineIDOf is the id of the line dated date on side for amount.
func lineIDOf(t *testing.T, r bankReconciliation, date, side, amount string) string {
	t.Helper()
	for _, l := range r.Lines {
		if l.EntryDate == date && l.Side == side && l.Amount == amount {
			return l.ID
		}
	}
	t.Fatalf("no line %s %s %s in %q", date, side, amount, lineSummaries(r.Lines))
	return ""
}

// marchStatement is the statement of 31 March of bankWorld: the deposit and the 1.000.000 of
// rent went through the bank, the 500.000,50 cheque did not, so the bank holds 1.000.000.
const marchStatement = "1000000"

func TestTheDifferenceFollowsEveryTickAndACompletedReconciliationNeedsItToBeZero(t *testing.T) {
	w := newBankWorld(t)
	draft := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	deposit := lineIDOf(t, draft, "2026-03-02", "DEBIT", "2000000")
	rent := lineIDOf(t, draft, "2026-03-31", "CREDIT", "1000000")

	ticked := mustChangeReconciliation(t, w.served, draft, "2026-03-31", marchStatement, []string{deposit})
	if got, want := lineSummaries(ticked.Lines), "2026-03-02 DEBIT 2000000*; 2026-03-31 CREDIT 1000000; 2026-03-31 CREDIT 500000.5"; got != want {
		t.Errorf("lines after one tick = %q, want %q", got, want)
	}
	// Bank by the books: 499.999,50 - 0 receipts + 1.500.000,50 payments in transit = 2.000.000.
	if ticked.ReceiptsInTrans != "0" || ticked.PaymentsInTrans != "1500000.5" || ticked.Difference != "-1000000" || ticked.Version != 2 {
		t.Errorf("after one tick = receipts %s, payments %s, difference %s, version %d; want 0, 1500000.5, -1000000, 2",
			ticked.ReceiptsInTrans, ticked.PaymentsInTrans, ticked.Difference, ticked.Version)
	}
	if res := reconciliationAction(t, w.served, w.admin, "complete", ticked); !slicesEqual(res.invalidFields(t), []string{"difference"}) {
		t.Errorf("complete with difference -1000000: body %s, want 422 on difference", res.body)
	} else if message := res.fieldMessage(t, "difference"); !strings.HasSuffix(message, "selisih saat ini -1.000.000,00") {
		t.Errorf("message = %q, want the difference written as money", message)
	}
	if again := getReconciliation(t, w.served, w.admin, draft.ID); again.Status != "DRAFT" {
		t.Errorf("status after the refused complete = %s, want DRAFT", again.Status)
	}

	matched := mustChangeReconciliation(t, w.served, ticked, "2026-03-31", marchStatement, []string{deposit, rent})
	if matched.Difference != "0" || matched.PaymentsInTrans != "500000.5" || matched.BookBalance != "499999.5" {
		t.Errorf("after both ticks = difference %s, payments in transit %s, book %s; want 0, 500000.5, 499999.5", matched.Difference, matched.PaymentsInTrans, matched.BookBalance)
	}

	done := mustReconciliationAction(t, w.served, "complete", matched)
	if done.Status != "COMPLETED" || done.CompletedBy == nil || done.CompletedBy.Email != adminEmail || done.CompletedAt == nil {
		t.Errorf("completed = %s by %v at %v, want COMPLETED by the administrator", done.Status, done.CompletedBy, done.CompletedAt)
	}
	if got, want := lineSummaries(done.Lines), "2026-03-02 DEBIT 2000000*; 2026-03-31 CREDIT 1000000*; 2026-03-31 CREDIT 500000.5"; got != want {
		t.Errorf("completed lines = %q, want %q", got, want)
	}
	if done.Difference != "0" || done.PaymentsInTrans != "500000.5" || done.ReceiptsInTrans != "0" || done.BookBalance != "499999.5" {
		t.Errorf("completed figures = difference %s, payments %s, receipts %s, book %s", done.Difference, done.PaymentsInTrans, done.ReceiptsInTrans, done.BookBalance)
	}
	if res := changeReconciliation(t, w.served, w.admin, done, "2026-03-31", marchStatement, nil); !slicesEqual(res.invalidFields(t), []string{"status"}) {
		t.Errorf("change of a completed reconciliation: body %s, want 422 on status", res.body)
	}
}

func slicesEqual(a, b []string) bool { return strings.Join(a, ",") == strings.Join(b, ",") }

func TestAReconciliationIsRefusedWhereTheStatementOrTheTickedLinesBreakItsRules(t *testing.T) {
	w := newBankWorld(t)
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	bca := createCashAccount(t, w.served, bca("BCA", bank))
	bankDeposit := decodeInto[manualJournal](t, manualJournals.mustCreate(t, w.srv.URL, w.admin, journalBody("2026-03-10", "Setoran bank",
		line(bank, "DEBIT", "300"), line(w.revenue, "CREDIT", "300"))))
	manualJournals.mustSubmitAndPost(t, w.srv.URL, w.admin, bankDeposit.ID, bankDeposit.Version)
	bankLine := lineIDOf(t, mustCreateReconciliation(t, w.served, bca.ID, "2026-03-31", "300"), "2026-03-10", "DEBIT", "300")
	// The bank's own Draft is in the way of a second one, whatever its date.
	if res := createReconciliation(t, w.served, w.admin, reconciliationBody(bca.ID, "2026-04-30", "0")); !slicesEqual(res.invalidFields(t), []string{"cash_account_id"}) {
		t.Errorf("second Draft: body %s, want 422 on cash_account_id", res.body)
	}

	draft := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	deposit := lineIDOf(t, draft, "2026-03-02", "DEBIT", "2000000")
	rent := lineIDOf(t, draft, "2026-03-31", "CREDIT", "1000000")

	cases := map[string]struct {
		date   string
		ticked []string
		field  string
	}{
		"a line of another Cash Account":   {"2026-03-31", []string{bankLine}, "ticked_line_ids.0"},
		"a line that does not exist":       {"2026-03-31", []string{"0198a1c2-0000-7000-8000-000000000000"}, "ticked_line_ids.0"},
		"a line dated after the statement": {"2026-03-15", []string{deposit, rent}, "ticked_line_ids.1"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			res := changeReconciliation(t, w.served, w.admin, draft, tc.date, marchStatement, tc.ticked)
			if got := res.invalidFields(t); !slicesEqual(got, []string{tc.field}) {
				t.Errorf("invalid fields = %v, want [%s]; body %s", got, tc.field, res.body)
			}
		})
	}
	if res := changeReconciliation(t, w.served, w.admin, draft, "2026-03-31", "10.005", nil); !slicesEqual(res.invalidFields(t), []string{"statement_balance"}) {
		t.Errorf("a statement balance with three decimals: body %s, want 422 on statement_balance", res.body)
	}
	if res := changeReconciliation(t, w.served, w.admin, bankReconciliation{ID: draft.ID, Version: 99}, "2026-03-31", marchStatement, nil); res.status != http.StatusConflict {
		t.Errorf("stale version: status %d, want 409", res.status)
	}

	// A line matched in a completed reconciliation is out of the next one, and dates run forward.
	matched := mustChangeReconciliation(t, w.served, draft, "2026-03-31", marchStatement, []string{deposit, rent})
	mustReconciliationAction(t, w.served, "complete", matched)
	if res := createReconciliation(t, w.served, w.admin, reconciliationBody(w.kas.ID, "2026-03-31", "0")); !slicesEqual(res.invalidFields(t), []string{"statement_date"}) {
		t.Errorf("a statement on the date of the completed one: body %s, want 422 on statement_date", res.body)
	}
	if res := createReconciliation(t, w.served, w.admin, reconciliationBody(w.kas.ID, "2026-03-01", "0")); !slicesEqual(res.invalidFields(t), []string{"statement_date"}) {
		t.Errorf("a statement before the completed one: body %s, want 422 on statement_date", res.body)
	}
	april := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-04-30", "0")
	if res := changeReconciliation(t, w.served, w.admin, april, "2026-04-30", "0", []string{deposit}); !slicesEqual(res.invalidFields(t), []string{"ticked_line_ids.0"}) {
		t.Errorf("a line matched in the March reconciliation: body %s, want 422 on ticked_line_ids.0", res.body)
	}
	if res := changeReconciliation(t, w.served, w.admin, april, "2026-03-15", "0", nil); !slicesEqual(res.invalidFields(t), []string{"statement_date"}) {
		t.Errorf("changing a Draft to a date before the completed one: body %s, want 422 on statement_date", res.body)
	}
	if res := changeReconciliation(t, w.served, w.admin, april, "2026-04-30", "10000000000000000", nil); !slicesEqual(res.invalidFields(t), []string{"statement_balance"}) {
		t.Errorf("a statement balance the column cannot hold: body %s, want 422 on statement_balance", res.body)
	}
}

func TestWhatWasNotTickedIsInTransitInTheNextReconciliationAndNotInTheOnesBefore(t *testing.T) {
	w := newBankWorld(t)
	march := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	deposit := lineIDOf(t, march, "2026-03-02", "DEBIT", "2000000")
	rent := lineIDOf(t, march, "2026-03-31", "CREDIT", "1000000")
	march = mustChangeReconciliation(t, w.served, march, "2026-03-31", marchStatement, []string{deposit, rent})
	march = mustReconciliationAction(t, w.served, "complete", march)

	// The 500.000,50 cheque clears in April together with the 750.000 deposit of 2 April: the bank
	// goes from 1.000.000 to 1.249.999,50.
	april := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-04-30", "1249999.5")
	if got, want := lineSummaries(april.Lines), "2026-03-31 CREDIT 500000.5; 2026-04-02 DEBIT 750000"; got != want {
		t.Errorf("April lines = %q, want %q", got, want)
	}
	april = mustChangeReconciliation(t, w.served, april, "2026-04-30", "1249999.5", []string{lineIDOf(t, april, "2026-03-31", "CREDIT", "500000.5"), lineIDOf(t, april, "2026-04-02", "DEBIT", "750000")})
	if april.Difference != "0" || april.BookBalance != "1249999.5" {
		t.Errorf("April = difference %s, book %s; want 0 and 1249999.5", april.Difference, april.BookBalance)
	}
	// March's report is what it was, and still ends with the cheque in transit.
	if got := getReconciliation(t, w.served, w.admin, march.ID); lineSummaries(got.Lines) != lineSummaries(march.Lines) || got.PaymentsInTrans != "500000.5" {
		t.Errorf("March after April's ticks = %q payments %s, want %q payments 500000.5", lineSummaries(got.Lines), got.PaymentsInTrans, lineSummaries(march.Lines))
	}
}

func TestOnlyTheLatestCompletedReconciliationOfACashAccountReopensAndOnlyWithoutADraft(t *testing.T) {
	w := newBankWorld(t)
	march := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	march = mustChangeReconciliation(t, w.served, march, "2026-03-31", marchStatement,
		[]string{lineIDOf(t, march, "2026-03-02", "DEBIT", "2000000"), lineIDOf(t, march, "2026-03-31", "CREDIT", "1000000")})
	march = mustReconciliationAction(t, w.served, "complete", march)
	april := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-04-30", "499999.5")
	april = mustChangeReconciliation(t, w.served, april, "2026-04-30", "499999.5", []string{lineIDOf(t, april, "2026-03-31", "CREDIT", "500000.5")})
	if res := reconciliationAction(t, w.served, w.admin, "reopen", march); !slicesEqual(res.invalidFields(t), []string{"status"}) {
		t.Errorf("reopen with a Draft present: body %s, want 422 on status", res.body)
	}
	april = mustReconciliationAction(t, w.served, "complete", april)
	// April's 750.000 deposit is in transit now; March is no longer the latest.
	if res := reconciliationAction(t, w.served, w.admin, "reopen", march); !slicesEqual(res.invalidFields(t), []string{"status"}) {
		t.Errorf("reopen of March after April: body %s, want 422 on status", res.body)
	}

	reopened := mustReconciliationAction(t, w.served, "reopen", april)
	if reopened.Status != "DRAFT" || reopened.CompletedBy != nil || reopened.ReopenedBy == nil || reopened.ReopenedBy.Email != adminEmail {
		t.Errorf("reopened = %s completed by %v reopened by %v, want a DRAFT the administrator reopened", reopened.Status, reopened.CompletedBy, reopened.ReopenedBy)
	}
	if got, want := lineSummaries(reopened.Lines), "2026-03-31 CREDIT 500000.5*; 2026-04-02 DEBIT 750000"; got != want {
		t.Errorf("reopened lines = %q, want %q: its ticks kept, the ledger's lines up to its date again", got, want)
	}
	if res := reconciliationAction(t, w.served, w.admin, "reopen", reopened); !slicesEqual(res.invalidFields(t), []string{"status"}) {
		t.Errorf("reopen of a Draft: body %s, want 422 on status", res.body)
	}
	if res := createReconciliation(t, w.served, w.admin, reconciliationBody(w.kas.ID, "2026-05-31", "0")); !slicesEqual(res.invalidFields(t), []string{"cash_account_id"}) {
		t.Errorf("a second Draft beside the reopened one: body %s, want 422 on cash_account_id", res.body)
	}
}

func TestReconciliationsAreListedPerCashAccountWithTheirStatementStatusAndCompleter(t *testing.T) {
	w := newBankWorld(t)
	march := mustCreateReconciliation(t, w.served, w.kas.ID, "2026-03-31", marchStatement)
	march = mustChangeReconciliation(t, w.served, march, "2026-03-31", marchStatement,
		[]string{lineIDOf(t, march, "2026-03-02", "DEBIT", "2000000"), lineIDOf(t, march, "2026-03-31", "CREDIT", "1000000")})
	mustReconciliationAction(t, w.served, "complete", march)
	mustCreateReconciliation(t, w.served, w.kas.ID, "2026-04-30", "0")
	bank := w.createBankAsset(t, "1102", "Bank BCA")
	other := createCashAccount(t, w.served, bca("BCA", bank))
	mustCreateReconciliation(t, w.served, other.ID, "2026-02-28", "0")

	res := call(t, http.MethodGet, w.srv.URL+reconciliationsURL+"?cash_account_id="+w.kas.ID, nil, w.admin)
	if res.status != http.StatusOK {
		t.Fatalf("list: status %d body %s", res.status, res.body)
	}
	var page struct {
		Items []struct {
			CashAccount      cashAccountRef `json:"cash_account"`
			StatementDate    string         `json:"statement_date"`
			StatementBalance string         `json:"statement_balance"`
			Status           string         `json:"status"`
			CompletedBy      *struct {
				Email string `json:"email"`
			} `json:"completed_by"`
		} `json:"items"`
		Total int `json:"total"`
	}
	if err := json.Unmarshal(res.body, &page); err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, i := range page.Items {
		completer := "-"
		if i.CompletedBy != nil {
			completer = i.CompletedBy.Email
		}
		got = append(got, fmt.Sprintf("%s %s %s %s %s", i.CashAccount.Code, i.StatementDate, i.StatementBalance, i.Status, completer))
	}
	want := "KAS 2026-04-30 0 DRAFT -; KAS 2026-03-31 1000000 COMPLETED " + adminEmail
	if strings.Join(got, "; ") != want || page.Total != 2 {
		t.Errorf("list of KAS = %q (total %d), want %q (total 2)", strings.Join(got, "; "), page.Total, want)
	}
	if all := call(t, http.MethodGet, w.srv.URL+reconciliationsURL, nil, w.admin); !strings.Contains(string(all.body), `"total":3`) {
		t.Errorf("list without filter = %s, want total 3", all.body)
	}
}

func TestBankReconciliationsRequireTheirPermissionPerAction(t *testing.T) {
	w := newBankWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"bank_reconciliation.read"}})
	grantUser(t, w.Pool, "juru@jsm.co.id", map[string][]string{"Juru": {"bank_reconciliation.read", "bank_reconciliation.create"}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {"bank_reconciliation.read", "bank_reconciliation.post"}})
	reader, clerk, reviewer := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "juru@jsm.co.id"), loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id")

	if res := createReconciliation(t, w.served, reader, reconciliationBody(w.kas.ID, "2026-03-31", marchStatement)); res.status != http.StatusForbidden {
		t.Errorf("create with only .read: status %d, want 403", res.status)
	}
	created := createReconciliation(t, w.served, clerk, reconciliationBody(w.kas.ID, "2026-03-31", marchStatement))
	if created.status != http.StatusCreated {
		t.Fatalf("create with .create: status %d body %s", created.status, created.body)
	}
	draft := decodeInto[bankReconciliation](t, created)
	changeBody := map[string]any{"statement_date": "2026-03-31", "statement_balance": marchStatement, "ticked_line_ids": []string{}, "version": draft.Version}
	if res := call(t, http.MethodPut, w.srv.URL+reconciliationsURL+"/"+draft.ID, changeBody, reviewer); res.status != http.StatusForbidden {
		t.Errorf("tick with only .post: status %d, want 403", res.status)
	}
	if res := reconciliationAction(t, w.served, clerk, "complete", draft); res.status != http.StatusForbidden {
		t.Errorf("complete with only .create: status %d, want 403", res.status)
	}
	if res := reconciliationAction(t, w.served, clerk, "reopen", draft); res.status != http.StatusForbidden {
		t.Errorf("reopen with only .create: status %d, want 403", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+reconciliationsURL+"/"+draft.ID, nil, reader); res.status != http.StatusOK {
		t.Errorf("read with .read: status %d, want 200", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+reconciliationsURL+"/form-options", nil, loginAs(t, w.srv.URL, "juru@jsm.co.id")); res.status != http.StatusOK {
		t.Errorf("form options with .read: status %d, want 200", res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+reconciliationsURL+"/form-options", nil, nobody(t, w)); res.status != http.StatusForbidden {
		t.Errorf("form options without .read: status %d, want 403", res.status)
	}
	// Segregation: the reviewer completes, the administrator reopens.
	ready := mustChangeReconciliation(t, w.served, draft, "2026-03-31", marchStatement,
		[]string{lineIDOf(t, draft, "2026-03-02", "DEBIT", "2000000"), lineIDOf(t, draft, "2026-03-31", "CREDIT", "1000000")})
	if res := reconciliationAction(t, w.served, reviewer, "complete", ready); res.status != http.StatusOK {
		t.Errorf("complete with .post: status %d body %s, want 200", res.status, res.body)
	}
}

// nobody is a session of a User holding no Permission.
func nobody(t *testing.T, w bankWorld) *http.Cookie {
	t.Helper()
	grantUser(t, w.Pool, "kosong@jsm.co.id", map[string][]string{"Kosong": {"cash_account.read"}})
	return loginAs(t, w.srv.URL, "kosong@jsm.co.id")
}
