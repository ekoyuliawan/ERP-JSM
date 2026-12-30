package httpserver_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

// incompleteDocument is what these tests read of a document with lines saved before it is complete.
type incompleteDocument struct {
	ID          string           `json:"id"`
	Status      string           `json:"status"`
	Version     int              `json:"version"`
	Provisional bool             `json:"provisional"`
	Lines       []map[string]any `json:"lines"`
	Deductions  []map[string]any `json:"deductions"`
	Total       any              `json:"total"`
	TotalPPN    any              `json:"total_ppn"`
	TotalPPh23  any              `json:"total_pph23"`
	TotalDebit  any              `json:"total_debit"`
	TotalCredit any              `json:"total_credit"`
	NetTotal    any              `json:"net_total"`
	Amount      any              `json:"amount"`
	PPNAmount   any              `json:"ppn_amount"`
}

type incompleteList struct {
	Items []struct {
		ID          string `json:"id"`
		Provisional bool   `json:"provisional"`
	} `json:"items"`
}

// savedIncomplete creates body, then answers the document as read back, checking the list marks it.
func (w world) savedIncomplete(t *testing.T, client documentClient, body map[string]any) incompleteDocument {
	t.Helper()
	created := decodeInto[incompleteDocument](t, client.mustCreate(t, w.srv.URL, w.admin, body))
	got := decodeInto[incompleteDocument](t, client.mustGet(t, w.srv.URL, w.admin, created.ID))
	if got.Status != "DRAFT" || !got.Provisional {
		t.Fatalf("saved %s, provisional %v, want a provisional DRAFT", got.Status, got.Provisional)
	}
	list := decodeInto[incompleteList](t, client.must(t, 200, "list", call(t, "GET", w.srv.URL+string(client), nil, w.admin)))
	for _, item := range list.Items {
		if item.ID == got.ID {
			if !item.Provisional {
				t.Errorf("the list does not mark %s as incomplete", got.ID)
			}
			return got
		}
	}
	t.Fatalf("%s is not in the list", got.ID)
	return got
}

// refusedSubmit submits got and wants exactly the fields named, leaving it a DRAFT.
func (w world) refusedSubmit(t *testing.T, client documentClient, got incompleteDocument, want ...string) {
	t.Helper()
	problem := client.transition(t, w.srv.URL, w.admin, "submit", got.ID, got.Version).postingProblem(t)
	fields := make([]string, 0, len(want))
	for _, f := range problem.fields {
		fields = append(fields, strings.TrimSuffix(f, " ")) // "field code", the code often empty
	}
	slices.Sort(fields)
	slices.Sort(want)
	if !slices.Equal(fields, want) {
		t.Errorf("violations = %q, want %q", fields, want)
	}
	if still := decodeInto[incompleteDocument](t, client.mustGet(t, w.srv.URL, w.admin, got.ID)); still.Status != "DRAFT" {
		t.Errorf("after the refusal: %s, want DRAFT", still.Status)
	}
}

func equalText(t *testing.T, what string, got any, want string) {
	t.Helper()
	if fmt.Sprint(got) != want {
		t.Errorf("%s = %v, want %s", what, got, want)
	}
}

func TestADraftAPBillIsSavedIncompleteAndCannotBeSubmitted(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	full := apLine(w.salaries, "Jasa", "1", "1000000", &w.ppn)
	noAccount := without(full, "account_id")
	noAccount["ppn_amount"] = "120000"
	body := apBillBody(v, "", "2026-03-10", "2026-03-10", full, map[string]any{"description": " "}, noAccount)
	body["deductions"] = []map[string]any{{"amount": "5000"}}

	got := w.savedIncomplete(t, apBills, body)

	if len(got.Lines) != 2 || len(got.Deductions) != 1 {
		t.Fatalf("%d lines and %d deductions, want 2 and 1: the empty line is not kept", len(got.Lines), len(got.Deductions))
	}
	equalText(t, "total", got.Total, "1110000")
	equalText(t, "total_ppn", got.TotalPPN, "110000")
	line := got.Lines[1]
	if line["incomplete"] != true || line["amount"] != nil || line["dpp_amount"] != nil || line["pph23_amount"] != nil {
		t.Errorf("incomplete line = %v, want no computed amount", line)
	}
	if line["ppn_amount"] != "120000" || line["ppn_overridden"] != true {
		t.Errorf("incomplete line PPN = %v overridden %v, want the typed 120000 kept", line["ppn_amount"], line["ppn_overridden"])
	}
	w.refusedSubmit(t, apBills, got,
		"vendor_bill_number", "lines.1.account_id", "deductions.0.account_id", "deductions.0.description")
}

