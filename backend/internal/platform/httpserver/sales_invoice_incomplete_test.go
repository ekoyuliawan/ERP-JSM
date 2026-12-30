package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

type provisionalLine struct {
	Item        *ref    `json:"item"`
	Description string  `json:"description"`
	Quantity    *string `json:"quantity"`
	UnitPrice   *string `json:"unit_price"`
	Amount      *string `json:"amount"`
	DPPAmount   *string `json:"dpp_amount"`
	PPNAmount   *string `json:"ppn_amount"`
	Incomplete  bool    `json:"incomplete"`
}

type provisionalInvoice struct {
	ID                     string            `json:"id"`
	Status                 string            `json:"status"`
	Lines                  []provisionalLine `json:"lines"`
	Subtotal               string            `json:"subtotal"`
	TotalPPN               string            `json:"total_ppn"`
	Total                  string            `json:"total"`
	Provisional            bool              `json:"provisional"`
	PPNCollectedByCustomer bool              `json:"ppn_collected_by_customer"`
	Version                int               `json:"version"`
}

// without is a copy of line missing fields.
func without(line map[string]any, fields ...string) map[string]any {
	out := map[string]any{}
	for k, v := range line {
		if !slices.Contains(fields, k) {
			out[k] = v
		}
	}
	return out
}

func orDash(v *string) string {
	if v == nil {
		return "-"
	}
	return *v
}

func (w world) incompleteInvoice(t *testing.T, lines ...map[string]any) provisionalInvoice {
	t.Helper()
	return decodeInto[provisionalInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09", lines...)))
}

func (w world) provisionalOf(t *testing.T, id string) provisionalInvoice {
	t.Helper()
	return decodeInto[provisionalInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, id))
}

func TestADraftInvoiceIsSavedWithAnyOfItsLineFieldsLeftEmpty(t *testing.T) {
	w := newWorld(t)
	full := invoiceLine(w.jasa, "2", "1000000", &w.ppn)
	for _, missing := range []string{"item_id", "description", "quantity", "unit_price"} {
		t.Run(missing, func(t *testing.T) {
			created := w.incompleteInvoice(t, full, without(full, missing))
			read := w.provisionalOf(t, created.ID)

			for _, got := range []provisionalInvoice{created, read} {
				if !got.Provisional || got.Subtotal != "2000000" || got.TotalPPN != "220000" || got.Total != "2220000" {
					t.Errorf("provisional %v totals %s %s %s, want true and the complete line alone: 2000000 220000 2220000",
						got.Provisional, got.Subtotal, got.TotalPPN, got.Total)
				}
				if len(got.Lines) != 2 || got.Lines[0].Incomplete || !got.Lines[1].Incomplete {
					t.Fatalf("lines = %+v, want the first complete and the second not", got.Lines)
				}
				line := got.Lines[1]
				if line.Amount != nil || line.DPPAmount != nil || line.PPNAmount != nil {
					t.Errorf("incomplete line amounts = %s %s %s, want none", orDash(line.Amount), orDash(line.DPPAmount), orDash(line.PPNAmount))
				}
				kept := map[string]bool{
					"item_id": line.Item != nil, "description": line.Description != "",
					"quantity": line.Quantity != nil, "unit_price": line.UnitPrice != nil,
				}
				for field, has := range kept {
					if has != (field != missing) {
						t.Errorf("%s present = %v, want %v", field, has, field != missing)
					}
				}
			}
		})
	}
}

func TestADraftInvoiceMayHaveNoLineAndDoesNotKeepAnEmptyOne(t *testing.T) {
	w := newWorld(t)

	none := w.incompleteInvoice(t)
	blank := w.incompleteInvoice(t, map[string]any{"description": "  "}, invoiceLine(w.jasa, "1", "1000", nil), map[string]any{})

	if !none.Provisional || len(none.Lines) != 0 || none.Total != "0" {
		t.Errorf("no line: provisional %v, %d lines, total %s, want true, 0, 0", none.Provisional, len(none.Lines), none.Total)
	}
	if blank.Provisional || len(blank.Lines) != 1 || blank.Total != "1000" {
		t.Errorf("empty lines: provisional %v, %d lines, total %s, want the one complete line alone", blank.Provisional, len(blank.Lines), blank.Total)
	}
}

