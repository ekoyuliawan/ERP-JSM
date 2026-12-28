package httpserver_test

import (
	"encoding/json"
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type apBill struct {
	ID               string       `json:"id"`
	DraftCode        string       `json:"draft_code"`
	Number           *string      `json:"number"`
	Status           string       `json:"status"`
	Vendor           ref          `json:"vendor"`
	VendorBillNumber string       `json:"vendor_bill_number"`
	BillDate         string       `json:"bill_date"`
	PostingDate      string       `json:"posting_date"`
	DueDate          string       `json:"due_date"`
	Lines            []apBillLine `json:"lines"`
	Subtotal         string       `json:"subtotal"`
	TotalDPP         string       `json:"total_dpp"`
	TotalPPN         string       `json:"total_ppn"`
	Total            string       `json:"total"`
	TotalPPh23       string       `json:"total_pph23"`
	Deductions       []struct {
		Description string `json:"description"`
		Account     ref    `json:"account"`
		Amount      string `json:"amount"`
	} `json:"deductions"`
	TotalDeductions   string          `json:"total_deductions"`
	Deposits          []apBillDeposit `json:"deposits"`
	TotalDeposit      string          `json:"total_deposit"`
	TotalDepositPPN   string          `json:"total_deposit_ppn"`
	TotalDepositPPh23 string          `json:"total_deposit_pph23"`
	NetPayable        string          `json:"net_payable"`
	BilledVendor      struct {
		Name        string  `json:"name"`
		NPWP        *string `json:"npwp"`
		IsPKP       bool    `json:"is_pkp"`
		PaymentTerm struct {
			NetDays int `json:"net_days"`
		} `json:"payment_term"`
	} `json:"billed_vendor"`
	Duplicates []struct {
		DraftCode string `json:"draft_code"`
		Status    string `json:"status"`
	} `json:"duplicates"`
	Version int           `json:"version"`
	Trail   documentTrail `json:"trail"`
}

type apBillLine struct {
	Account     ref    `json:"account"`
	Amount      string `json:"amount"`
	DPPAmount   string `json:"dpp_amount"`
	PPNAmount   string `json:"ppn_amount"`
	PPh23Amount string `json:"pph23_amount"`

	PPNComputed     string `json:"ppn_computed"`
	PPh23Computed   string `json:"pph23_computed"`
	PPNOverridden   bool   `json:"ppn_overridden"`
	PPh23Overridden bool   `json:"pph23_overridden"`
	PPNCreditable   bool   `json:"ppn_creditable"`
}

func apLine(a account, description, quantity, unitPrice string, tax *taxCode) map[string]any {
	l := map[string]any{"account_id": a.ID, "description": description, "quantity": quantity, "unit_price": unitPrice}
	if tax != nil {
		l["tax_code_id"] = tax.ID
	}
	return l
}

func apBillBody(v vendor, number, billDate, postingDate string, lines ...map[string]any) map[string]any {
	if lines == nil {
		lines = []map[string]any{}
	}
	return map[string]any{
		"vendor_id": v.ID, "vendor_bill_number": number, "bill_date": billDate, "posting_date": postingDate,
		"due_date": "2026-12-31", "lines": lines,
	}
}

// pkpVendor is Vendor MT-01, a company with an NPWP that is PKP, on Net 30.
func (w world) pkpVendor(t *testing.T) vendor {
	t.Helper()
	return createVendor(t, w.srv.URL, w.admin, vendorBody("MT-01"))
}

// personVendor is Vendor BUDI, a person without NPWP and so not PKP.
func (w world) personVendor(t *testing.T) vendor {
	t.Helper()
	return createVendor(t, w.srv.URL, w.admin, map[string]any{"code": "BUDI", "name": "Budi", "vendor_type": "INDIVIDUAL"})
}

func (w world) createAPBill(t *testing.T, body map[string]any) apBill {
	t.Helper()
	return decodeInto[apBill](t, apBills.mustCreate(t, w.srv.URL, w.admin, body))
}

func (w world) postedAPBill(t *testing.T, body map[string]any) apBill {
	t.Helper()
	draft := w.createAPBill(t, body)
	return decodeInto[apBill](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))
}

func (w world) getAPBill(t *testing.T, id string) apBill {
	t.Helper()
	return decodeInto[apBill](t, apBills.mustGet(t, w.srv.URL, w.admin, id))
}

