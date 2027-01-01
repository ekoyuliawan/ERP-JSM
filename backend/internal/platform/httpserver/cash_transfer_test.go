// Transfer Kas/Bank (Cash Transfer) moves money from one Cash Account to another in one document
// and one Journal Entry, with an optional transfer fee that the source or the destination bears.
// It is driven here through the routes every Source Document shares (documentClient).
package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const cashTransfers documentClient = "/api/v1/cash-transfers"

type cashTransfer struct {
	ID                string        `json:"id"`
	DraftCode         string        `json:"draft_code"`
	Number            *string       `json:"number"`
	Status            string        `json:"status"`
	SourceCashAccount ref           `json:"source_cash_account"`
	DestCashAccount   ref           `json:"destination_cash_account"`
	DocumentDate      string        `json:"document_date"`
	Amount            string        `json:"amount"`
	Reference         string        `json:"reference"`
	Notes             string        `json:"notes"`
	FeeAccount        *ref          `json:"fee_account"`
	FeeAmount         *string       `json:"fee_amount"`
	FeeCostCenter     *costCenter   `json:"fee_cost_center"`
	FeeBearer         *string       `json:"fee_bearer"`
	OutflowAmount     string        `json:"outflow_amount"`
	InflowAmount      string        `json:"inflow_amount"`
	Currency          currency      `json:"currency"`
	ExchangeRate      string        `json:"exchange_rate"`
	Version           int           `json:"version"`
	Trail             documentTrail `json:"trail"`
}

// transferBody is a Transfer of amount from source to destination on date, without a fee.
func transferBody(source, destination cashAccount, date, amount string) map[string]any {
	return map[string]any{
		"source_cash_account_id": source.ID, "destination_cash_account_id": destination.ID,
		"document_date": date, "amount": amount,
	}
}

// withFee is body with a transfer fee on a, borne by bearer (SOURCE or DESTINATION).
func withFee(body map[string]any, a account, amount, bearer string) map[string]any {
	body["fee_account_id"], body["fee_amount"], body["fee_bearer"] = a.ID, amount, bearer
	return body
}

// twoBanks is BCA over the world's Kas 1101 and MDR over 1102, each funded with enough.
func (w world) twoBanks(t *testing.T) (cashAccount, cashAccount) {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	mandiriAccount := createCashAccount(t, w.served, bca("MDR", mandiriAsset))
	w.fundCash(t, "2026-01-01", enough)
	w.fund(t, mandiriAsset, "2026-01-01", enough)
	return bank, mandiriAccount
}

