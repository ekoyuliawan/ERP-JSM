// Kas Keluar and Kas Masuk are one shape that moves money out of or into a Cash Account (ADR
// 0017), so each of their business rules below is one test run for both kinds, each with its own
// literal Accounts, sides, amounts and Indonesian wording in cashKind. documents_test.go's
// documentKinds table shares the generic, domain-free shape every Source Document has.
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

const (
	cashDisbursements documentClient = "/api/v1/cash-disbursements"
	cashReceipts      documentClient = "/api/v1/cash-receipts"
)

// cashKind is everything that tells a Kas Keluar from a Kas Masuk in these tests.
type cashKind struct {
	name       string
	client     documentClient
	source     string
	permission string
	prefix     string
	// counterparty is the field of who the money moved with: payee or payer.
	counterparty string
	// side is a line's default side, against the other.
	side, against string
	// passing is an Account a line on side passes every rule on; offset one for a line against it.
	passing, offset func(w world) account
	cycle           cashCycle
}

// cashCycle is the document a kind's cycle test posts: a costed main line on side and an offset
// line against it, and the Journal Entry that must come of them.
type cashCycle struct {
	main                            func(w world) account
	mainAmount, mainDescription     string
	offset                          func(w world) account
	offsetAmount, offsetDescription string
	counterparty, reference         string
	notes, netTotal                 string
	wantLines, wantReversal         string
}

var kasKeluar = cashKind{
	name: "Kas Keluar", client: cashDisbursements, source: "CASH_DISBURSEMENT", permission: "cash_disbursement", prefix: "BKK",
	counterparty: "payee", side: "DEBIT", against: "CREDIT",
	passing: func(w world) account { return w.salaries },
	offset:  func(w world) account { return w.revenue },
	cycle: cashCycle{
		main: func(w world) account { return w.rent }, mainAmount: "1500000", mainDescription: "Sewa Maret",
		// A refund the landlord gives back is a line against the grain: Kredit on a Kas Keluar.
		offset: func(w world) account { return w.salaries }, offsetAmount: "200000", offsetDescription: "Potongan sewa",
		counterparty: "PT Sewa Gedung", reference: "CEK-0042", notes: "Sewa kantor Maret", netTotal: "1300000",
		wantLines: "6201 DEBIT IDR@1 1500000=1500000 BPO Sewa Maret; " +
			"6101 CREDIT IDR@1 200000=200000 - Potongan sewa; " +
			"1101 CREDIT IDR@1 1300000=1300000 - -; ",
		wantReversal: "6201 CREDIT IDR@1 1500000=1500000 BPO Sewa Maret; " +
			"6101 DEBIT IDR@1 200000=200000 - Potongan sewa; " +
			"1101 DEBIT IDR@1 1300000=1300000 - -; ",
	},
}

var kasMasuk = cashKind{
	name: "Kas Masuk", client: cashReceipts, source: "CASH_RECEIPT", permission: "cash_receipt", prefix: "BKM",
	counterparty: "payer", side: "CREDIT", against: "DEBIT",
	passing: func(w world) account { return w.revenue },
	offset:  func(w world) account { return w.salaries },
	cycle: cashCycle{
		main: func(w world) account { return w.revenue }, mainAmount: "250000", mainDescription: "Jasa giro",
		// The bank's own withholding on a jasa giro is a line against the grain: Debit on a Kas Masuk.
		offset: func(w world) account { return w.salaries }, offsetAmount: "50000", offsetDescription: "Pajak jasa giro",
		counterparty: "Bank BCA", reference: "REK-0042", notes: "Jasa giro Maret", netTotal: "200000",
		wantLines: "4101 CREDIT IDR@1 250000=250000 BPO Jasa giro; " +
			"6101 DEBIT IDR@1 50000=50000 - Pajak jasa giro; " +
			"1101 DEBIT IDR@1 200000=200000 - -; ",
		wantReversal: "4101 DEBIT IDR@1 250000=250000 BPO Jasa giro; " +
			"6101 CREDIT IDR@1 50000=50000 - Pajak jasa giro; " +
			"1101 CREDIT IDR@1 200000=200000 - -; ",
	},
}