// refusals are the errors of a 422 as "field: message", in the order answered.
func refusals(t *testing.T, res response) []string {
	t.Helper()
	if res.status != http.StatusUnprocessableEntity {
		t.Fatalf("status %d body %s, want 422", res.status, res.body)
	}
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	out := make([]string, 0, len(problem.Errors))
	for _, e := range problem.Errors {
		out = append(out, e.Field+": "+e.Message)
	}
	return out
}

// wantRefusalContaining wants a 422 one of whose errors contains part.
func wantRefusalContaining(t *testing.T, res response, part string) {
	t.Helper()
	got := refusals(t, res)
	if !slices.ContainsFunc(got, func(r string) bool { return strings.Contains(r, part) }) {
		t.Errorf("refusals = %q, want one containing %q", got, part)
	}
}

func wantRefusal(t *testing.T, res response, want string) {
	t.Helper()
	if got := refusals(t, res); !slices.Contains(got, want) {
		t.Errorf("refusals = %q, want %q among them", got, want)
	}
}

func (w world) accountBalance(t *testing.T, a account) string {
	t.Helper()
	return mustGeneralLedger(t, w.srv.URL, w.admin, "account_id="+a.ID+"&date_from=2026-01-01&date_to=2026-12-31").ClosingBalance.String()
}

func TestPostingAnAPBillWritesTheSpecJournalAndItsAPBalance(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)

	draft := w.createAPBill(t, apBillBody(v, "INV/2026/031", "2026-03-10", "2026-03-12",
		apLine(w.salaries, "Jasa pemeliharaan", "1", "10000000", &w.ppn)))

	// What the draft already works out: PPN on DPP 11/12, and PPh 23 on the whole amount.
	got := []string{draft.Subtotal, draft.TotalDPP, draft.TotalPPN, draft.Total, draft.TotalPPh23, draft.NetPayable}
	want := []string{"10000000", "9166667", "1100000", "11100000", "200000", "10900000"}
	if !slices.Equal(got, want) {
		t.Errorf("draft subtotal, DPP, PPN, total, PPh 23, payable = %v, want %v", got, want)
	}

	posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, draft.ID, draft.Version))

	if posted.Number == nil || *posted.Number != "TV/2026/03/0001" {
		t.Fatalf("number = %v, want TV/2026/03/0001", posted.Number)
	}
	entry := posted.Trail.JournalEntry
	if entry == nil || entry.EntryDate != "2026-03-12" || entry.SourceType != "AP_BILL" ||
		entry.SourceNumber != *posted.Number || entry.Description != "Tagihan Vendor TV/2026/03/0001 - PT Mitra Teknik" {
		t.Fatalf("journal = %+v, want an AP_BILL entry of 2026-03-12 naming the bill and Vendor", entry)
	}
	wantLines := "6101 DEBIT IDR@1 10000000=10000000 - Jasa pemeliharaan; " +
		"1401 DEBIT IDR@1 1100000=1100000 - -; " +
		"2110 CREDIT IDR@1 200000=200000 - -; " +
		"2001 CREDIT IDR@1 10900000=10900000 - INV/2026/031; "
	if got := entryLineSummary(entry.Lines); got != wantLines {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, wantLines)
	}
	if got := w.accountBalance(t, w.payables); got != "10900000 CREDIT" {
		t.Errorf("Utang Usaha = %s, want 10900000 CREDIT, the payable of the posted bill", got)
	}

	voided := decodeInto[apBill](t, apBills.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah input"))
	if voided.Status != "VOIDED" || voided.Trail.ReversalJournalEntry == nil {
		t.Fatalf("voided = %+v, want VOIDED with a reversing entry", voided)
	}
	if got := w.accountBalance(t, w.payables); got != "0" {
		t.Errorf("Utang Usaha after the void = %s, want 0", got)
	}
}

func TestAnAPBillOfAVendorWithoutNPWPWithholdsTwiceTheRate(t *testing.T) {
	w := newWorld(t)
	jasaNoPPN := createTaxCode(t, w.srv.URL, w.admin, map[string]any{
		"code": "PPH23", "name": "PPh 23 tanpa PPN", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0", "pph23_rate": "0.02",
	})
	budi := w.personVendor(t)

	posted := w.postedAPBill(t, apBillBody(budi, "KW-1", "2026-03-10", "2026-03-10",
		apLine(w.salaries, "Jasa perorangan", "1", "1000000", &jasaNoPPN)))

	if posted.TotalPPh23 != "40000" || posted.NetPayable != "960000" || posted.Lines[0].PPh23Amount != "40000" {
		t.Errorf("PPh 23 %s (line %s), payable %s, want 4%% withheld: 40000 and 960000",
			posted.TotalPPh23, posted.Lines[0].PPh23Amount, posted.NetPayable)
	}
}