func TestACashTransferRunsItsCycleNumberedFromTheSourceCashAccountAndPostsOneJournal(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	body := transferBody(bank, mandiri, "2026-03-31", "5000000")
	body["reference"], body["notes"] = "TRF-0042", "Isi Bank Mandiri"

	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, body))

	if draft.Status != "DRAFT" || draft.Number != nil || draft.SourceCashAccount.Code != "BCA" || draft.DestCashAccount.Code != "MDR" ||
		draft.Amount != "5000000" || draft.OutflowAmount != "5000000" || draft.InflowAmount != "5000000" || draft.FeeAccount != nil ||
		draft.Reference != "TRF-0042" || draft.Currency.Code != "IDR" || draft.ExchangeRate != "1" {
		t.Errorf("draft = %+v, want a DRAFT of 5000000 from BCA to MDR without a number or fee, in IDR at 1", draft)
	}

	first := "TRF/BCA/2026/03/0001"
	posted := decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	if posted.Status != "POSTED" || valueOf(posted.Number) != first {
		t.Fatalf("posted = %s %s, want POSTED as %s", posted.Status, valueOf(posted.Number), first)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil {
		t.Fatalf("posted transfer has no Journal Entry; body %+v", posted)
	}
	if entry.SourceType != "CASH_TRANSFER" || entry.SourceNumber != first || entry.EntryDate != "2026-03-31" {
		t.Errorf("entry = %s %s on %s, want CASH_TRANSFER %s on 2026-03-31", entry.SourceType, entry.SourceNumber, entry.EntryDate, first)
	}
	wantLines := "1102 DEBIT IDR@1 5000000=5000000 - -; 1101 CREDIT IDR@1 5000000=5000000 - -; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("entry lines =\n%s\nwant\n%s", got, wantLines)
	}

	// The sequence is the source account's: the other direction starts from 1 on MDR, and BCA goes on.
	numbered := func(from, to cashAccount, date string) string {
		d := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, transferBody(from, to, date, "10")))
		return valueOf(decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, d.ID, d.Version)).Number)
	}
	for _, n := range []struct{ got, want string }{
		{numbered(bank, mandiri, "2026-03-31"), "TRF/BCA/2026/03/0002"},
		{numbered(mandiri, bank, "2026-03-31"), "TRF/MDR/2026/03/0001"},
		{numbered(bank, mandiri, "2026-04-01"), "TRF/BCA/2026/04/0001"},
	} {
		if n.got != n.want {
			t.Errorf("number = %s, want %s", n.got, n.want)
		}
	}

	voided := decodeInto[cashTransfer](t, cashTransfers.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah rekening"))
	if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil || voided.Trail.ReversalJournalEntry.EntryDate != "2026-04-02" {
		t.Fatalf("voided = %s with reversal %+v, want VOIDED with a Jurnal Pembalik on 2026-04-02", voided.Status, voided.Trail.ReversalJournalEntry)
	}
	wantReversal := "1102 CREDIT IDR@1 5000000=5000000 - -; 1101 DEBIT IDR@1 5000000=5000000 - -; "
	if got := entryLineSummary(voided.Trail.ReversalJournalEntry.Lines); got != wantReversal {
		t.Errorf("reversal lines =\n%s\nwant\n%s", got, wantReversal)
	}
}

// The fee is an expense the bank charges: the source bearing it pays amount + fee, the destination
// bearing it receives amount - fee. Either way both balances match what each bank statement shows.
func TestACashTransferJournalsItsFeePerBearerAndShowsWhatLeavesAndArrives(t *testing.T) {
	cases := []struct {
		name, bearer           string
		outflow, inflow, lines string
	}{
		{
			"the source bears the fee", "SOURCE", "1006500", "1000000",
			"1102 DEBIT IDR@1 1000000=1000000 - -; 6201 DEBIT IDR@1 6500=6500 BPO Biaya transfer; 1101 CREDIT IDR@1 1006500=1006500 - -; ",
		},
		{
			"the destination bears the fee", "DESTINATION", "1000000", "993500",
			"1102 DEBIT IDR@1 993500=993500 - -; 6201 DEBIT IDR@1 6500=6500 BPO Biaya transfer; 1101 CREDIT IDR@1 1000000=1000000 - -; ",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t)
			bank, mandiri := w.twoBanks(t)
			body := withFee(transferBody(bank, mandiri, "2026-03-15", "1000000"), w.rent, "6500", tc.bearer)
			body["fee_cost_center_id"] = w.bpo.ID

			draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, body))
			if draft.OutflowAmount != tc.outflow || draft.InflowAmount != tc.inflow || draft.Amount != "1000000" ||
				draft.FeeAccount == nil || draft.FeeAccount.Code != "6201" || valueOf(draft.FeeBearer) != tc.bearer || valueOf(draft.FeeAmount) != "6500" {
				t.Errorf("draft = %+v, want %s out of BCA and %s into MDR for a fee of 6500 on 6201", draft, tc.outflow, tc.inflow)
			}

			posted := decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
			if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != tc.lines {
				t.Errorf("entry lines =\n%s\nwant\n%s", got, tc.lines)
			}
		})
	}
}