// forEachCashKind runs test once for Kas Keluar and once for Kas Masuk.
func forEachCashKind(t *testing.T, test func(t *testing.T, k cashKind)) {
	t.Helper()
	for _, k := range []cashKind{kasKeluar, kasMasuk} {
		t.Run(k.name, func(t *testing.T) { test(t, k) })
	}
}

// body is a document of the kind on the Cash Account c with counterparty.
func (k cashKind) body(c cashAccount, date, counterparty string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{"cash_account_id": c.ID, "document_date": date, k.counterparty: counterparty, "lines": lines}
}

// line is a row on the kind's default side; againstLine one on the other.
func (k cashKind) line(a account, amount, description string) map[string]any {
	return cashLine(a, k.side, amount, description)
}

func (k cashKind) againstLine(a account, amount, description string) map[string]any {
	return cashLine(a, k.against, amount, description)
}

// passingLine is a line that passes every rule of the kind.
func (k cashKind) passingLine(w world) map[string]any {
	return k.line(k.passing(w), "10", "Biaya")
}

func (k cashKind) number(rest string) string { return k.prefix + "/" + rest }

func cashLine(a account, side, amount, description string) map[string]any {
	return map[string]any{"account_id": a.ID, "side": side, "amount": amount, "description": description}
}

type cashMovementLine struct {
	LineNo      int         `json:"line_no"`
	Account     ref         `json:"account"`
	AccountType string      `json:"account_type"`
	Description string      `json:"description"`
	Side        string      `json:"side"`
	Amount      string      `json:"amount"`
	CostCenter  *costCenter `json:"cost_center"`
}

// cashMovement is a Kas Keluar or Kas Masuk as the API answers it; only the kind's own one of
// Payee and Payer may be there (counterpartyOf).
type cashMovement struct {
	ID           string             `json:"id"`
	DraftCode    string             `json:"draft_code"`
	Number       *string            `json:"number"`
	Status       string             `json:"status"`
	CashAccount  ref                `json:"cash_account"`
	DocumentDate string             `json:"document_date"`
	Payee        string             `json:"payee"`
	Payer        string             `json:"payer"`
	Reference    string             `json:"reference"`
	Notes        string             `json:"notes"`
	Currency     currency           `json:"currency"`
	ExchangeRate string             `json:"exchange_rate"`
	Lines        []cashMovementLine `json:"lines"`
	NetTotal     string             `json:"net_total"`
	Version      int                `json:"version"`
	Trail        documentTrail      `json:"trail"`
}

// counterpartyOf is who d names under the kind's own key; a name under the other kind's key is
// answered as such, so no comparison with a plain name passes on it.
func (k cashKind) counterpartyOf(d cashMovement) string {
	own, other := d.Payee, d.Payer
	if k.counterparty == "payer" {
		own, other = other, own
	}
	if other != "" {
		return "under the other kind's key: " + other
	}
	return own
}

// A Cash Account counts its Kas Masuk vouchers apart from its Kas Keluar ones: each document type
// has its own sequence on the account, so both start at 0001 in the same month.
func TestAKasMasukAndAKasKeluarOnTheSameCashAccountAreNumberedApart(t *testing.T) {
	w := newWorld(t)
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	w.fundCash(t, "2026-01-01", enough)

	disbursement := decodeInto[cashMovement](t, cashDisbursements.mustCreate(t, w.srv.URL, w.admin,
		kasKeluar.body(bank, "2026-03-10", "", withCostCenter(kasKeluar.passingLine(w), w.bpo))))
	receipt := decodeInto[cashMovement](t, cashReceipts.mustCreate(t, w.srv.URL, w.admin,
		kasMasuk.body(bank, "2026-03-10", "", withCostCenter(kasMasuk.passingLine(w), w.bpo))))

	paidOut := decodeInto[cashMovement](t, cashDisbursements.mustSubmitAndPost(t, w.srv.URL, w.admin, disbursement.ID, disbursement.Version))
	paidIn := decodeInto[cashMovement](t, cashReceipts.mustSubmitAndPost(t, w.srv.URL, w.admin, receipt.ID, receipt.Version))
	if valueOf(paidOut.Number) != "BKK/BCA/2026/03/0001" || valueOf(paidIn.Number) != "BKM/BCA/2026/03/0001" {
		t.Errorf("numbers = %s and %s, want BKK/BCA/2026/03/0001 beside BKM/BCA/2026/03/0001",
			valueOf(paidOut.Number), valueOf(paidIn.Number))
	}
}