func TestAWrongFieldOfAnIncompleteLineIsStillRefused(t *testing.T) {
	w := newWorld(t)
	nobody := "0190a000-0000-7000-8000-000000000000"

	res := salesInvoices.create(t, w.srv.URL, w.admin, w.invoiceBody("2026-03-10", "2026-04-09",
		map[string]any{"quantity": "-1"},
		map[string]any{"quantity": "0", "unit_price": "5"},
		map[string]any{"unit_price": "-1"},
		map[string]any{"cost_center_id": nobody},
		map[string]any{"quantity": "1000000", "unit_price": "100000000000"},
	))

	want := []string{"lines.0.quantity", "lines.1.quantity", "lines.2.unit_price", "lines.3.cost_center_id", "lines.4.unit_price"}
	if got := res.invalidFields(t); !slices.Equal(got, want) {
		t.Errorf("invalid fields = %v, want %v; body %s", got, want, res.body)
	}
}

func TestSubmitNamesEveryEmptyFieldOfEveryLineAndNothingElse(t *testing.T) {
	w := newWorld(t)
	full := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	draft := w.incompleteInvoice(t, full, without(full, "item_id", "quantity"), without(full, "description", "unit_price"))

	got := salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)

	want := []string{"lines.1.item_id ", "lines.1.quantity ", "lines.2.description ", "lines.2.unit_price "}
	slices.Sort(got.fields)
	if !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
	if still := w.provisionalOf(t, draft.ID); still.Status != "DRAFT" || !still.Provisional {
		t.Errorf("after the refusal: %s, provisional %v, want DRAFT still provisional", still.Status, still.Provisional)
	}
}

func TestADraftWithOnlyIncompleteLinesIsRefusedForThemAndNotForItsZeroTotal(t *testing.T) {
	w := newWorld(t)
	draft := w.incompleteInvoice(t, without(invoiceLine(w.jasa, "1", "1000", nil), "quantity"))

	got := salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)

	if want := []string{"lines.0.quantity "}; !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
}

func TestACompletedDraftIsSubmittedAndPostedAsAnyOther(t *testing.T) {
	w := newWorld(t)
	full := invoiceLine(w.jasa, "1", "12000000", &w.ppn)
	draft := w.incompleteInvoice(t, without(full, "quantity"))
	body := w.invoiceBody("2026-03-10", "2026-04-09", full)
	body["version"] = draft.Version
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/sales-invoices/"+draft.ID, body)

	done := w.provisionalOf(t, draft.ID)
	if done.Provisional || done.Lines[0].Incomplete || done.Total != "13320000" {
		t.Fatalf("completed: provisional %v total %s, want false 13320000", done.Provisional, done.Total)
	}
	posted := decodeInto[provisionalInvoice](t, salesInvoices.mustSubmitAndPost(t, w.srv.URL, w.admin, done.ID, done.Version))
	if posted.Status != "POSTED" || posted.Provisional {
		t.Errorf("posted = %s provisional %v", posted.Status, posted.Provisional)
	}
}

// The submit check keeps an incomplete invoice from being SUBMITTED; posting checks again, so a row
// changed behind the application is not booked either.
func TestPostingChecksTheCompletenessAgain(t *testing.T) {
	w := newWorld(t)
	draft := w.incompleteInvoice(t, invoiceLine(w.jasa, "1", "12000000", &w.ppn))
	submitted := decodeInto[provisionalInvoice](t, salesInvoices.mustTransition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version))
	if _, err := w.Pool.Exec(t.Context(), "UPDATE sls_sales_invoice_lines SET quantity = NULL, amount = NULL, dpp_amount = NULL, ppn_amount = NULL"); err != nil {
		t.Fatalf("empty the line: %v", err)
	}

	got := salesInvoices.transition(t, w.srv.URL, w.admin, "post", submitted.ID, submitted.Version).postingProblem(t)

	if want := []string{"lines.0.quantity "}; !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
}