func TestACashTransferIsRefusedAtCreateOrEditForWhatNoDraftMayHold(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	missing := "00000000-0000-7000-8000-000000000000"
	plain := func() map[string]any { return transferBody(bank, mandiri, "2026-03-15", "1000") }
	with := func(changes map[string]any) map[string]any {
		b := plain()
		for k, v := range changes {
			b[k] = v
		}
		return b
	}

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
	}{
		{"nothing filled in", map[string]any{}, []string{"amount", "destination_cash_account_id", "document_date", "source_cash_account_id"}},
		{"the same Cash Account on both sides", transferBody(bank, bank, "2026-03-15", "1000"), []string{"destination_cash_account_id"}},
		{"an unknown Cash Account", with(map[string]any{"destination_cash_account_id": missing}), []string{"destination_cash_account_id"}},
		{"an amount of zero", with(map[string]any{"amount": "0"}), []string{"amount"}},
		{"a negative amount", with(map[string]any{"amount": "-5"}), []string{"amount"}},
		{"too many decimals for the currency", with(map[string]any{"amount": "1.234567"}), []string{"amount"}},
		{"too long a reference", with(map[string]any{"reference": strings.Repeat("a", 101)}), []string{"reference"}},
		{"a fee of zero", withFee(plain(), w.salaries, "0", "SOURCE"), []string{"fee_amount"}},
		{"a fee without its Account and bearer", with(map[string]any{"fee_amount": "500"}), []string{"fee_account_id", "fee_bearer"}},
		{"a fee Account alone", with(map[string]any{"fee_account_id": w.salaries.ID}), []string{"fee_amount", "fee_bearer"}},
		{"a fee that is not borne by SOURCE or DESTINATION", withFee(plain(), w.salaries, "500", "BOTH"), []string{"fee_bearer"}},
		{"an unknown fee Account", withFee(plain(), account{ID: missing}, "500", "SOURCE"), []string{"fee_account_id"}},
		{"an unknown fee Cost Center", with(map[string]any{"fee_account_id": w.rent.ID, "fee_amount": "500", "fee_bearer": "SOURCE", "fee_cost_center_id": missing}), []string{"fee_cost_center_id"}},
		{"a fee borne by the destination that is not below the amount", withFee(plain(), w.salaries, "1000", "DESTINATION"), []string{"fee_amount"}},
		{"a fee above the amount borne by the destination", withFee(plain(), w.salaries, "1500", "DESTINATION"), []string{"fee_amount"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := cashTransfers.create(t, w.srv.URL, w.admin, tc.body)
			got := res.invalidFields(t)
			slices.Sort(got)
			if !slices.Equal(got, tc.wantFields) {
				t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
			}
		})
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers), nil, w.admin); !strings.Contains(string(res.body), `"total":0`) {
		t.Errorf("list after the refused drafts = %s, want no transfer", res.body)
	}

	// A fee borne by the source may be as large as it likes, and the edit holds the same rules.
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, withFee(plain(), w.salaries, "1500", "SOURCE")))
	if res := cashTransfers.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, withFee(plain(), w.salaries, "1500", "DESTINATION")); !slices.Equal(res.invalidFields(t), []string{"fee_amount"}) {
		t.Errorf("edit to a fee the destination cannot bear: status %d body %s, want fee_amount invalid", res.status, res.body)
	}
}