// "Perlu diperiksa" names only the lines on Pendapatan and Beban, so each line says its Account's type.
func TestEachCashMovementLineNamesTheTypeOfItsAccount(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		var lines []map[string]any
		for _, a := range []account{w.receivables, w.outputVAT, w.openingEquity, w.revenue, w.salaries} {
			lines = append(lines, k.line(a, "1", "Tipe"))
		}
		created := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, k.body(bank, "2026-03-10", "", lines...)))

		got := decodeInto[cashMovement](t, k.client.get(t, w.srv.URL, w.admin, created.ID))

		var types []string
		for _, l := range got.Lines {
			types = append(types, l.AccountType)
		}
		if want := []string{"ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"}; !slices.Equal(types, want) {
			t.Errorf("account types = %v, want %v", types, want)
		}
	})
}

// One kind's document is no document of the other kind, though both are kept in one table.
func TestACashMovementIsNotFoundAsTheOtherKind(t *testing.T) {
	for _, pair := range [][2]cashKind{{kasMasuk, kasKeluar}, {kasKeluar, kasMasuk}} {
		k, other := pair[0], pair[1]
		t.Run(k.name, func(t *testing.T) {
			w := newWorld(t)
			bank := createCashAccount(t, w.served, bca("BCA", w.cash))
			body := k.body(bank, "2026-03-10", "", k.passingLine(w))
			doc := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, body))
			as := " a " + k.name + " as a " + other.name

			if res := other.client.get(t, w.srv.URL, w.admin, doc.ID); res.status != http.StatusNotFound {
				t.Errorf("get%s: status %d, want 404", as, res.status)
			}
			if res := other.client.update(t, w.srv.URL, w.admin, doc.ID, doc.Version, other.body(bank, "2026-03-11", "", other.passingLine(w))); res.status != http.StatusNotFound {
				t.Errorf("update%s: status %d body %s, want 404", as, res.status, res.body)
			}
			if res := other.client.transition(t, w.srv.URL, w.admin, "submit", doc.ID, doc.Version); res.status != http.StatusNotFound {
				t.Errorf("submit%s: status %d body %s, want 404", as, res.status, res.body)
			}
			if res := other.client.remove(t, w.srv.URL, w.admin, doc.ID, doc.Version); res.status != http.StatusNotFound {
				t.Errorf("delete%s: status %d body %s, want 404", as, res.status, res.body)
			}
			if after := decodeInto[cashMovement](t, k.client.mustGet(t, w.srv.URL, w.admin, doc.ID)); after.Status != "DRAFT" || after.Version != doc.Version {
				t.Errorf("the %s after: %s v%d, want the DRAFT unchanged at v%d", k.name, after.Status, after.Version, doc.Version)
			}
			if total := decodeInto[struct {
				Total int `json:"total"`
			}](t, call(t, http.MethodGet, w.srv.URL+string(other.client), nil, w.admin)).Total; total != 0 {
				t.Errorf("%s listed = %d, want 0", other.name, total)
			}
		})
	}
}