func TestAnAPBillDraftWithholdsByTheVendorsCurrentNPWPAndKeepsItOnceSubmitted(t *testing.T) {
	w := newWorld(t)
	v := createVendor(t, w.srv.URL, w.admin, map[string]any{"code": "CV-1", "name": "CV Satu", "vendor_type": "COMPANY"})
	tax := createTaxCode(t, w.srv.URL, w.admin, map[string]any{
		"code": "PPH23", "name": "PPh 23 tanpa PPN", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0", "pph23_rate": "0.02",
	})
	draft := w.createAPBill(t, apBillBody(v, "A-1", "2026-03-10", "2026-03-10",
		apLine(w.salaries, "Jasa", "1", "1000000", &tax)))
	if draft.TotalPPh23 != "40000" {
		t.Fatalf("PPh 23 without NPWP = %s, want 40000", draft.TotalPPh23)
	}

	res := updateVendor(t, w.srv.URL, w.admin, v.ID, vendorChange(v, map[string]any{"npwp": sinarNPWP}))
	if res.status != http.StatusOK {
		t.Fatalf("give the Vendor an NPWP: status %d body %s", res.status, res.body)
	}
	current := decodeInto[vendor](t, res)
	if got := w.getAPBill(t, draft.ID); got.TotalPPh23 != "20000" || got.NetPayable != "980000" || got.BilledVendor.NPWP == nil {
		t.Errorf("draft after the NPWP = PPh 23 %s payable %s, want 20000 and 980000", got.TotalPPh23, got.NetPayable)
	}

	submitted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	net7 := createPaymentTerm(t, w.served, netTerm("Net 7", 7))
	if res := updateVendor(t, w.srv.URL, w.admin, v.ID, vendorChange(current, map[string]any{
		"name": "CV Dua", "npwp": "", "payment_term_id": net7.ID,
	})); res.status != http.StatusOK {
		t.Fatalf("change the Vendor: status %d body %s", res.status, res.body)
	}

	frozen := w.getAPBill(t, submitted.ID)
	if frozen.BilledVendor.Name != "CV Satu" || frozen.Vendor.Name != "CV Satu" || frozen.BilledVendor.NPWP == nil ||
		frozen.BilledVendor.PaymentTerm.NetDays != 30 || frozen.TotalPPh23 != "20000" {
		t.Errorf("submitted bill = %+v PPh 23 %s, want the Vendor and Termin as submitted", frozen.BilledVendor, frozen.TotalPPh23)
	}
	// The Vendor has left Net 30, but the bill still holds it, so its numbers stay.
	used := updatePaymentTerm(t, w.served, w.admin, v.PaymentTerm.ID, map[string]any{"name": "Net 30", "net_days": 14, "is_active": true, "version": 1})
	if got := used.invalidFields(t); !slices.Equal(got, []string{"net_days"}) {
		t.Errorf("change of a term a submitted bill holds: invalid fields %v, want net_days", got)
	}
	posted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	if posted.TotalPPh23 != "20000" || posted.NetPayable != "980000" {
		t.Errorf("posted = PPh 23 %s payable %s, want what was frozen", posted.TotalPPh23, posted.NetPayable)
	}
}

func TestAnAPBillOfAVendorNotPKPRefusesATaxCodeWithPPN(t *testing.T) {
	w := newWorld(t)
	const message = "lines.0.tax_code_id: Vendor bukan PKP tidak memungut PPN; pilih Kode Pajak tanpa PPN"
	budi := w.personVendor(t)

	saved := apBills.create(t, w.srv.URL, w.admin, apBillBody(budi, "KW-1", "2026-03-10", "2026-03-10",
		apLine(w.salaries, "Jasa", "1", "1000", &w.ppn)))
	wantRefusal(t, saved, message)

	// A Vendor who stops being PKP after the draft was saved is refused at submit.
	v := w.pkpVendor(t)
	draft := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000", &w.ppn)))
	if res := updateVendor(t, w.srv.URL, w.admin, v.ID, vendorChange(v, map[string]any{"is_pkp": false})); res.status != http.StatusOK {
		t.Fatalf("make the Vendor not PKP: status %d body %s", res.status, res.body)
	}
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version), message)
}