func TestACashTransferIsRefusedAtSubmitForWhatItsRulesDemandAllAtOnce(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	closedAsset := w.createBankAsset(t, "1103", "Kas Kecil")
	closed := createCashAccount(t, w.served, pettyCash("KAS", closedAsset))
	setCashAccountActive(t, w.served, closed, false)
	closedToo := setCashAccountActive(t, w.served, createCashAccount(t, w.served, pettyCash("KS2", w.createBankAsset(t, "1104", "Kas Cadangan"))), false)
	plain := func(from, to cashAccount) map[string]any { return transferBody(from, to, "2026-03-15", "1000") }

	cases := []struct {
		name       string
		body       map[string]any
		wantFields []string
		message    [2]string // field, text its message must hold
	}{
		{"an inactive source", plain(closed, mandiri), []string{"source_cash_account_id "}, [2]string{"source_cash_account_id", "KAS"}},
		{"an inactive destination", plain(bank, closed), []string{"destination_cash_account_id "}, [2]string{"destination_cash_account_id", "KAS"}},
		{
			"a fee on the Account of a Cash Account", withFee(plain(bank, mandiri), w.cash, "500", "SOURCE"),
			[]string{"fee_account_id "},
			[2]string{"fee_account_id", "BCA"},
		},
		{
			"a fee on an Account that is no expense", withFee(plain(bank, mandiri), w.revenue, "500", "SOURCE"),
			[]string{"fee_account_id "},
			[2]string{"fee_account_id", "bukan Akun Beban"},
		},
		{
			"a fee on a control account", withFee(plain(bank, mandiri), w.receivables, "500", "SOURCE"),
			[]string{"fee_account_id CONTROL_ACCOUNT", "fee_account_id "},
			[2]string{"fee_account_id", "1201"},
		},
		{
			"a Cost Center left out where the fee's Account requires one", withFee(plain(bank, mandiri), w.rent, "500", "DESTINATION"),
			[]string{"fee_cost_center_id DIMENSION_REQUIRED"},
			[2]string{"fee_cost_center_id", "Pusat Biaya"},
		},
		{
			"every rule at once", withFee(plain(closed, closedToo), w.rent, "500", "SOURCE"),
			[]string{"source_cash_account_id ", "destination_cash_account_id ", "fee_cost_center_id DIMENSION_REQUIRED"},
			[2]string{"fee_cost_center_id", "Pusat Biaya"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, tc.body))
			res := cashTransfers.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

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
			if after := decodeInto[cashTransfer](t, cashTransfers.mustGet(t, w.srv.URL, w.admin, draft.ID)); after.Status != "DRAFT" || after.Version != draft.Version {
				t.Errorf("after the refused submit: %s v%d, want the DRAFT unchanged at v%d", after.Status, after.Version, draft.Version)
			}
		})
	}
}

func TestPostingARefusedCashTransferChecksEverythingAgainAndKeepsItSubmitted(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, transferBody(bank, mandiri, "2026-03-15", "1000")))
	submitted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

	// What the master says changes while the document waits.
	inactive := setCashAccountActive(t, w.served, mandiri, false)
	res := cashTransfers.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

	if got := res.postingProblem(t).fields; !slices.Equal(got, []string{"destination_cash_account_id "}) {
		t.Errorf("fields = %v, want [destination_cash_account_id ]; body %s", got, res.body)
	}
	after := decodeInto[cashTransfer](t, cashTransfers.mustGet(t, w.srv.URL, w.admin, draft.ID))
	if after.Status != "SUBMITTED" || after.Number != nil || after.Version != submitted.Version {
		t.Errorf("after the refused post: %s %v v%d, want SUBMITTED without a number at v%d", after.Status, after.Number, after.Version, submitted.Version)
	}

	// The refusal took no number from the sequence: the post that follows is the first.
	setCashAccountActive(t, w.served, inactive, true)
	posted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if want := "TRF/BCA/2026/03/0001"; valueOf(posted.Number) != want {
		t.Errorf("number after the refused post = %v, want %s", posted.Number, want)
	}
}