func TestACashMovementRunsItsCycleAndPostsItsNetTotalToTheCashAccountNumberedPerCashAccount(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		c := k.cycle
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		mandiriAccount := w.createBankAsset(t, "1102", "Bank Mandiri")
		mandiri := createCashAccount(t, w.served, bca("MDR", mandiriAccount))
		w.fundCash(t, "2026-01-01", enough)
		w.fund(t, mandiriAccount, "2026-01-01", enough)

		main := withCostCenter(k.line(c.main(w), c.mainAmount, c.mainDescription), w.bpo)
		offset := k.againstLine(c.offset(w), c.offsetAmount, c.offsetDescription)
		body := k.body(bank, "2026-03-31", c.counterparty, main, offset)
		body["reference"] = c.reference
		body["notes"] = c.notes
		draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, body))

		if draft.Status != "DRAFT" || draft.Number != nil || draft.NetTotal != c.netTotal || draft.CashAccount.Code != "BCA" ||
			k.counterpartyOf(draft) != c.counterparty || draft.Reference != c.reference || draft.Currency.Code != "IDR" || draft.ExchangeRate != "1" {
			t.Errorf("draft = %+v, want a DRAFT without a number, net total %s on BCA, in IDR at 1", draft, c.netTotal)
		}

		first := k.number("BCA/2026/03/0001")
		posted := decodeInto[cashMovement](t, k.client.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
		if posted.Status != "POSTED" || valueOf(posted.Number) != first || posted.NetTotal != c.netTotal {
			t.Errorf("posted = %s %s net %s, want POSTED as %s net %s", posted.Status, valueOf(posted.Number), posted.NetTotal, first, c.netTotal)
		}
		entry := posted.Trail.JournalEntry
		if entry == nil {
			t.Fatalf("posted %s has no Journal Entry; body %+v", k.name, posted)
		}
		if entry.SourceType != k.source || entry.SourceNumber != first || entry.EntryDate != "2026-03-31" {
			t.Errorf("entry = %s %s on %s, want %s %s on 2026-03-31", entry.SourceType, entry.SourceNumber, entry.EntryDate, k.source, first)
		}
		if got := entryLineSummary(entry.Lines); got != c.wantLines {
			t.Errorf("entry lines =\n%s\nwant\n%s", got, c.wantLines)
		}

		// Each Cash Account counts its vouchers by itself, and a month starts again from 1.
		small := func(on cashAccount, date string) cashMovement {
			return decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin,
				k.body(on, date, "", withCostCenter(k.line(c.main(w), "10", "Kecil"), w.bpo))))
		}
		second, other, april := small(bank, "2026-03-31"), small(mandiri, "2026-03-31"), small(bank, "2026-04-01")
		for _, n := range []struct {
			draft cashMovement
			want  string
		}{
			{second, k.number("BCA/2026/03/0002")}, {other, k.number("MDR/2026/03/0001")}, {april, k.number("BCA/2026/04/0001")},
		} {
			got := decodeInto[cashMovement](t, k.client.mustSubmitAndPost(t, w.srv.URL, w.admin, n.draft.ID, n.draft.Version))
			if valueOf(got.Number) != n.want {
				t.Errorf("number of %s = %s, want %s", n.draft.CashAccount.Code, valueOf(got.Number), n.want)
			}
		}

		voided := decodeInto[cashMovement](t, k.client.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-04-02", "Salah input"))
		if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil || voided.Trail.ReversalJournalEntry.EntryDate != "2026-04-02" {
			t.Fatalf("voided = %s with reversal %+v, want VOIDED with a Jurnal Pembalik on 2026-04-02", voided.Status, voided.Trail.ReversalJournalEntry)
		}
		if got := entryLineSummary(voided.Trail.ReversalJournalEntry.Lines); got != c.wantReversal {
			t.Errorf("reversal lines =\n%s\nwant\n%s", got, c.wantReversal)
		}
		if res := k.client.get(t, w.srv.URL, w.admin, draft.ID); res.status != http.StatusOK {
			t.Errorf("get after void: status %d, want 200", res.status)
		}
	})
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