func TestTheListMarksAnIncompleteDraftAndAddsUpItsCompleteLines(t *testing.T) {
	w := newWorld(t)
	full := invoiceLine(w.jasa, "1", "1000000", nil)
	w.incompleteInvoice(t, full)
	w.incompleteInvoice(t, full, without(full, "unit_price"))

	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices", nil, w.admin)
	var page struct {
		Items []struct {
			Total       string `json:"total"`
			Provisional bool   `json:"provisional"`
		} `json:"items"`
	}
	if err := json.Unmarshal([]byte(res.body), &page); err != nil {
		t.Fatalf("list %d %s: %v", res.status, res.body, err)
	}
	got := map[bool]string{}
	for _, item := range page.Items {
		got[item.Provisional] = item.Total
	}
	if len(page.Items) != 2 || got[true] != "1000000" || got[false] != "1000000" {
		t.Errorf("items = %+v, want one provisional and one not, 1000000 each", page.Items)
	}
}

func TestAWithholdingCustomersIncompleteDraftIsReadAndListed(t *testing.T) {
	w := newWorld(t)
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/customers/"+w.sinar.ID, customerChange(w.sinar, map[string]any{"withholds_pph23": true}))
	full := invoiceLine(w.jasa, "1", "1000000", &w.ppn)

	draft := w.incompleteInvoice(t, full, without(full, "quantity"))

	w.provisionalOf(t, draft.ID)
	if res := call(t, http.MethodGet, w.srv.URL+"/api/v1/sales-invoices", nil, w.admin); res.status != http.StatusOK {
		t.Errorf("list: status %d body %s", res.status, res.body)
	}
}

func TestTheChoiceOfWhoPaysThePPNIsKeptOnADraftStillWithoutPPN(t *testing.T) {
	w := newWorld(t)
	body := w.invoiceBody("2026-03-10", "2026-04-09", without(invoiceLine(w.jasa, "1", "1000000", &w.ppn), "quantity"))
	body["ppn_collected_by_customer"] = true

	got := decodeInto[provisionalInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))

	if !got.PPNCollectedByCustomer {
		t.Error("ppn_collected_by_customer = false, want the choice kept until the lines are complete")
	}
}

func TestAStaleSaveOfAnIncompleteDraftIsAVersionConflict(t *testing.T) {
	w := newWorld(t)
	full := invoiceLine(w.jasa, "1", "1000000", nil)
	draft := w.incompleteInvoice(t, without(full, "quantity"))
	first := w.invoiceBody("2026-03-10", "2026-04-09", without(full, "unit_price"))
	first["version"] = draft.Version
	mustUpdate(t, w.srv.URL, w.admin, "/api/v1/sales-invoices/"+draft.ID, first)

	second := w.invoiceBody("2026-03-10", "2026-04-09", full)
	second["version"] = draft.Version
	res := call(t, http.MethodPut, w.srv.URL+"/api/v1/sales-invoices/"+draft.ID, second, w.admin)

	if res.status != http.StatusConflict {
		t.Errorf("stale save: status %d body %s, want 409", res.status, res.body)
	}
	if got := w.provisionalOf(t, draft.ID); got.Lines[0].UnitPrice != nil {
		t.Errorf("unit price = %s, want still empty", orDash(got.Lines[0].UnitPrice))
	}
}

type provisionalDeposit struct {
	ID          string  `json:"id"`
	Status      string  `json:"status"`
	Description string  `json:"description"`
	Amount      *string `json:"amount"`
	Total       string  `json:"total"`
	Provisional bool    `json:"provisional"`
	Version     int     `json:"version"`
}