func TestACashTransferDraftIsEditedAndDeletedOnlyAtItsCurrentVersionWhileDraft(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, transferBody(bank, mandiri, "2026-03-15", "1000")))

	replacement := withFee(transferBody(mandiri, kas, "2026-03-16", "300"), w.salaries, "50.5", "SOURCE")
	replacement["reference"] = " REF-1 "
	edited := decodeInto[cashTransfer](t, cashTransfers.must(t, http.StatusOK, "update", cashTransfers.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replacement)))
	if edited.SourceCashAccount.Code != "MDR" || edited.DestCashAccount.Code != "KAS" || edited.DocumentDate != "2026-03-16" || edited.Amount != "300" ||
		edited.Reference != "REF-1" || edited.OutflowAmount != "350.5" || edited.InflowAmount != "300" ||
		edited.Version != draft.Version+1 || edited.Trail.UpdatedBy.Email != adminEmail {
		t.Errorf("edited = %+v, want everything replaced, 350.5 out, 300 in and the version moved on", edited)
	}
	unfee := decodeInto[cashTransfer](t, cashTransfers.must(t, http.StatusOK, "update", cashTransfers.update(t, w.srv.URL, w.admin, edited.ID, edited.Version, transferBody(mandiri, kas, "2026-03-16", "300"))))
	if unfee.FeeAccount != nil || unfee.OutflowAmount != "300" {
		t.Errorf("after dropping the fee = %+v, want no fee and 300 out", unfee)
	}

	// The version the editor read is stale now: nothing of the stale edit may land.
	stale := cashTransfers.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, transferBody(bank, mandiri, "2026-03-20", "1000"))
	if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
		t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
	}
	if res := cashTransfers.remove(t, w.srv.URL, w.admin, draft.ID, draft.Version); res.status != http.StatusConflict {
		t.Errorf("stale delete: status %d, want 409", res.status)
	}

	submitted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "submit", unfee.ID, unfee.Version))
	if res := cashTransfers.update(t, w.srv.URL, w.admin, submitted.ID, submitted.Version, replacement); res.status != http.StatusConflict {
		t.Errorf("update of a SUBMITTED: status %d, want 409", res.status)
	}
	if res := cashTransfers.remove(t, w.srv.URL, w.admin, submitted.ID, submitted.Version); res.status != http.StatusConflict {
		t.Errorf("delete of a SUBMITTED: status %d, want 409", res.status)
	}
	back := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))
	if res := cashTransfers.remove(t, w.srv.URL, w.admin, back.ID, back.Version); res.status != http.StatusNoContent {
		t.Fatalf("delete of a DRAFT: status %d body %s, want 204", res.status, res.body)
	}
	if res := cashTransfers.get(t, w.srv.URL, w.admin, back.ID); res.status != http.StatusNotFound {
		t.Errorf("get after delete: status %d, want 404", res.status)
	}
}

// A Transfer's Cash Accounts keep their Account once it names them, on either side.
func TestACashAccountKeepsItsAccountOnceACashTransferNamesIt(t *testing.T) {
	for _, side := range []string{"source", "destination"} {
		t.Run(side, func(t *testing.T) {
			w := newWorld(t)
			bank, mandiri := w.twoBanks(t)
			named := map[string]cashAccount{"source": bank, "destination": mandiri}[side]
			cashTransfers.mustCreate(t, w.srv.URL, w.admin, transferBody(bank, mandiri, "2026-03-15", "1000"))

			res := updateCashAccount(t, w.served, w.admin, named.ID, map[string]any{
				"name": named.Name, "kind": named.Kind, "account_id": w.createBankAsset(t, "1104", "Bank Cadangan").ID, "allow_overdraft": false, "is_active": true,
				"bank_name": named.BankName, "account_number": named.AccountNumber, "account_holder": named.AccountHolder, "version": named.Version,
			})
			if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
				t.Errorf("move the Account of the %s of a Transfer: invalid fields = %v, want [account_id]; body %s", side, got, res.body)
			}
		})
	}
}

// transferOf is a Transfer of amount from source to destination on date, submitted: submit does not
// look at the balance.
func (w world) transferOf(t *testing.T, source, destination cashAccount, date, amount string) cashTransfer {
	t.Helper()
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, transferBody(source, destination, date, amount)))
	return decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
}

func (w world) assertNegativeBalance(t *testing.T, res response, field string, wantInMessage ...string) {
	t.Helper()
	if want := []string{field + " CASH_BALANCE_NEGATIVE"}; !slices.Equal(res.postingProblem(t).fields, want) {
		t.Fatalf("fields = %v, want %v; body %s", res.postingProblem(t).fields, want, res.body)
	}
	message := res.postingMessage(t, field)
	for _, part := range wantInMessage {
		if !strings.Contains(message, part) {
			t.Errorf("message = %q, want it to name %q", message, part)
		}
	}
}