func TestACashMovementIsRefusedAtSubmitForWhatItsRulesDemandAllAtOnce(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		mandiriAsset := w.createBankAsset(t, "1102", "Bank Mandiri")
		createCashAccount(t, w.served, bca("MDR", mandiriAsset))
		closed := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1103", "Kas Kecil")))
		setCashAccountActive(t, w.served, closed, false)
		costed := func() map[string]any { return withCostCenter(k.line(w.rent, "100", "Sewa"), w.bpo) }
		on := func(c cashAccount, lines ...map[string]any) map[string]any {
			return k.body(c, "2026-03-15", "", lines...)
		}

		cases := []struct {
			name       string
			body       map[string]any
			wantFields []string
			message    [2]string // field, text its message must hold
		}{
			{"no lines", on(bank), []string{"net_total "}, [2]string{"net_total", "lebih dari 0"}},
			{"lines netting to zero", on(bank, costed(), k.againstLine(w.salaries, "100", "")), []string{"net_total "}, [2]string{"net_total", "lebih dari 0"}},
			{"lines netting below zero", on(bank, costed(), k.againstLine(w.salaries, "150", "")), []string{"net_total "}, [2]string{"net_total", "lebih dari 0"}},
			{
				"a control account", on(bank, costed(), k.line(w.receivables, "5", "")),
				[]string{"lines.1.account_id CONTROL_ACCOUNT"},
				[2]string{"lines.1.account_id", "1201"},
			},
			{
				"the Account of the Cash Account itself", on(bank, costed(), k.line(w.cash, "5", "")),
				[]string{"lines.1.account_id "},
				[2]string{"lines.1.account_id", "Transfer Kas/Bank"},
			},
			{
				"the Account of another Cash Account", on(bank, costed(), k.line(mandiriAsset, "5", "")),
				[]string{"lines.1.account_id "},
				[2]string{"lines.1.account_id", "MDR"},
			},
			{
				"a Cost Center left out where the Account requires one", on(bank, k.line(w.rent, "100", "")),
				[]string{"lines.0.cost_center_id DIMENSION_REQUIRED"},
				[2]string{"lines.0.cost_center_id", "Pusat Biaya"},
			},
			{"an inactive Cash Account", on(closed, costed()), []string{"cash_account_id "}, [2]string{"cash_account_id", "KAS"}},
			{
				"every rule at once", on(closed, k.line(w.rent, "100", ""), k.againstLine(w.receivables, "200", "")),
				[]string{"cash_account_id ", "net_total ", "lines.1.account_id CONTROL_ACCOUNT", "lines.0.cost_center_id DIMENSION_REQUIRED"},
				[2]string{"net_total", "lebih dari 0"},
			},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, tc.body))
				res := k.client.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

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
				if after := decodeInto[cashMovement](t, k.client.mustGet(t, w.srv.URL, w.admin, draft.ID)); after.Status != "DRAFT" || after.Version != draft.Version {
					t.Errorf("after the refused submit: %s v%d, want the DRAFT unchanged at v%d", after.Status, after.Version, draft.Version)
				}
			})
		}
	})
}

func TestPostingARefusedCashMovementChecksEverythingAgainAndKeepsItSubmitted(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		w.fundCash(t, "2026-01-01", enough)
		draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin,
			k.body(bank, "2026-03-15", "", withCostCenter(k.line(w.rent, "100", "Sewa"), w.bpo))))
		submitted := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))

		// What the master says changes while the document waits.
		inactive := setCashAccountActive(t, w.served, bank, false)
		res := k.client.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version)

		if got := res.postingProblem(t).fields; !slices.Equal(got, []string{"cash_account_id "}) {
			t.Errorf("fields = %v, want [cash_account_id ]; body %s", got, res.body)
		}
		after := decodeInto[cashMovement](t, k.client.mustGet(t, w.srv.URL, w.admin, draft.ID))
		if after.Status != "SUBMITTED" || after.Number != nil || after.Version != submitted.Version {
			t.Errorf("after the refused post: %s %v v%d, want SUBMITTED without a number at v%d", after.Status, after.Number, after.Version, submitted.Version)
		}

		// The refusal took no number from the sequence: the post that follows is the first.
		setCashAccountActive(t, w.served, inactive, true)
		posted := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
		if want := k.number("BCA/2026/03/0001"); valueOf(posted.Number) != want {
			t.Errorf("number after the refused post = %v, want %s", posted.Number, want)
		}
	})
}