func TestADraftVendorDepositIsSavedWithOnlyItsVendorAndDates(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.pkpVendor(t), "", "2026-03-10", "1000", nil)
	delete(body, "amount")
	body["description"] = ""

	got := w.savedIncomplete(t, vendorDeposits, body)

	equalText(t, "total", got.Total, "0")
	if got.Amount != nil {
		t.Errorf("amount = %v, want none", got.Amount)
	}
	w.refusedSubmit(t, vendorDeposits, got, "vendor_bill_number", "description", "amount")
}

func TestADraftCreditNoteIsSavedWithoutReasonOrValueAndCannotBeSubmitted(t *testing.T) {
	w := newWorld(t)
	invoice := w.postedInvoice(t, "2026-03-10",
		invoiceLine(w.jasa, "1", "10000000", &w.ppn), invoiceLine(w.jasa, "1", "500000", &w.ppn))

	got := w.savedIncomplete(t, creditNotes, creditNoteBody(invoice, "2026-03-20", "",
		cancelLine(1, "1000000"), map[string]any{"invoice_line_no": 2}))

	equalText(t, "total", got.Total, "1110000")
	if line := got.Lines[1]; line["incomplete"] != true || line["amount"] != nil || line["ppn_amount"] != nil {
		t.Errorf("incomplete line = %v, want no amount", line)
	}
	w.refusedSubmit(t, creditNotes, got, "reason", "lines.1.amount")
}

func TestADraftCashMovementIsSavedIncompleteAndCannotBeSubmitted(t *testing.T) {
	forEachCashKind(t, func(t *testing.T, k cashKind) {
		w := newWorld(t)
		bank := createCashAccount(t, w.served, bca("BCA", w.cash))

		got := w.savedIncomplete(t, k.client, k.body(bank, "2026-03-15", "",
			k.line(k.passing(w), "100", "Biaya"),
			map[string]any{"side": k.side, "description": "Belum ada Akun", "amount": "5"},
			map[string]any{"side": k.side},
			map[string]any{"side": k.side, "account_id": k.passing(w).ID}))

		if len(got.Lines) != 3 {
			t.Fatalf("%d lines, want 3: the empty one is not kept", len(got.Lines))
		}
		equalText(t, "net_total", got.NetTotal, "100")
		if got.Lines[1]["incomplete"] != true || got.Lines[1]["account"] != nil || got.Lines[2]["amount"] != nil {
			t.Errorf("lines = %v, want the second without Account and the third without amount", got.Lines)
		}
		w.refusedSubmit(t, k.client, got, "lines.1.account_id", "lines.2.amount")
	})
}

func TestADraftJournalIsSavedIncompleteAndUnbalancedAndCannotBeSubmitted(t *testing.T) {
	w := newWorld(t)

	got := w.savedIncomplete(t, manualJournals, journalBody("2026-03-31", "",
		line(w.salaries, "DEBIT", "100"),
		map[string]any{"side": "CREDIT", "amount": "70"},
		map[string]any{"side": "CREDIT"},
		map[string]any{"side": "CREDIT", "account_id": w.cash.ID}))

	if len(got.Lines) != 3 {
		t.Fatalf("%d lines, want 3: the empty one is not kept", len(got.Lines))
	}
	equalText(t, "total_debit", got.TotalDebit, "100")
	equalText(t, "total_credit", got.TotalCredit, "0")
	w.refusedSubmit(t, manualJournals, got, "description", "lines.1.account_id", "lines.2.amount")
}

// The Nominal of a Uang Muka is the price of its one line, so it stays while the Keterangan is missing.
func TestADraftVendorDepositKeepsItsNominalWithoutADescription(t *testing.T) {
	w := newWorld(t)
	body := depositBody(w.pkpVendor(t), "UM/1", "2026-03-10", "1000", nil)
	body["description"] = ""

	got := w.savedIncomplete(t, vendorDeposits, body)

	equalText(t, "amount", got.Amount, "1000")
	equalText(t, "total", got.Total, "0")
	w.refusedSubmit(t, vendorDeposits, got, "description")
}

// A missing header text hides nothing of what else is wrong: submit names it all at once.
func TestAMissingHeaderTextIsRefusedTogetherWithWhatElseIsWrong(t *testing.T) {
	w := newWorld(t)
	journal := w.savedIncomplete(t, manualJournals, journalBody("2026-03-31", "",
		line(w.salaries, "DEBIT", "100"), line(w.cash, "CREDIT", "70")))
	w.refusedSubmit(t, manualJournals, journal, "description", "lines JOURNAL_UNBALANCED")

	bill := w.savedIncomplete(t, apBills, apBillBody(w.pkpVendor(t), "", "2026-03-10", "2026-03-10"))
	w.refusedSubmit(t, apBills, bill, "vendor_bill_number", "lines")
}