// The source side of a Transfer is held to the balance rule when it is posted, with the fee the
// source bears counted in what leaves: 1.000.000 is there, 1.000.000 + 6.500 is not.
func TestPostingACashTransferThatTakesTheSourceBelowZeroIsRefusedNamingTheCashAccountDateAndShortfall(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiri := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1102", "Bank Mandiri")))
	w.fundCash(t, "2026-03-10", "1000000")
	plain := w.transferOf(t, bank, mandiri, "2026-03-15", "1500000")

	res := cashTransfers.transition(t, w.srv.URL, w.admin, "post", plain.ID, plain.Version)

	w.assertNegativeBalance(t, res, "source_cash_account_id", "BCA", "15 Mar 2026", "500.000,00")
	if after := decodeInto[cashTransfer](t, cashTransfers.mustGet(t, w.srv.URL, w.admin, plain.ID)); after.Status != "SUBMITTED" || after.Number != nil {
		t.Errorf("after the refused post: %s %v, want SUBMITTED without a number", after.Status, after.Number)
	}

	// Exactly what is there passes; the fee the source bears is one rupiah over, the fee the destination bears is not.
	feeBody := func(bearer string) map[string]any {
		return withFee(transferBody(bank, mandiri, "2026-03-15", "1000000"), w.salaries, "6500", bearer)
	}
	bySource := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, feeBody("SOURCE")))
	bySource = decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "submit", bySource.ID, bySource.Version))
	res = cashTransfers.transition(t, w.srv.URL, w.admin, "post", bySource.ID, bySource.Version)
	w.assertNegativeBalance(t, res, "source_cash_account_id", "BCA", "15 Mar 2026", "6.500,00")

	byDestination := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, feeBody("DESTINATION")))
	posted := decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, byDestination.ID, byDestination.Version))
	if posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED for 1000000 out of 1000000", posted.Status)
	}
}

// A Transfer dated back is held to every later date its source moves on, as a Kas Keluar is.
func TestPostingABackdatedCashTransferIsRefusedForTheFirstLaterDateItTakesTheSourceBelowZero(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiri := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1102", "Bank Mandiri")))
	w.fundCash(t, "2026-03-01", "1000000")
	w.spendAndPost(t, bank, "2026-03-20", "900000")
	w.fundCash(t, "2026-03-30", "1000000")
	backdated := w.transferOf(t, bank, mandiri, "2026-03-05", "600000")

	res := cashTransfers.transition(t, w.srv.URL, w.admin, "post", backdated.ID, backdated.Version)

	w.assertNegativeBalance(t, res, "source_cash_account_id", "BCA", "20 Mar 2026", "500.000,00")
}

// Voiding takes what the destination received out of it again on the void date, so the
// destination is held to the rule from then on: here MDR spent the 1.000.000 it received.
func TestVoidingACashTransferThatTakesTheDestinationBelowZeroIsRefusedNamingTheFirstDate(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
	mandiri := createCashAccount(t, w.served, bca("MDR", mandiriAsset))
	w.fundCash(t, "2026-03-01", "5000000")
	feeBorne := withFee(transferBody(bank, mandiri, "2026-03-10", "1000000"), w.salaries, "6500", "DESTINATION")
	draft := decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, feeBorne))
	received := decodeInto[cashTransfer](t, cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
	w.spendAndPost(t, mandiri, "2026-03-12", "600000")

	// MDR holds 993.500 and spent 600.000: voiding its 993.500 leaves it 600.000 short from 12 March.
	res := cashTransfers.void(t, w.srv.URL, w.admin, received.ID, received.Version, "2026-03-10", "Salah rekening")

	w.assertNegativeBalance(t, res, "destination_cash_account_id", "MDR", "12 Mar 2026", "600.000,00")
	if after := decodeInto[cashTransfer](t, cashTransfers.mustGet(t, w.srv.URL, w.admin, received.ID)); after.Status != "POSTED" {
		t.Errorf("after the refused void: %s, want POSTED", after.Status)
	}

	// Once MDR is spent no more than it has after the void, the void passes: only 993.500 comes out.
	w.fund(t, mandiriAsset, "2026-03-13", "600000")
	voided := decodeInto[cashTransfer](t, cashTransfers.mustVoid(t, w.srv.URL, w.admin, received.ID, received.Version, "2026-03-13", "Salah rekening"))
	if voided.Status != "VOIDED" {
		t.Errorf("status = %s, want VOIDED", voided.Status)
	}
}