func TestACashMovementDraftIsRefusedForWhatNoDraftMayHold(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		good := func() map[string]any { return k.line(k.passing(w), "100", "Biaya") }
		on := func(counterparty string, lines ...map[string]any) map[string]any {
			return k.body(bank, "2026-03-15", counterparty, lines...)
		}
		missing := "00000000-0000-7000-8000-000000000000"

		cases := []struct {
			name       string
			body       map[string]any
			wantFields []string
		}{
			{"nothing filled in", map[string]any{"lines": []map[string]any{}}, []string{"cash_account_id", "document_date"}},
			{"an unknown Cash Account", func() map[string]any {
				b := on("", good())
				b["cash_account_id"] = missing
				return b
			}(), []string{"cash_account_id"}},
			{"more lines than a document may hold", on("", slices.Repeat([]map[string]any{good()}, core.MaxDocumentLines+1)...), []string{"lines"}},
			{"too long a " + k.counterparty, on(strings.Repeat("a", 101), good()), []string{k.counterparty}},
			{
				"a line without Account, Side or amount above zero", on("", map[string]any{"amount": "0", "side": "SIDEWAYS"}),
				[]string{"lines.0.account_id", "lines.0.amount", "lines.0.side"},
			},
			{"a negative amount", on("", k.line(k.passing(w), "-5", "")), []string{"lines.0.amount"}},
			{"too many decimals for the currency", on("", k.line(k.passing(w), "1.234567", "")), []string{"lines.0.amount"}},
			{"an unknown Account", on("", map[string]any{"account_id": missing, "side": k.side, "amount": "5"}), []string{"lines.0.account_id"}},
			{
				"an unknown Cost Center", on("", map[string]any{"account_id": k.passing(w).ID, "side": k.side, "amount": "5", "cost_center_id": missing}),
				[]string{"lines.0.cost_center_id"},
			},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				res := k.client.create(t, w.srv.URL, w.admin, tc.body)
				if got := res.invalidFields(t); !slices.Equal(got, tc.wantFields) {
					t.Errorf("invalid fields = %v, want %v; body %s", got, tc.wantFields, res.body)
				}
			})
		}
		if total := decodeInto[struct {
			Total int `json:"total"`
		}](t, call(t, http.MethodGet, w.srv.URL+string(k.client), nil, w.admin)).Total; total != 0 {
			t.Errorf("total after the refused drafts = %d, want 0", total)
		}
	})
}

func TestACashMovementDraftIsEditedAndDeletedOnlyAtItsCurrentVersionWhileDraft(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
		draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin,
			k.body(bank, "2026-03-15", "Toko A", k.line(k.passing(w), "100", "Biaya"))))

		replacement := k.body(kas, "2026-03-16", " Toko B ", k.line(k.passing(w), "300", "Bonus"), k.againstLine(k.offset(w), "50.5", "Potongan"))
		edited := decodeInto[cashMovement](t, k.client.must(t, http.StatusOK, "update", k.client.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, replacement)))
		if edited.CashAccount.Code != "KAS" || edited.DocumentDate != "2026-03-16" || k.counterpartyOf(edited) != "Toko B" || len(edited.Lines) != 2 ||
			edited.NetTotal != "249.5" || edited.Version != draft.Version+1 || edited.Trail.UpdatedBy.Email != adminEmail {
			t.Errorf("edited = %+v, want everything replaced, net total 249.5 and the version moved on", edited)
		}

		// The version the editor read is stale now: nothing of the stale edit may land.
		stale := k.client.update(t, w.srv.URL, w.admin, draft.ID, draft.Version, k.body(bank, "2026-03-20", "", k.passingLine(w)))
		if stale.status != http.StatusConflict || stale.problemCode(t) != "VERSION_CONFLICT" {
			t.Errorf("stale update: status %d body %s, want 409 VERSION_CONFLICT", stale.status, stale.body)
		}
		if res := k.client.remove(t, w.srv.URL, w.admin, draft.ID, draft.Version); res.status != http.StatusConflict {
			t.Errorf("stale delete: status %d, want 409", res.status)
		}
		if got := decodeInto[cashMovement](t, k.client.mustGet(t, w.srv.URL, w.admin, draft.ID)); got.DocumentDate != "2026-03-16" {
			t.Errorf("after the stale writes the date = %s, want 2026-03-16", got.DocumentDate)
		}

		submitted := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, w.admin, "submit", edited.ID, edited.Version))
		if res := k.client.update(t, w.srv.URL, w.admin, submitted.ID, submitted.Version, replacement); res.status != http.StatusConflict {
			t.Errorf("update of a SUBMITTED: status %d, want 409", res.status)
		}
		if res := k.client.remove(t, w.srv.URL, w.admin, submitted.ID, submitted.Version); res.status != http.StatusConflict {
			t.Errorf("delete of a SUBMITTED: status %d, want 409", res.status)
		}

		back := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, w.admin, "return-to-draft", submitted.ID, submitted.Version))
		if res := k.client.remove(t, w.srv.URL, w.admin, back.ID, back.Version); res.status != http.StatusNoContent {
			t.Fatalf("delete of a DRAFT: status %d body %s, want 204", res.status, res.body)
		}
		if res := k.client.get(t, w.srv.URL, w.admin, back.ID); res.status != http.StatusNotFound {
			t.Errorf("get after delete: status %d, want 404", res.status)
		}
	})
}