func TestAUangMukaDraftIsSavedWithoutItsDescriptionOrNominal(t *testing.T) {
	w := newWorld(t)
	base := w.customerDepositBody("2026-03-10", "10000000", &w.ppn)
	cases := []struct {
		name    string
		missing []string
		want    []string
	}{
		{"no Keterangan", []string{"description"}, []string{"description "}},
		{"no Nominal", []string{"amount"}, []string{"amount "}},
		{"neither", []string{"description", "amount"}, []string{"amount ", "description "}},
		{"nothing at all", []string{"description", "amount", "tax_code_id"}, []string{"amount ", "description "}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := decodeInto[provisionalDeposit](t, customerDeposits.mustCreate(t, w.srv.URL, w.admin, without(base, tc.missing...)))
			read := decodeInto[provisionalDeposit](t, customerDeposits.mustGet(t, w.srv.URL, w.admin, draft.ID))

			if !read.Provisional || read.Total != "0" {
				t.Errorf("provisional %v total %s, want true and 0", read.Provisional, read.Total)
			}
			if hasAmount := read.Amount != nil; hasAmount == slices.Contains(tc.missing, "amount") {
				t.Errorf("amount = %s", orDash(read.Amount))
			}
			res := customerDeposits.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version)
			if slices.Contains(tc.missing, "description") {
				if said := violation(t, res, "description"); said != "Keterangan wajib diisi" {
					t.Errorf("description violation = %q", said)
				}
			}
			got := res.postingProblem(t)
			slices.Sort(got.fields)
			if !slices.Equal(got.fields, tc.want) {
				t.Errorf("violations = %q, want %q", got.fields, tc.want)
			}
		})
	}
}

func TestAUangMukaNominalThatIsWrongIsStillRefused(t *testing.T) {
	w := newWorld(t)
	body := w.customerDepositBody("2026-03-10", "-5", nil)
	delete(body, "description")

	res := customerDeposits.create(t, w.srv.URL, w.admin, body)

	if got := res.invalidFields(t); !slices.Equal(got, []string{"amount"}) {
		t.Errorf("invalid fields = %v, want [amount]; body %s", got, res.body)
	}
}

// unpricedDeducting is a Draf whose one line lacks its price, deducting a received Uang Muka.
func (w world) unpricedDeducting(t *testing.T, collected bool) provisionalInvoice {
	t.Helper()
	bank := createCashAccount(t, w.served, bca("BCA", w.cash))
	deposit, _ := w.paidDeposit(t, bank, "2026-03-10", "30000000")
	body := w.deductingBody("2026-04-10", "100000000", fromDeposit(deposit, "30000000"))
	body["lines"] = []map[string]any{without(invoiceLine(w.jasa, "1", "100000000", &w.ppn), "unit_price")}
	body["ppn_collected_by_customer"] = collected
	return decodeInto[provisionalInvoice](t, salesInvoices.mustCreate(t, w.srv.URL, w.admin, body))
}

func TestAnIncompleteDraftNeverHasANegativeCollectedPPN(t *testing.T) {
	w := newWorld(t)

	draft := w.unpricedDeducting(t, true)

	got := decodeInto[deductingInvoice](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, draft.ID))
	collected := decodeInto[struct {
		PPNCollected string `json:"ppn_collected"`
	}](t, salesInvoices.mustGet(t, w.srv.URL, w.admin, draft.ID))
	// Total 0 less the Uang Muka of 30.000.000 and its PPN of 3.300.000, and nothing for the Customer to pay.
	if collected.PPNCollected != "0" || got.NetTotal != "-33300000" {
		t.Errorf("PPN collected %s, net %s, want 0 and -33300000", collected.PPNCollected, got.NetTotal)
	}
}

func TestSubmitDoesNotRefuseADeductionForWhatTheMissingLinesWouldAdd(t *testing.T) {
	w := newWorld(t)
	draft := w.unpricedDeducting(t, false)

	got := salesInvoices.transition(t, w.srv.URL, w.admin, "submit", draft.ID, draft.Version).postingProblem(t)

	if want := []string{"lines.0.unit_price "}; !slices.Equal(got.fields, want) {
		t.Errorf("violations = %q, want %q", got.fields, want)
	}
}

func TestAnExportSaysWhichDraftIsIncomplete(t *testing.T) {
	w := newWorld(t)
	w.incompleteInvoice(t, without(invoiceLine(w.jasa, "1", "1000", nil), "quantity"))

	rows := mustExportList(t, w.srv.URL, w.admin, "/api/v1/sales-invoices", "").tableRows(t)

	if len(rows) < 2 || !slices.Contains(rows[1], "Belum lengkap") {
		t.Errorf("table = %v, want the Draf marked Belum lengkap", rows)
	}
}