// A Cash Account that may overdraw is left out of the rule on either side.
func TestACashTransferIsNotHeldToTheBalanceOfACashAccountThatMayOverdraw(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	mandiri := createCashAccount(t, w.served, bca("MDR", w.createBankAsset(t, "1102", "Bank Mandiri")))
	submitted := w.transferOf(t, bank, mandiri, "2026-03-15", "1500000")
	if res := cashTransfers.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version); res.status != http.StatusUnprocessableEntity {
		t.Fatalf("post without overdraft: status %d, want 422; body %s", res.status, res.body)
	}
	res := updateCashAccount(t, w.served, w.admin, bank.ID, map[string]any{
		"name": bank.Name, "kind": bank.Kind, "account_id": bank.Account.ID, "allow_overdraft": true, "is_active": true,
		"bank_name": bank.BankName, "account_number": bank.AccountNumber, "account_holder": bank.AccountHolder, "version": bank.Version,
	})
	if res.status != http.StatusOK {
		t.Fatalf("allow overdraft: status %d body %s", res.status, res.body)
	}

	posted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))

	if posted.Status != "POSTED" {
		t.Errorf("status = %s, want POSTED on a source that may overdraw", posted.Status)
	}
	// MDR now holds 1.500.000 and has no overdraft: the void of what it received takes it to zero, not below.
	voided := decodeInto[cashTransfer](t, cashTransfers.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-16", "Salah"))
	if voided.Status != "VOIDED" {
		t.Errorf("status = %s, want VOIDED", voided.Status)
	}
}

func TestAPeriodHeldOpenBySubmittedCashTransfersIsRefusedNamingThem(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	w.transferOf(t, bank, mandiri, "2026-01-20", "1000")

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
	if !slices.Equal(problem.PendingDocuments, []pendingDocument{{"CASH_TRANSFER", 1}}) || !strings.Contains(problem.Detail, "1 Transfer Kas/Bank") {
		t.Errorf("pending = %+v detail %q, want the Transfer Kas/Bank counted", problem.PendingDocuments, problem.Detail)
	}
}

func TestCashTransfersNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	w := newWorld(t)
	p := func(action string) string { return "cash_transfer." + action }
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {p("read")}})
	grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {p("read"), p("create"), p("submit")}})
	grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {p("read"), p("post")}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank, mandiri := w.twoBanks(t)
	reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
	reviewer, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
	body := transferBody(bank, mandiri, "2026-03-15", "1000")

	if res := cashTransfers.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
		t.Errorf("create with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers), nil, warehouse); res.status != http.StatusForbidden {
		t.Errorf("list without %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers)+"/form-options", nil, reader); res.status != http.StatusForbidden {
		t.Errorf("form options with only %s: status %d, want 403", p("read"), res.status)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers), nil); res.status != http.StatusUnauthorized {
		t.Errorf("list without a Session: status %d, want 401", res.status)
	}
	draft := decodeInto[cashTransfer](t, cashTransfers.must(t, http.StatusCreated, "create", cashTransfers.create(t, w.srv.URL, cashier, body)))
	if res := cashTransfers.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
		t.Errorf("submit with only %s: status %d, want 403", p("post"), res.status)
	}
	submitted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
	if res := cashTransfers.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
		t.Errorf("post with only %s: status %d, want 403", p("submit"), res.status)
	}
	posted := decodeInto[cashTransfer](t, cashTransfers.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
	if posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.SubmittedBy == nil || posted.Trail.SubmittedBy.Email != "kasir@jsm.co.id" {
		t.Errorf("posted trail = submitted by %v, posted by %v, want the cashier then the reviewer", posted.Trail.SubmittedBy, posted.Trail.PostedBy)
	}
	if res := cashTransfers.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusForbidden {
		t.Errorf("void with only %s: status %d, want 403", p("post"), res.status)
	}
	if res := cashTransfers.void(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusOK {
		t.Errorf("void by the administrator: status %d body %s, want 200", res.status, res.body)
	}
}

func TestCashTransfersAreListedPerStatusDateAndEitherCashAccount(t *testing.T) {
	w := newWorld(t)
	bank, mandiri := w.twoBanks(t)
	kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
	mk := func(from, to cashAccount, date, reference string) cashTransfer {
		body := transferBody(from, to, date, "100")
		body["reference"] = reference
		return decodeInto[cashTransfer](t, cashTransfers.mustCreate(t, w.srv.URL, w.admin, body))
	}
	march := mk(bank, mandiri, "2026-03-05", "Maret")
	mk(mandiri, kas, "2026-04-05", "April")
	mk(kas, bank, "2026-03-20", "Kas")
	cashTransfers.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)
	names := func(query string) string {
		res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers)+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		page := decodeInto[struct {
			Items []cashTransfer `json:"items"`
			Total int            `json:"total"`
		}](t, res)
		out := ""
		for _, i := range page.Items {
			out += i.Reference + ","
		}
		return out + "=" + strconv.Itoa(page.Total)
	}
	for query, want := range map[string]string{
		"":                            "April,Kas,Maret,=3",
		"?cash_account_id=" + bank.ID: "Kas,Maret,=2",
		"?cash_account_id=" + kas.ID:  "April,Kas,=2",
		"?status=POSTED":              "Maret,=1",
		"?status=DRAFT&cash_account_id=" + mandiri.ID: "April,=1",
		"?date_from=2026-03-10&date_to=2026-04-30":    "April,Kas,=2",
	} {
		if got := names(query); got != want {
			t.Errorf("list%s = %s, want %s", query, got, want)
		}
	}
}

func TestCashTransferFormAndFilterOptionsOfferWhatTheFormMayChooseFrom(t *testing.T) {
	w := newWorld(t)
	grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {"cash_transfer.read"}})
	grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
	bank, _ := w.twoBanks(t)
	createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
	setCashAccountActive(t, w.served, bank, false)

	form := decodeInto[struct {
		Currency     currency `json:"currency"`
		CashAccounts []struct {
			Code string `json:"code"`
		} `json:"cash_accounts"`
		FeeAccounts []ref `json:"fee_accounts"`
		CostCenters []ref `json:"cost_centers"`
	}](t, call(t, http.MethodGet, w.srv.URL+string(cashTransfers)+"/form-options", nil, w.admin))
	codes := ""
	for _, c := range form.CashAccounts {
		codes += c.Code + ","
	}
	feeCodes := ""
	for _, a := range form.FeeAccounts {
		feeCodes += a.Code + ","
	}
	if form.Currency.Code != "IDR" || codes != "KAS,MDR," || feeCodes != "6101,6201," || len(form.CostCenters) != 1 {
		t.Errorf("form options = %s / %s / %d cost centers, want IDR with active KAS,MDR, the expenses 6101,6201 and BPO", codes, feeCodes, len(form.CostCenters))
	}

	res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers)+"/filter-options", nil, loginAs(t, w.srv.URL, "pembaca@jsm.co.id"))
	if res.status != http.StatusOK {
		t.Fatalf("filter options with cash_transfer.read: status %d body %s, want 200", res.status, res.body)
	}
	options := decodeInto[struct {
		CashAccounts []struct {
			Code string `json:"code"`
		} `json:"cash_accounts"`
	}](t, res)
	got := ""
	for _, c := range options.CashAccounts {
		got += c.Code + ","
	}
	if got != "BCA,KAS,MDR," {
		t.Errorf("filter cash accounts = %s, want every Cash Account by code, the inactive BCA too", got)
	}
	if res := call(t, http.MethodGet, w.srv.URL+string(cashTransfers)+"/filter-options", nil, loginAs(t, w.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
		t.Errorf("filter options without cash_transfer.read: status %d, want 403", res.status)
	}
}