func TestACashAccountKeepsItsAccountOnceACashMovementNamesIt(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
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

		k.client.mustCreate(t, w.srv.URL, w.admin, k.body(bank, "2026-03-15", "", k.passingLine(w)))

		// A free Account that fits: only the document stops the move.
		res := move(bank, w.createBankAsset(t, "1104", "Bank Cadangan"))
		if got := res.invalidFields(t); !slices.Equal(got, []string{"account_id"}) {
			t.Errorf("move the Account of a Cash Account a %s names: invalid fields = %v, want [account_id]; body %s", k.name, got, res.body)
		}
		if got := listCashAccounts(t, w.served, w.admin, "?is_active=true").Items; len(got) == 0 || got[0].Code != "BCA" || got[0].Account.ID != w.cash.ID {
			t.Errorf("Cash Accounts after the refused move = %+v, want BCA still on 1101", got)
		}
	})
}

func TestAPeriodHeldOpenBySubmittedCashMovementsIsRefusedNamingThem(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		draft := decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, k.body(bank, "2026-01-20", "", k.passingLine(w))))
		k.client.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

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
		if !slices.Equal(problem.PendingDocuments, []pendingDocument{{k.source, 1}}) || !strings.Contains(problem.Detail, "1 "+k.name) {
			t.Errorf("pending = %+v detail %q, want the %s counted", problem.PendingDocuments, problem.Detail, k.name)
		}
	})
}