func TestAnAPBillRoundsPPNHalfARupiahUp(t *testing.T) {
	w := newWorld(t)
	tenth := createTaxCode(t, w.srv.URL, w.admin, map[string]any{
		"code": "PPN10", "name": "PPN 10%", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0.1", "pph23_rate": "0.02",
	})

	draft := w.createAPBill(t, apBillBody(w.pkpVendor(t), "INV-1", "2026-03-10", "2026-03-10",
		apLine(w.salaries, "Jasa", "1", "15", &tenth), apLine(w.salaries, "Jasa", "1", "25", &tenth)))

	// PPN 1.5 is 2 and 2.5 is 3; PPh 23 0.3 is 0 and 0.5 is 1.
	if draft.Lines[0].PPNAmount != "2" || draft.Lines[1].PPNAmount != "3" || draft.TotalPPN != "5" || draft.TotalPPh23 != "1" {
		t.Errorf("PPN %s + %s = %s, PPh 23 %s, want 2 + 3 = 5 and 1",
			draft.Lines[0].PPNAmount, draft.Lines[1].PPNAmount, draft.TotalPPN, draft.TotalPPh23)
	}
}

func TestAnAPBillLineRefusesAnAccountSomethingElseClaims(t *testing.T) {
	w := newWorld(t)
	createCashAccount(t, w.served, bca("BCA", w.cash))
	header := w.createAssetsHeader(t)
	v := w.pkpVendor(t)
	const filledBy = ", yang diisi otomatis oleh dokumennya"
	for _, tc := range []struct {
		name    string
		account account
		want    string
	}{
		{"a Cash Account's Account", w.cash, "Akun 1101 milik Rekening Kas/Bank BCA, yang hanya diisi oleh dokumen kas"},
		{"Piutang Usaha", w.receivables, "Akun 1201 dipetakan ke Piutang Usaha" + filledBy},
		{"Utang Usaha", w.payables, "Akun 2001 dipetakan ke Utang Usaha" + filledBy},
		{"PPN Masukan", w.inputVAT, "Akun 1401 dipetakan ke PPN Masukan" + filledBy},
		{"Utang PPh 23", w.pph23Payable, "Akun 2110 dipetakan ke Utang PPh 23" + filledBy},
		{"a revenue Account", w.revenue, "Akun 4101 harus Akun Beban, Aset, atau Liabilitas"},
		{"an equity Account", w.retained, "Akun 3201 harus Akun Beban, Aset, atau Liabilitas"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			draft := w.createAPBill(t, apBillBody(v, "INV "+tc.name, "2026-03-10", "2026-03-10",
				apLine(tc.account, "Baris", "1", "1000", nil)))

			res := apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

			wantRefusal(t, res, "lines.0.account_id: "+tc.want)
		})
	}

	draft := w.createAPBill(t, apBillBody(v, "INV header", "2026-03-10", "2026-03-10", apLine(header, "Baris", "1", "1000", nil)))
	problem := apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)
	if !slices.ContainsFunc(problem.fields, func(f string) bool { return f == "lines.0.account_id ACCOUNT_NOT_POSTABLE" }) {
		t.Errorf("a header Account: %+v, want the Posting Engine to refuse lines.0.account_id", problem)
	}

	options := decodeInto[struct {
		Accounts []ref `json:"accounts"`
	}](t, call(t, http.MethodGet, w.srv.URL+"/api/v1/ap-bills/form-options", nil, w.admin))
	codes := make([]string, 0, len(options.Accounts))
	for _, a := range options.Accounts {
		codes = append(codes, a.Code)
	}
	// 1301 PPh 23 Dibayar Dimuka, 2101 PPN Keluaran, and 2130 Uang Muka Penjualan are claimed by
	// nothing a bill fills.
	if want := []string{"1301", "2101", "2130", "6101", "6201"}; !slices.Equal(codes, want) {
		t.Errorf("accounts offered = %v, want %v", codes, want)
	}
}

func TestAnAPBillIsDatedInItsPostingPeriodNotTheBillDates(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	line := apLine(w.salaries, "Jasa", "1", "1000", nil)
	late := w.createAPBill(t, apBillBody(v, "INV-JAN", "2026-01-28", "2026-02-03", line))
	stuck := w.createAPBill(t, apBillBody(v, "INV-JAN-2", "2026-01-28", "2026-01-28", line))
	mustTransition(t, w.srv.URL, w.admin, "close", w.year.Periods[0])

	posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, late.ID, late.Version))

	if posted.Number == nil || *posted.Number != "TV/2026/02/0001" || posted.Trail.JournalEntry.EntryDate != "2026-02-03" {
		t.Errorf("bill of January booked in February = %+v, want TV/2026/02/0001 dated 2026-02-03", posted.Number)
	}
	problem := apBills.transition(t, w.srv.URL, w.admin, "submit", stuck.ID, stuck.Version).postingProblem(t)
	if !slices.ContainsFunc(problem.fields, func(f string) bool { return f == "posting_date FISCAL_PERIOD_CLOSED" }) {
		t.Errorf("a bill booked in the closed January: %+v, want posting_date refused", problem)
	}
	res := apBills.transition(t, w.srv.URL, w.admin, "submit", stuck.ID, stuck.Version)
	if got, want := res.postingMessage(t, "posting_date"), "tanggal 28 Jan 2026 tidak berada di Periode Fiskal yang terbuka"; got != want {
		t.Errorf("posting_date = %q, want %q", got, want)
	}
}

