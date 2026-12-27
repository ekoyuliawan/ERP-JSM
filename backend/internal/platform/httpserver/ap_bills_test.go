package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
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
	NetPayable       string       `json:"net_payable"`
	BilledVendor     struct {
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
	// 1301 PPh 23 Dibayar Dimuka and 2101 PPN Keluaran are claimed by nothing a bill fills.
	if want := []string{"1301", "2101", "6101", "6201"}; !slices.Equal(codes, want) {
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