func TestCashMovementsNeedTheirPermissionsAndTheAdministratorHasThemAll(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		p := func(action string) string { return k.permission + "." + action }
		grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {p("read")}})
		grantUser(t, w.Pool, "kasir@jsm.co.id", map[string][]string{"Kasir": {p("read"), p("create"), p("submit")}})
		grantUser(t, w.Pool, "pemeriksa@jsm.co.id", map[string][]string{"Pemeriksa": {p("read"), p("post")}})
		grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		w.fundCash(t, "2026-01-01", enough)
		reader, cashier := loginAs(t, w.srv.URL, "pembaca@jsm.co.id"), loginAs(t, w.srv.URL, "kasir@jsm.co.id")
		reviewer, warehouse := loginAs(t, w.srv.URL, "pemeriksa@jsm.co.id"), loginAs(t, w.srv.URL, "gudang@jsm.co.id")
		body := k.body(bank, "2026-03-15", "", k.passingLine(w))

		if res := k.client.create(t, w.srv.URL, reader, body); res.status != http.StatusForbidden {
			t.Errorf("create with only %s: status %d, want 403", p("read"), res.status)
		}
		if res := call(t, http.MethodGet, w.srv.URL+string(k.client), nil, warehouse); res.status != http.StatusForbidden {
			t.Errorf("list without %s: status %d, want 403", p("read"), res.status)
		}
		if res := call(t, http.MethodGet, w.srv.URL+string(k.client)+"/form-options", nil, reader); res.status != http.StatusForbidden {
			t.Errorf("form options with only %s: status %d, want 403", p("read"), res.status)
		}
		if res := call(t, http.MethodGet, w.srv.URL+string(k.client), nil); res.status != http.StatusUnauthorized {
			t.Errorf("list without a Session: status %d, want 401", res.status)
		}
		draft := decodeInto[cashMovement](t, k.client.must(t, http.StatusCreated, "create", k.client.create(t, w.srv.URL, cashier, body)))
		if res := k.client.transition(t, w.srv.URL, reviewer, "submit", draft.ID, draft.Version); res.status != http.StatusForbidden {
			t.Errorf("submit with only %s: status %d, want 403", p("post"), res.status)
		}
		submitted := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, cashier, "submit", draft.ID, draft.Version))
		if res := k.client.transition(t, w.srv.URL, cashier, "post", submitted.ID, submitted.Version); res.status != http.StatusForbidden {
			t.Errorf("post with only %s: status %d, want 403", p("submit"), res.status)
		}
		posted := decodeInto[cashMovement](t, k.client.mustTransition(t, w.srv.URL, reviewer, "post", submitted.ID, submitted.Version))
		if posted.Trail.PostedBy == nil || posted.Trail.PostedBy.Email != "pemeriksa@jsm.co.id" || posted.Trail.SubmittedBy == nil || posted.Trail.SubmittedBy.Email != "kasir@jsm.co.id" {
			t.Errorf("posted trail = submitted by %v, posted by %v, want the cashier then the reviewer", posted.Trail.SubmittedBy, posted.Trail.PostedBy)
		}
		if res := k.client.void(t, w.srv.URL, reviewer, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusForbidden {
			t.Errorf("void with only %s: status %d, want 403", p("post"), res.status)
		}
		if res := k.client.void(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah"); res.status != http.StatusOK {
			t.Errorf("void by the administrator: status %d body %s, want 200", res.status, res.body)
		}
	})
}

func TestCashMovementsAreListedPerStatusDateAndCashAccount(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		kas := createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
		w.fundCash(t, "2026-01-01", enough)
		mk := func(c cashAccount, date, counterparty string) cashMovement {
			return decodeInto[cashMovement](t, k.client.mustCreate(t, w.srv.URL, w.admin, k.body(c, date, counterparty, k.passingLine(w))))
		}
		march := mk(bank, "2026-03-05", "Maret")
		mk(bank, "2026-04-05", "April")
		mk(kas, "2026-03-20", "Kas")
		k.client.mustSubmitAndPost(t, w.srv.URL, w.admin, march.ID, march.Version)
		names := func(query string) string {
			res := call(t, http.MethodGet, w.srv.URL+string(k.client)+query, nil, w.admin)
			if res.status != http.StatusOK {
				t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
			}
			page := decodeInto[struct {
				Items []cashMovement `json:"items"`
				Total int            `json:"total"`
			}](t, res)
			out := ""
			for _, i := range page.Items {
				out += k.counterpartyOf(i) + "@" + i.CashAccount.Code + ","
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
	})
}

func TestCashMovementFilterOptionsOfferEveryCashAccountToAReaderOnly(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		grantUser(t, w.Pool, "pembaca@jsm.co.id", map[string][]string{"Pembaca": {k.permission + ".read"}})
		grantUser(t, w.Pool, "gudang@jsm.co.id", map[string][]string{"Staf Gudang": nil})
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))
		createCashAccount(t, w.served, pettyCash("KAS", w.createBankAsset(t, "1102", "Kas Kecil")))
		setCashAccountActive(t, w.served, bank, false)

		res := call(t, http.MethodGet, w.srv.URL+string(k.client)+"/filter-options", nil, loginAs(t, w.srv.URL, "pembaca@jsm.co.id"))
		if res.status != http.StatusOK {
			t.Fatalf("filter options with %s.read: status %d body %s, want 200", k.permission, res.status, res.body)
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
		if res := call(t, http.MethodGet, w.srv.URL+string(k.client)+"/filter-options", nil, loginAs(t, w.srv.URL, "gudang@jsm.co.id")); res.status != http.StatusForbidden {
			t.Errorf("filter options without %s.read: status %d, want 403", k.permission, res.status)
		}
	})
}