func TestAnAPBillNumberIsTakenOnceItsBillIsSubmitted(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	other := createVendor(t, w.srv.URL, w.admin, vendorBody("MT-02"))
	line := apLine(w.salaries, "Jasa", "1", "1000", nil)
	first := w.createAPBill(t, apBillBody(v, "INV-7", "2026-03-10", "2026-03-10", line))
	second := w.createAPBill(t, apBillBody(v, "inv-7", "2026-03-11", "2026-03-11", line))
	// Another Vendor's bill of the same number is no duplicate.
	elsewhere := w.createAPBill(t, apBillBody(other, "INV-7", "2026-03-10", "2026-03-10", line))

	// Drafts are only warned about each other.
	if got := w.getAPBill(t, second.ID).Duplicates; len(got) != 1 || got[0].DraftCode != first.DraftCode || got[0].Status != "DRAFT" {
		t.Errorf("duplicates of the second draft = %+v, want the first draft", got)
	}
	if got := w.getAPBill(t, elsewhere.ID).Duplicates; len(got) != 0 {
		t.Errorf("duplicates of another Vendor's bill = %+v, want none", got)
	}

	posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, first.ID, first.Version))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version),
		"vendor_bill_number: No. tagihan Vendor inv-7 sudah dipakai Tagihan Vendor "+*posted.Number)
	apBills.mustTransition(t, w.srv.URL, w.admin, "submit", elsewhere.ID, elsewhere.Version)

	apBills.mustVoid(t, w.srv.URL, w.admin, posted.ID, posted.Version, "2026-03-20", "Salah input")
	apBills.mustTransition(t, w.srv.URL, w.admin, "submit", second.ID, second.Version)
}

func TestAnAPBillSaveNamesEveryProblemAtOnce(t *testing.T) {
	w := newWorld(t)
	unknown := "0198c5a8-0000-7000-8000-000000000000"
	res := apBills.create(t, w.srv.URL, w.admin, map[string]any{
		"vendor_id": unknown, "vendor_bill_number": " ", "bill_date": "2026-03-10", "posting_date": "2026-03-09",
		"due_date": "2026-03-01",
		"lines":    []map[string]any{{"account_id": unknown, "description": " ", "quantity": "0", "unit_price": "-1", "tax_code_id": unknown, "cost_center_id": unknown}},
	})

	want := []string{
		"due_date", "lines.0.account_id", "lines.0.cost_center_id", "lines.0.description", "lines.0.quantity",
		"lines.0.tax_code_id", "lines.0.unit_price", "posting_date", "vendor_bill_number", "vendor_id",
	}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v", got, want)
	}
}

func TestAnAPBillNeedsAnAmountAndAnActiveVendorToBeSubmitted(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	empty := w.createAPBill(t, apBillBody(v, "INV-0", "2026-03-10", "2026-03-10"))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", empty.ID, empty.Version),
		"lines: tagihan membutuhkan minimal satu baris")
	free := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", apLine(w.salaries, "Bonus", "1", "0", nil)))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", free.ID, free.Version),
		"total: Total tagihan harus lebih dari 0")

	draft := w.createAPBill(t, apBillBody(v, "INV-2", "2026-03-10", "2026-03-10", apLine(w.salaries, "Jasa", "1", "1000", nil)))
	submitted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	if res := updateVendor(t, w.srv.URL, w.admin, v.ID, vendorChange(v, map[string]any{"is_active": false})); res.status != http.StatusOK {
		t.Fatalf("deactivate the Vendor: status %d body %s", res.status, res.body)
	}
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version), "vendor_id: Vendor nonaktif")
}

func TestAnAPBillAsksOnlyForTheMappingsItsAmountsNeed(t *testing.T) {
	w := newWorld(t, unmappedPurchases)
	line := apLine(w.salaries, "Jasa", "1", "1000000", nil)
	v := w.pkpVendor(t)
	draft := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", line))

	res := apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

	problem := res.postingProblem(t)
	if problem.code != "ACCOUNT_MAPPING_MISSING" || len(problem.fields) != 1 {
		t.Errorf("without PPN or PPh 23 only Utang Usaha is asked for: %+v", problem)
	}
}

func TestAnAPBillListFiltersByVendorStatusAndDates(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	budi := w.personVendor(t)
	line := apLine(w.salaries, "Jasa", "1", "1000", nil)
	march := w.createAPBill(t, apBillBody(v, "INV-3", "2026-03-10", "2026-03-10", line))
	w.createAPBill(t, apBillBody(budi, "KW-4", "2026-04-10", "2026-04-10", line))
	apBills.mustTransition(t, w.srv.URL, w.admin, "submit", march.ID, march.Version)

	type page struct {
		Items []apBill `json:"items"`
		Total int      `json:"total"`
	}
	numbers := func(query string) []string {
		res := call(t, http.MethodGet, w.srv.URL+"/api/v1/ap-bills"+query, nil, w.admin)
		if res.status != http.StatusOK {
			t.Fatalf("list%s: status %d body %s", query, res.status, res.body)
		}
		out := []string{}
		for _, b := range decodeInto[page](t, res).Items {
			out = append(out, b.VendorBillNumber+" "+b.Vendor.Name+" "+b.Total)
		}
		slices.Sort(out)
		return out
	}
	both := []string{"INV-3 PT Mitra Teknik 1000", "KW-4 Budi 1000"}
	for query, want := range map[string][]string{
		"":                              both,
		"?vendor_id=" + v.ID:            both[:1],
		"?status=DRAFT":                 both[1:],
		"?posting_date_from=2026-04-01": both[1:],
		"?posting_date_to=2026-03-31":   both[:1],
		"?due_date_from=2027-01-01":     {},
		"?due_date_to=2026-12-31":       both,
	} {
		if got := numbers(query); !slices.Equal(got, want) {
			t.Errorf("list%s = %q, want %q", query, got, want)
		}
	}
}

// with is line with the fields of changes laid over it.
func with(line map[string]any, changes map[string]any) map[string]any {
	out := maps.Clone(line)
	maps.Copy(out, changes)
	return out
}

// rentLine is a line of Beban Sewa, which requires a Pusat Biaya.
func (w world) rentLine(description, unitPrice string) map[string]any {
	return with(apLine(w.rent, description, "1", unitPrice, nil), map[string]any{"cost_center_id": w.bpo.ID})
}

func apDeduction(a account, description, amount string) map[string]any {
	return map[string]any{"account_id": a.ID, "description": description, "amount": amount}
}

func withDeductions(body map[string]any, deductions ...map[string]any) map[string]any {
	body["deductions"] = deductions
	return body
}

// pph4Payable adds 2120 Utang PPh 4 ayat (2), a liability an AP Bill Deduction may credit.
func (w world) pph4Payable(t *testing.T) account {
	t.Helper()
	return createAccount(t, w.srv.URL, w.admin, map[string]any{
		"code": "2120", "name": "Utang PPh 4 ayat (2)", "account_type": "LIABILITY", "is_postable": true, "report_line": "TAXES_PAYABLE",
	})
}

func (w world) postedEntryLines(t *testing.T, bill apBill) string {
	t.Helper()
	posted := decodeInto[apBill](t, apBills.mustSubmitAndPost(t, w.srv.URL, w.admin, bill.ID, bill.Version))
	return entryLineSummary(posted.Trail.JournalEntry.Lines)
}

func TestAnAPBillJournalsPPNThatCannotBeCreditedWithItsLine(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	draft := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10",
		with(apLine(w.salaries, "Jamuan", "1", "1000000", &w.ppn), map[string]any{"ppn_creditable": false, "cost_center_id": w.bpo.ID}),
		with(apLine(w.rent, "Sewa", "1", "2000000", &w.ppn), map[string]any{"cost_center_id": w.bpo.ID})))

	if draft.Lines[0].PPNCreditable || !draft.Lines[1].PPNCreditable {
		t.Errorf("creditable = %v, %v, want false and true by default", draft.Lines[0].PPNCreditable, draft.Lines[1].PPNCreditable)
	}
	if draft.TotalPPN != "330000" || draft.Total != "3330000" || draft.NetPayable != "3270000" {
		t.Errorf("PPN %s, total %s, payable %s, want 330000, 3330000 and 3270000", draft.TotalPPN, draft.Total, draft.NetPayable)
	}
	want := "6101 DEBIT IDR@1 1110000=1110000 " + w.bpo.Code + " Jamuan; " +
		"6201 DEBIT IDR@1 2000000=2000000 " + w.bpo.Code + " Sewa; " +
		"1401 DEBIT IDR@1 220000=220000 - -; " +
		"2110 CREDIT IDR@1 60000=60000 - -; " +
		"2001 CREDIT IDR@1 3270000=3270000 - INV-1; "
	if got := w.postedEntryLines(t, draft); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
}

func TestAnAPBillKeepsThePPNAndPPh23TheUserChanged(t *testing.T) {
	w := newWorld(t)
	v := createVendor(t, w.srv.URL, w.admin, map[string]any{
		"code": "PT-1", "name": "PT Satu", "vendor_type": "COMPANY", "npwp": sinarNPWP, "is_pkp": true,
	})
	draft := w.createAPBill(t, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10",
		with(apLine(w.salaries, "Jasa", "1", "10000000", &w.ppn), map[string]any{"ppn_amount": "1100001", "pph23_amount": "0"}),
		// Typing what the server works out is no change.
		with(apLine(w.salaries, "Jasa", "1", "1000000", &w.ppn), map[string]any{"ppn_amount": "110000", "pph23_amount": "20000"})))

	check := func(stage string, bill apBill) {
		t.Helper()
		first, second := bill.Lines[0], bill.Lines[1]
		if first.PPNAmount != "1100001" || first.PPNComputed != "1100000" || !first.PPNOverridden ||
			first.PPh23Amount != "0" || first.PPh23Computed != "200000" || !first.PPh23Overridden {
			t.Errorf("%s: first line = %+v, want the changed PPN and PPh 23 beside what is worked out", stage, first)
		}
		if second.PPNOverridden || second.PPh23Overridden {
			t.Errorf("%s: second line = %+v, want nothing marked as changed", stage, second)
		}
		if bill.TotalPPN != "1210001" || bill.TotalPPh23 != "20000" || bill.NetPayable != "12190001" {
			t.Errorf("%s: PPN %s, PPh 23 %s, payable %s, want 1210001, 20000 and 12190001",
				stage, bill.TotalPPN, bill.TotalPPh23, bill.NetPayable)
		}
	}
	check("draft", w.getAPBill(t, draft.ID))
	submitted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	check("submitted", submitted)
	posted := decodeInto[apBill](t, apBills.mustTransition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version))
	check("posted", posted)
	want := "6101 DEBIT IDR@1 10000000=10000000 - Jasa; " +
		"6101 DEBIT IDR@1 1000000=1000000 - Jasa; " +
		"1401 DEBIT IDR@1 1210001=1210001 - -; " +
		"2110 CREDIT IDR@1 20000=20000 - -; " +
		"2001 CREDIT IDR@1 12190001=12190001 - INV-1; "
	if got := entryLineSummary(posted.Trail.JournalEntry.Lines); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
}

func TestAnAPBillRefusesAChangedTaxOutOfBounds(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	noPPh := createTaxCode(t, w.srv.URL, w.admin, map[string]any{
		"code": "PPN10", "name": "PPN 10%", "dpp_numerator": 1, "dpp_denominator": 1, "ppn_rate": "0.1", "pph23_rate": "0",
	})
	line := apLine(w.salaries, "Jasa", "1", "1000", &w.ppn)

	res := apBills.create(t, w.srv.URL, w.admin, apBillBody(v, "INV-1", "2026-03-10", "2026-03-10",
		with(line, map[string]any{"ppn_amount": "-1", "pph23_amount": "1001"}),
		with(line, map[string]any{"ppn_amount": "1.5", "pph23_amount": "-1"}),
		with(apLine(w.salaries, "Jasa", "1", "1000", &noPPh), map[string]any{"pph23_amount": "5"}),
		with(apLine(w.salaries, "Jasa", "1", "1000", nil), map[string]any{"ppn_amount": "5"})))

	want := []string{
		"lines.0.ppn_amount", "lines.0.pph23_amount", "lines.1.ppn_amount", "lines.1.pph23_amount",
		"lines.2.pph23_amount", "lines.3.ppn_amount",
	}
	slices.Sort(want)
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v", got, want)
	}
}

func TestAnAPBillDeductionReducesWhatIsOwedToTheVendor(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	pph4 := w.pph4Payable(t)
	retention := createAccount(t, w.srv.URL, w.admin, map[string]any{
		"code": "1310", "name": "Uang Retensi", "account_type": "ASSET", "is_postable": true, "report_line": "OTHER_CURRENT_ASSETS",
	})
	draft := w.createAPBill(t, withDeductions(
		apBillBody(v, "INV-1", "2026-03-10", "2026-03-10", w.rentLine("Sewa gedung", "10000000")),
		with(apDeduction(pph4, "PPh 4 ayat (2)", "1000000"), map[string]any{"cost_center_id": w.bpo.ID}),
		apDeduction(retention, "Retensi", "500000.50")))

	if draft.TotalDeductions != "1500000.5" || draft.NetPayable != "8499999.5" || draft.Total != "10000000" {
		t.Errorf("deductions %s, payable %s, total %s, want 1500000.5, 8499999.5 and 10000000",
			draft.TotalDeductions, draft.NetPayable, draft.Total)
	}
	if len(draft.Deductions) != 2 || draft.Deductions[0].Account.Code != "2120" || draft.Deductions[0].Amount != "1000000" {
		t.Errorf("deductions = %+v, want the two in order", draft.Deductions)
	}
	want := "6201 DEBIT IDR@1 10000000=10000000 " + w.bpo.Code + " Sewa gedung; " +
		"2120 CREDIT IDR@1 1000000=1000000 " + w.bpo.Code + " PPh 4 ayat (2); " +
		"1310 CREDIT IDR@1 500000.5=500000.5 - Retensi; " +
		"2001 CREDIT IDR@1 8499999.5=8499999.5 - INV-1; "
	if got := w.postedEntryLines(t, draft); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
}

func TestAnAPBillRefusesANegativeNetPayableAndPostsNoPayableForZero(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	pph4 := w.pph4Payable(t)
	body := func(number, deducted string) map[string]any {
		return withDeductions(apBillBody(v, number, "2026-03-10", "2026-03-10", w.rentLine("Sewa", "1000")),
			apDeduction(pph4, "Retensi", deducted))
	}
	over := w.createAPBill(t, body("INV-1", "1001"))
	wantRefusal(t, apBills.transition(t, w.srv.URL, w.admin, "submit", over.ID, over.Version),
		"total: Utang ke Vendor tidak boleh kurang dari 0")

	exact := w.createAPBill(t, body("INV-2", "1000"))
	want := "6201 DEBIT IDR@1 1000=1000 " + w.bpo.Code + " Sewa; 2120 CREDIT IDR@1 1000=1000 - Retensi; "
	if got := w.postedEntryLines(t, exact); got != want {
		t.Errorf("journal lines =\n%s\nwant\n%s", got, want)
	}
	if got := w.accountBalance(t, w.payables); got != "0" {
		t.Errorf("Utang Usaha = %s, want 0", got)
	}
}

func TestAnAPBillDeductionRefusesAnAccountItMayNotCredit(t *testing.T) {
	w := newWorld(t)
	v := w.pkpVendor(t)
	const filledBy = ", yang diisi otomatis oleh dokumennya"
	line := w.rentLine("Sewa", "1000")
	for _, tc := range []struct {
		name    string
		account account
		want    string
	}{
		{"an expense Account", w.salaries, "Akun 6101 harus Akun Aset atau Liabilitas"},
		{"Utang PPh 23", w.pph23Payable, "Akun 2110 dipetakan ke Utang PPh 23" + filledBy},
		{"Utang Usaha", w.payables, "Akun 2001 dipetakan ke Utang Usaha" + filledBy},
	} {
		t.Run(tc.name, func(t *testing.T) {
			draft := w.createAPBill(t, withDeductions(apBillBody(v, "INV "+tc.name, "2026-03-10", "2026-03-10", line),
				apDeduction(tc.account, "Potongan", "100")))

			res := apBills.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)

			wantRefusal(t, res, "deductions.0.account_id: "+tc.want)
		})
	}

	unknown := "0198c5a8-0000-7000-8000-000000000000"
	res := apBills.create(t, w.srv.URL, w.admin, withDeductions(apBillBody(v, "INV-2", "2026-03-10", "2026-03-10", line),
		map[string]any{"account_id": unknown, "description": " ", "amount": "0", "cost_center_id": unknown},
		apDeduction(w.payables, "Retensi", "1.001")))
	want := []string{
		"deductions.0.account_id", "deductions.0.amount", "deductions.0.cost_center_id", "deductions.0.description",
		"deductions.1.amount",
	}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v", got, want)
	}

	options := decodeInto[struct {
		DeductionAccounts []ref `json:"deduction_accounts"`
	}](t, call(t, http.MethodGet, w.srv.URL+"/api/v1/ap-bills/form-options", nil, w.admin))
	for _, a := range options.DeductionAccounts {
		if a.Code == "6101" || a.Code == "6201" || a.Code == "2110" {
			t.Errorf("deduction accounts offer %s", a.Code)
		}
	}
}
